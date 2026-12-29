import crypto from 'node:crypto';
import { parse } from 'csv-parse/sync';
import { prisma } from '../db';
import { getActiveBrandAndAccounts } from './accountResolver';
import { assertNoLockedMonths, getLockedMonthsSet } from './closureService';

export type CsvImportMode = 'preview' | 'commit';

export interface CsvImportOptions {
  fileName: string;
  buffer: Buffer;
  platformHint?: 'instagram' | 'facebook' | 'auto';
  mode: CsvImportMode;
  allowDuplicate?: boolean;
  defaultMonthKey?: string;
}

export interface ParsedCsvPreview {
  checksumSha256: string;
  isDuplicate: boolean;
  duplicateExtractionId?: string;
  detectedPlatform: 'instagram' | 'facebook' | 'unknown';
  detectedKind: 'posts_export' | 'daily_metric_series' | 'unknown';
  detectedMetricKey?: string;
  headers: string[];
  rowCount: number;
  dateRange: { start: string | null; end: string | null };
  sampleRows: Record<string, string>[];
  warnings: string[];
}

export interface CsvCommitResult extends ParsedCsvPreview {
  extractionId: string;
  monthsAffected: string[];
  itemsUpserted: number;
  metricsUpserted: number;
}

function normalizeHeader(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function decodeBuffer(buffer: Buffer): string {
  // Meta Business Suite en Windows suele exportar en UTF-16LE con BOM (FF FE) o UTF-8 con BOM
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return buffer.slice(2).toString('utf16le');
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    const swapped = Buffer.allocUnsafe(buffer.length - 2);
    for (let i = 2; i < buffer.length - 1; i += 2) {
      swapped[i - 2] = buffer[i + 1];
      swapped[i - 1] = buffer[i];
    }
    return swapped.toString('utf16le');
  }
  let text = buffer.toString('utf8');
  if (text.charCodeAt(0) === 0xfeff) {
    text = text.slice(1);
  }
  return text;
}

function detectDelimiter(lines: string[]): string {
  const sample = lines.slice(0, 5).join('\n');
  const counts = {
    ',': (sample.match(/,/g) || []).length,
    ';': (sample.match(/;/g) || []).length,
    '\t': (sample.match(/\t/g) || []).length
  };
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
}

function parseNumericValue(raw: string | undefined): number | null {
  if (raw === undefined || raw === null) return null;
  const trimmed = String(raw).trim();
  if (!trimmed || trimmed === '-' || trimmed.toUpperCase() === 'N/A' || trimmed.toUpperCase() === 'S/D') {
    return null;
  }
  // Soporta "121.398", "121,398", "8,22%", "8.22%"
  let clean = trimmed.replace(/%/g, '').replace(/\s+/g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(clean)) {
    clean = clean.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(clean)) {
    clean = clean.replace(/,/g, '');
  } else if (/^\d+,\d+$/.test(clean)) {
    clean = clean.replace(',', '.');
  }
  const num = Number(clean);
  return Number.isFinite(num) ? num : null;
}

function parseFlexibleDate(raw: string | undefined): Date | null {
  if (!raw) return null;
  const s = String(raw).trim();
  if (!s) return null;

  // ISO YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const d = new Date(s.length === 10 ? `${s}T12:00:00-05:00` : s);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  // DD/MM/YYYY o MM/DD/YYYY (Meta suele exportar MM/DD/YYYY HH:mm o DD/MM/YYYY)
  const slashMatch = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (slashMatch) {
    const p1 = Number(slashMatch[1]);
    const p2 = Number(slashMatch[2]);
    let year = Number(slashMatch[3]);
    if (year < 100) year += 2000;
    const hh = Number(slashMatch[4] ?? 12);
    const mm = Number(slashMatch[5] ?? 0);
    // Si p1 > 12 es claramente día/mes; si p2 > 12 es mes/día; por defecto asumimos MM/DD/YYYY de Meta Business Suite si <=12 salvo formato latino
    let month: number;
    let day: number;
    if (p1 > 12) {
      day = p1;
      month = p2;
    } else if (p2 > 12) {
      month = p1;
      day = p2;
    } else {
      // Meta Business Suite exporta frecuentemente MM/DD/YYYY
      month = p1;
      day = p2;
    }
    const d = new Date(Date.UTC(year, month - 1, day, hh + 5, mm, 0));
    return Number.isNaN(d.getTime()) ? null : d;
  }

  const parsed = new Date(s);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function toMonthKeyEcuador(d: Date): string {
  const shifted = new Date(d.getTime() - 5 * 60 * 60 * 1000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function toIsoDateEcuador(d: Date): string {
  const shifted = new Date(d.getTime() - 5 * 60 * 60 * 1000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function inferPlatformFromNameAndHeaders(
  fileName: string,
  headers: string[],
  hint?: 'instagram' | 'facebook' | 'auto'
): 'instagram' | 'facebook' | 'unknown' {
  if (hint === 'instagram' || hint === 'facebook') return hint;
  const lowerName = fileName.toLowerCase();
  const normHeaders = headers.map(normalizeHeader).join(' | ');
  if (lowerName.includes('instagram') || /\big\b/.test(lowerName) || normHeaders.includes('instagram') || normHeaders.includes('guardados') || normHeaders.includes('saves')) {
    return 'instagram';
  }
  if (lowerName.includes('facebook') || /\bfb\b/.test(lowerName) || normHeaders.includes('pagina') || normHeaders.includes('page') || normHeaders.includes('3 segundos') || normHeaders.includes('3-second')) {
    return 'facebook';
  }
  return 'unknown';
}

function inferMetricFromFilename(fileName: string): string | undefined {
  const n = normalizeHeader(fileName);
  if (n.includes('visualizaciones') || n.includes('views')) return 'views';
  if (n.includes('alcance') || n.includes('reach')) return 'reach';
  if (n.includes('interacciones') || n.includes('interactions')) return 'interactions';
  if (n.includes('seguidores') || n.includes('followers')) return 'follows';
  if (n.includes('visitas') || n.includes('visits')) return 'profile_visits';
  if (n.includes('espectadores') || n.includes('viewers')) return 'daily_viewers_sum';
  return undefined;
}

function findHeaderCol(headers: string[], candidates: string[]): string | undefined {
  const normalizedMap = new Map<string, string>();
  for (const h of headers) {
    normalizedMap.set(normalizeHeader(h), h);
  }
  for (const cand of candidates) {
    if (normalizedMap.has(cand)) return normalizedMap.get(cand);
  }
  for (const [norm, orig] of normalizedMap.entries()) {
    if (candidates.some((c) => norm.includes(c))) return orig;
  }
  return undefined;
}

function prepareCsvLines(buffer: Buffer): { cleanText: string; delimiter: string } {
  const rawText = decodeBuffer(buffer);
  const rawLines = rawText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (rawLines.length === 0) {
    throw new Error('El archivo CSV está vacío.');
  }

  let startIdx = 0;
  let forcedDelimiter: string | null = null;
  if (/^sep=./i.test(rawLines[0].trim())) {
    forcedDelimiter = rawLines[0].trim().slice(4, 5);
    startIdx = 1;
  }

  // Meta Business Suite a veces incluye 1-2 líneas de título ("Visualizaciones", "sep=,") antes de la cabecera tabular
  for (let i = startIdx; i < Math.min(startIdx + 5, rawLines.length); i++) {
    const sepCount = (rawLines[i].match(/[,;\t]/g) || []).length;
    if (sepCount >= 1) {
      startIdx = i;
      break;
    }
  }

  const bodyLines = rawLines.slice(startIdx);
  const delimiter = forcedDelimiter || detectDelimiter(bodyLines);
  return { cleanText: bodyLines.join('\n'), delimiter };
}

export async function processMetaCsvImport(options: CsvImportOptions): Promise<ParsedCsvPreview | CsvCommitResult> {
  const checksumSha256 = crypto.createHash('sha256').update(options.buffer).digest('hex');
  const existingDup = await prisma.rawExtraction.findFirst({
    where: { checksumSha256, status: 'success' }
  });

  const { cleanText, delimiter } = prepareCsvLines(options.buffer);
  const records = parse(cleanText, {
    columns: true,
    skip_empty_lines: true,
    delimiter,
    relax_column_count: true,
    trim: true
  }) as Record<string, string>[];

  if (records.length === 0) {
    throw new Error('No se encontraron filas de datos en el CSV.');
  }

  const headers = Object.keys(records[0]);
  const warnings: string[] = [];

  if (existingDup) {
    warnings.push(`Este archivo es idéntico (SHA-256) a una importación previa del ${existingDup.extractedAt.toISOString().slice(0, 10)}.`);
  }

  const detectedPlatform = inferPlatformFromNameAndHeaders(options.fileName, headers, options.platformHint);
  if (detectedPlatform === 'unknown') {
    warnings.push('No se pudo inferir automáticamente si el CSV corresponde a Instagram o Facebook; seleccione la plataforma manualmente antes de confirmar.');
  }

  const colPostId = findHeaderCol(headers, ['identificador de la publicacion', 'post id', 'media id', 'identificador permanente', 'permalink', 'enlace permanente']);
  const colDate = findHeaderCol(headers, ['hora de publicacion', 'fecha de publicacion', 'publish time', 'fecha', 'date', 'dia', 'day']);
  const colViews = findHeaderCol(headers, ['visualizaciones', 'views', 'vistas', 'impresiones', 'impressions', 'reproducciones']);
  const colReach = findHeaderCol(headers, ['alcance', 'reach', 'personas alcanzadas']);
  const colInteractions = findHeaderCol(headers, ['interacciones', 'interactions', 'engagement']);
  const colLikes = findHeaderCol(headers, ['me gusta', 'reacciones', 'likes', 'reactions']);
  const colComments = findHeaderCol(headers, ['comentarios', 'comments']);
  const colShares = findHeaderCol(headers, ['veces que se compartio', 'compartidos', 'shares']);
  const colSaves = findHeaderCol(headers, ['veces que se guardo', 'guardados', 'saves']);
  const colFollows = findHeaderCol(headers, ['seguimientos', 'follows', 'nuevos seguidores']);
  const col3s = findHeaderCol(headers, ['reproducciones de 3 segundos', '3 second video views', '3s']);
  const colTitle = findHeaderCol(headers, ['descripcion', 'titulo', 'caption', 'title', 'nombre de la publicacion', 'message']);
  const colType = findHeaderCol(headers, ['tipo de publicacion', 'post type', 'media type', 'formato']);
  const colPrimary = findHeaderCol(headers, ['primary', 'total', 'valor', 'value']);

  const isPostsExport = Boolean(colPostId || colTitle || colType || (colViews && colInteractions));
  const detectedMetricKey = !isPostsExport ? inferMetricFromFilename(options.fileName) : undefined;
  const detectedKind: ParsedCsvPreview['detectedKind'] = isPostsExport
    ? 'posts_export'
    : colDate && (colPrimary || colViews || colReach || colInteractions || colFollows || headers.length <= 4)
      ? 'daily_metric_series'
      : 'unknown';

  const parsedDates: string[] = [];
  for (const row of records) {
    const d = colDate ? parseFlexibleDate(row[colDate]) : null;
    if (d) parsedDates.push(toIsoDateEcuador(d));
  }
  parsedDates.sort();

  const candidateMonths = Array.from(
    new Set(
      parsedDates.length > 0
        ? parsedDates.map((d) => options.defaultMonthKey || d.slice(0, 7))
        : [options.defaultMonthKey || toMonthKeyEcuador(new Date())]
    )
  );
  const lockedSet = await getLockedMonthsSet(undefined, candidateMonths);
  const lockedFound = candidateMonths.filter((m) => lockedSet.has(m));
  if (lockedFound.length > 0) {
    warnings.push(
      `Mes(es) cerrado(s) en expediente (${lockedFound.join(', ')}): debes reabrir el cierre mensual antes de confirmar esta importación.`
    );
  }

  const preview: ParsedCsvPreview = {
    checksumSha256,
    isDuplicate: Boolean(existingDup),
    duplicateExtractionId: existingDup?.id,
    detectedPlatform,
    detectedKind,
    detectedMetricKey,
    headers,
    rowCount: records.length,
    dateRange: {
      start: parsedDates[0] ?? null,
      end: parsedDates[parsedDates.length - 1] ?? null
    },
    sampleRows: records.slice(0, 5),
    warnings
  };

  if (options.mode === 'preview') {
    return preview;
  }

  if (existingDup && !options.allowDuplicate) {
    throw new Error('Archivo duplicado detectado por SHA-256. Marca "Permitir reprocesar" solo si deseas actualizar registros.');
  }

  if (detectedPlatform === 'unknown') {
    throw new Error('Debes especificar la plataforma (Instagram o Facebook) para importar este CSV.');
  }

  const { brand, igAccount, fbAccount } = await getActiveBrandAndAccounts();
  await assertNoLockedMonths(candidateMonths, 'Importar CSV Business Suite');
  const account = detectedPlatform === 'instagram' ? igAccount : fbAccount;
  if (!account) throw new Error(`Cuenta ${detectedPlatform} no configurada en base de datos.`);

  const raw = await prisma.rawExtraction.create({
    data: {
      socialAccountId: account.id,
      sourceType: 'csv_import',
      endpointOrFile: options.fileName,
      checksumSha256,
      periodStart: preview.dateRange.start,
      periodEnd: preview.dateRange.end,
      payloadJson: JSON.stringify({ headers, rowCount: records.length, sample: records.slice(0, 10) }),
      status: 'success'
    }
  });

  const monthsSet = new Set<string>();
  let itemsUpserted = 0;
  let metricsUpserted = 0;

  if (detectedKind === 'posts_export') {
    const monthlyAgg = new Map<string, { posts: number; views: number; reach: number; interactions: number; follows: number; v3s: number }>();

    for (let idx = 0; idx < records.length; idx++) {
      const row = records[idx];
      const pubDate = (colDate ? parseFlexibleDate(row[colDate]) : null) ?? new Date();
      const monthKey = options.defaultMonthKey || toMonthKeyEcuador(pubDate);
      monthsSet.add(monthKey);

      const rawId = colPostId ? row[colPostId]?.trim() : '';
      const rawTitle = colTitle ? row[colTitle]?.trim() : '';
      const externalMediaId =
        rawId ||
        `csv-${detectedPlatform}-${crypto
          .createHash('sha1')
          .update(`${toIsoDateEcuador(pubDate)}-${rawTitle.slice(0, 80)}-${idx}`)
          .digest('hex')
          .slice(0, 16)}`;

      const rawType = (colType ? row[colType] : '').toLowerCase();
      const contentType = rawType.includes('reel')
        ? 'reel'
        : rawType.includes('video')
          ? 'video'
          : rawType.includes('carousel') || rawType.includes('carrusel')
            ? 'carousel'
            : 'post';

      const views = colViews ? parseNumericValue(row[colViews]) : null;
      const reach = colReach ? parseNumericValue(row[colReach]) : null;
      const likes = colLikes ? parseNumericValue(row[colLikes]) : null;
      const comments = colComments ? parseNumericValue(row[colComments]) : null;
      const shares = colShares ? parseNumericValue(row[colShares]) : null;
      const saves = colSaves ? parseNumericValue(row[colSaves]) : null;
      const v3s = col3s ? parseNumericValue(row[col3s]) : null;
      const follows = colFollows ? parseNumericValue(row[colFollows]) : null;
      const explicitInteractions = colInteractions ? parseNumericValue(row[colInteractions]) : null;
      const interactions =
        explicitInteractions !== null
          ? explicitInteractions
          : likes !== null || comments !== null || shares !== null || saves !== null
            ? (likes ?? 0) + (comments ?? 0) + (shares ?? 0) + (saves ?? 0)
            : null;

      const item = await prisma.contentItem.upsert({
        where: {
          socialAccountId_externalMediaId: {
            socialAccountId: account.id,
            externalMediaId
          }
        },
        update: {
          monthKey,
          publishedAt: pubDate,
          contentType,
          caption: rawTitle || undefined,
          permalink: rawId.startsWith('http') ? rawId : undefined
        },
        create: {
          socialAccountId: account.id,
          externalMediaId,
          monthKey,
          publishedAt: pubDate,
          contentType,
          titleOrTopic: rawTitle ? rawTitle.slice(0, 60) : `Pieza ${toIsoDateEcuador(pubDate)}`,
          caption: rawTitle || null,
          permalink: rawId.startsWith('http') ? rawId : null,
          distribution: 'organic'
        }
      });

      await prisma.contentMetricSnapshot.upsert({
        where: {
          contentItemId_monthKey_sourceSystem: {
            contentItemId: item.id,
            monthKey,
            sourceSystem: 'csv_business_suite'
          }
        },
        update: {
          views: views !== null ? Math.round(views) : null,
          reach: reach !== null ? Math.round(reach) : null,
          interactions: interactions !== null ? Math.round(interactions) : null,
          likes: likes !== null ? Math.round(likes) : null,
          comments: comments !== null ? Math.round(comments) : null,
          shares: shares !== null ? Math.round(shares) : null,
          saves: saves !== null ? Math.round(saves) : null,
          video3sViews: v3s !== null ? Math.round(v3s) : null,
          followsAttributed: follows !== null ? Math.round(follows) : null,
          extractionId: raw.id
        },
        create: {
          contentItemId: item.id,
          monthKey,
          views: views !== null ? Math.round(views) : null,
          reach: reach !== null ? Math.round(reach) : null,
          interactions: interactions !== null ? Math.round(interactions) : null,
          likes: likes !== null ? Math.round(likes) : null,
          comments: comments !== null ? Math.round(comments) : null,
          shares: shares !== null ? Math.round(shares) : null,
          saves: saves !== null ? Math.round(saves) : null,
          video3sViews: v3s !== null ? Math.round(v3s) : null,
          followsAttributed: follows !== null ? Math.round(follows) : null,
          sourceSystem: 'csv_business_suite',
          extractionId: raw.id
        }
      });

      itemsUpserted++;
      const cur = monthlyAgg.get(monthKey) ?? { posts: 0, views: 0, reach: 0, interactions: 0, follows: 0, v3s: 0 };
      cur.posts += 1;
      if (views !== null) cur.views += views;
      if (reach !== null) cur.reach += reach;
      if (interactions !== null) cur.interactions += interactions;
      if (follows !== null) cur.follows += follows;
      if (v3s !== null) cur.v3s += v3s;
      monthlyAgg.set(monthKey, cur);
    }

    for (const [mKey, agg] of monthlyAgg.entries()) {
      const pairs: Array<[string, number]> = [
        ['posts_count', agg.posts],
        ['views', agg.views],
        ['reach', agg.reach],
        ['interactions', agg.interactions],
        ['follows', agg.follows]
      ];
      if (detectedPlatform === 'facebook' && agg.v3s > 0) {
        pairs.push(['video_3s_views', agg.v3s]);
      }
      for (const [metricKey, val] of pairs) {
        await prisma.monthlyAccountMetric.upsert({
          where: {
            socialAccountId_monthKey_sourceScope_metricKey: {
              socialAccountId: account.id,
              monthKey: mKey,
              sourceScope: 'posts_aggregated',
              metricKey
            }
          },
          update: {
            metricValue: val,
            dataStatus: 'real',
            sourceSystem: 'csv_business_suite',
            extractionId: raw.id
          },
          create: {
            socialAccountId: account.id,
            monthKey: mKey,
            platform: detectedPlatform,
            sourceScope: 'posts_aggregated',
            metricKey,
            metricValue: val,
            dataStatus: 'real',
            sourceSystem: 'csv_business_suite',
            extractionId: raw.id
          }
        });
        metricsUpserted++;
      }
    }
  } else {
    // Serie temporal diaria de una métrica (p. ej. "Alcance ig 10.26.csv", "Visualizaciones fb 10.26.csv")
    const valueCol = colPrimary || headers.find((h) => h !== colDate) || headers[1];
    const metricKey = detectedMetricKey || 'views';
    const isReachOrViewerSeries = metricKey === 'reach' || metricKey === 'daily_viewers_sum';
    const monthlyDaily = new Map<string, { sum: number; lastVal: number; lastDate: number }>();

    for (const row of records) {
      const d = colDate ? parseFlexibleDate(row[colDate]) : null;
      const val = valueCol ? parseNumericValue(row[valueCol]) : null;
      if (!d || val === null) continue;
      const monthKey = toMonthKeyEcuador(d);
      monthsSet.add(monthKey);
      const cur = monthlyDaily.get(monthKey) ?? { sum: 0, lastVal: val, lastDate: d.getTime() };
      cur.sum += val;
      if (d.getTime() >= cur.lastDate) {
        cur.lastDate = d.getTime();
        cur.lastVal = val;
      }
      monthlyDaily.set(monthKey, cur);
    }

    const scope = detectedPlatform === 'instagram' ? 'account_panel' : 'page_overview';
    const targetMetricKey = isReachOrViewerSeries ? 'daily_viewers_sum' : metricKey;

    for (const [mKey, agg] of monthlyDaily.entries()) {
      const valueToSave = metricKey === 'followers_close' ? agg.lastVal : agg.sum;
      await prisma.monthlyAccountMetric.upsert({
        where: {
          socialAccountId_monthKey_sourceScope_metricKey: {
            socialAccountId: account.id,
            monthKey: mKey,
            sourceScope: scope,
            metricKey: targetMetricKey
          }
        },
        update: {
          metricValue: valueToSave,
          dataStatus: 'real',
          sourceSystem: 'csv_business_suite',
          extractionId: raw.id,
          notes: isReachOrViewerSeries
            ? 'Suma de valores diarios desde CSV (no equivale a alcance único mensual).'
            : `Importado desde ${options.fileName}`
        },
        create: {
          socialAccountId: account.id,
          monthKey: mKey,
          platform: detectedPlatform,
          sourceScope: scope,
          metricKey: targetMetricKey,
          metricValue: valueToSave,
          dataStatus: 'real',
          sourceSystem: 'csv_business_suite',
          extractionId: raw.id,
          notes: isReachOrViewerSeries
            ? 'Suma de valores diarios desde CSV (no equivale a alcance único mensual).'
            : `Importado desde ${options.fileName}`
        }
      });
      metricsUpserted++;
    }
  }

  return {
    ...preview,
    extractionId: raw.id,
    monthsAffected: Array.from(monthsSet).sort(),
    itemsUpserted,
    metricsUpserted
  };
}
