import crypto from 'node:crypto';
import ExcelJS from 'exceljs';
import { parse } from 'csv-parse/sync';
import { prisma } from '../db';
import { assertNoLockedMonths, getLockedMonthsSet } from './closureService';

const SPANISH_MONTHS: Record<string, string> = {
  ene: '01', enero: '01',
  feb: '02', febrero: '02',
  mar: '03', marzo: '03',
  abr: '04', abril: '04',
  may: '05', mayo: '05',
  jun: '06', junio: '06',
  jul: '07', julio: '07',
  ago: '08', agosto: '08',
  sep: '09', sept: '09', septiembre: '09', set: '09',
  oct: '10', octubre: '10',
  nov: '11', noviembre: '11',
  dic: '12', diciembre: '12'
};

const MONTH_LABEL_BY_NUM: Record<string, string> = {
  '01': 'ENE', '02': 'FEB', '03': 'MAR', '04': 'ABR',
  '05': 'MAY', '06': 'JUN', '07': 'JUL', '08': 'AGO',
  '09': 'SEP', '10': 'OCT', '11': 'NOV', '12': 'DIC'
};

function norm(input: string): string {
  return String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseMonthKeyFromCell(
  mesVal: string,
  defaultYear: number,
  fallbackMonthKey?: string | null
): { monthKey: string | null; monthLabel: string; inferredFromFallback: boolean } {
  const raw = String(mesVal || '').trim();
  const clean = norm(raw);

  if (!clean) {
    if (fallbackMonthKey && /^\d{4}-\d{2}$/.test(fallbackMonthKey)) {
      const mNum = fallbackMonthKey.split('-')[1];
      return {
        monthKey: fallbackMonthKey,
        monthLabel: MONTH_LABEL_BY_NUM[mNum] || fallbackMonthKey,
        inferredFromFallback: true
      };
    }
    return { monthKey: null, monthLabel: '', inferredFromFallback: false };
  }

  // Formato ISO YYYY-MM o YYYY-MM-DD (cuando Excel exporta Date como texto)
  const isoMatch = clean.match(/^(\d{4})-(\d{2})(?:-\d{2})?$/);
  if (isoMatch) {
    return {
      monthKey: `${isoMatch[1]}-${isoMatch[2]}`,
      monthLabel: MONTH_LABEL_BY_NUM[isoMatch[2]] || isoMatch[2],
      inferredFromFallback: false
    };
  }

  // Formato numérico 1..12
  if (/^(0?[1-9]|1[0-2])$/.test(clean)) {
    const mNum = clean.padStart(2, '0');
    return {
      monthKey: `${defaultYear}-${mNum}`,
      monthLabel: MONTH_LABEL_BY_NUM[mNum] || mNum,
      inferredFromFallback: false
    };
  }

  // Formato "NOV", "Noviembre 2025", "nov-26", "ene 2027"
  const yearMatch = clean.match(/\b(20\d{2})\b/);
  const shortYearMatch = !yearMatch ? clean.match(/[-/\s](\d{2})$/) : null;
  const targetYear = yearMatch
    ? Number(yearMatch[1])
    : shortYearMatch
      ? 2000 + Number(shortYearMatch[1])
      : defaultYear;

  const sortedTokens = Object.entries(SPANISH_MONTHS).sort((a, b) => b[0].length - a[0].length);
  for (const [token, num] of sortedTokens) {
    if (clean === token || new RegExp(`(^|[^a-z])${token}([^a-z]|$)`).test(clean)) {
      return {
        monthKey: `${targetYear}-${num}`,
        monthLabel: MONTH_LABEL_BY_NUM[num] || raw.toUpperCase(),
        inferredFromFallback: false
      };
    }
  }

  return { monthKey: null, monthLabel: raw, inferredFromFallback: false };
}

export function parsePlannedDate(label: string | Date | undefined, monthKey: string): { date: Date | null; label: string; explicitMonthKey: string | null } {
  if (!label) return { date: null, label: '', explicitMonthKey: null };
  if (label instanceof Date && !Number.isNaN(label.getTime())) {
    const iso = label.toISOString().slice(0, 10);
    return { date: label, label: iso, explicitMonthKey: iso.slice(0, 7) };
  }
  const str = String(label).trim();
  if (!str) return { date: null, label: '', explicitMonthKey: null };

  const year = Number(monthKey.split('-')[0]) || 2026;
  const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const d = new Date(`${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}T12:00:00-05:00`);
    return {
      date: Number.isNaN(d.getTime()) ? null : d,
      label: str,
      explicitMonthKey: `${isoMatch[1]}-${isoMatch[2]}`
    };
  }

  const m = norm(str).match(/^(\d{1,2})\s*(?:de\s+)?([a-z]+)(?:\s*(?:de\s+)?(20\d{2}))?/);
  if (m) {
    const day = Number(m[1]);
    const matchedMonth = SPANISH_MONTHS[m[2]];
    const parsedYear = m[3] ? Number(m[3]) : year;
    const monthNum = matchedMonth || monthKey.split('-')[1];
    const d = new Date(`${parsedYear}-${monthNum}-${String(day).padStart(2, '0')}T12:00:00-05:00`);
    return {
      date: Number.isNaN(d.getTime()) ? null : d,
      label: str,
      explicitMonthKey: matchedMonth ? `${parsedYear}-${matchedMonth}` : null
    };
  }
  return { date: null, label: str, explicitMonthKey: null };
}

export function deriveShortCreatorAlias(fullName: string): string {
  const trimmed = fullName.trim();
  if (!trimmed) return 'Marca';
  const low = norm(trimmed);
  if (low === 'marca') return 'Marca';
  if (low.includes('juan daniel')) return 'Juan Daniel';
  if (low.includes('foodie victor')) return 'Foodie Víctor';
  if (low.includes('fran')) return 'Fran';
  if (low.includes('carlos')) return 'Carlos';
  if (low.includes('daniel beltran')) return 'Daniel Beltrán';
  const parts = trimmed.split(/\s+/);
  return parts.length >= 2 ? `${parts[0]} ${parts[1]}` : parts[0];
}

export function buildCronopostFingerprint(row: {
  monthKey: string;
  personajeRaw: string;
  contentTopic: string;
  plannedDateLabel?: string | null;
  productSku?: string | null;
}): string {
  const datePart = norm(row.plannedDateLabel || '');
  const skuPart = norm(row.productSku || '');
  return [
    row.monthKey,
    norm(deriveShortCreatorAlias(row.personajeRaw)),
    norm(row.contentTopic),
    datePart,
    skuPart
  ].join('|');
}

function extractCaptionSnippet(execText: string): string {
  const idx = execText.toLowerCase().indexOf('caption:');
  const target = idx >= 0 ? execText.slice(idx + 8) : execText;
  return norm(target)
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenSimilarity(a: string, b: string): number {
  const wordsA = new Set(a.split(' ').filter((w) => w.length >= 4));
  const wordsB = new Set(b.split(' ').filter((w) => w.length >= 4));
  if (wordsA.size === 0 || wordsB.size === 0) return 0;
  let overlap = 0;
  for (const w of wordsA) {
    if (wordsB.has(w)) overlap++;
  }
  return overlap / Math.min(wordsA.size, wordsB.size);
}

/**
 * Evalúa automáticamente un KPI textual del Cronopost (ej. "Visualizaciones ≥3.000; guardados ≥8;")
 * contra las métricas reales vinculadas de la pieza.
 */
export function evaluatePieceKpi(
  kpiPrincipal: string | null | undefined,
  metrics: { views?: number | null; reach?: number | null; interactions?: number | null; shares?: number | null; saves?: number | null; comments?: number | null } | null
): { summary: string; status: 'met' | 'partial' | 'missed' | 'pending' } {
  if (!kpiPrincipal || !metrics) {
    return { summary: metrics ? 'Sin meta numérica definida' : 'Pendiente de datos', status: 'pending' };
  }
  const normalized = norm(kpiPrincipal).replace(/\./g, '');
  const checks: Array<{ label: string; ok: boolean; detail: string }> = [];

  const rules: Array<{ regex: RegExp; key: keyof typeof metrics; label: string }> = [
    { regex: /visualizaciones\s*[>≥=]+\s*(\d+)/, key: 'views', label: 'Vistas' },
    { regex: /alcance\s*[>≥=]+\s*(\d+)/, key: 'reach', label: 'Alcance' },
    { regex: /guardados\s*[>≥=]+\s*(\d+)/, key: 'saves', label: 'Guardados' },
    { regex: /compartidos\s*[>≥=]+\s*(\d+)/, key: 'shares', label: 'Compartidos' },
    { regex: /comentarios\s*[>≥=]+\s*(\d+)/, key: 'comments', label: 'Comentarios' },
    { regex: /interacciones\s*[>≥=]+\s*(\d+)/, key: 'interactions', label: 'Interacciones' }
  ];

  for (const r of rules) {
    const m = normalized.match(r.regex);
    if (m) {
      const target = Number(m[1]);
      const actual = metrics[r.key];
      if (actual === null || actual === undefined) {
        checks.push({ label: r.label, ok: false, detail: `${r.label}: S/D / meta ${target}` });
      } else {
        checks.push({
          label: r.label,
          ok: actual >= target,
          detail: `${r.label}: ${actual.toLocaleString('es-EC')} / ${target.toLocaleString('es-EC')}`
        });
      }
    }
  }

  if (checks.length === 0) {
    if (metrics.views !== null && metrics.views !== undefined) {
      return { summary: `${metrics.views.toLocaleString('es-EC')} vistas · ${metrics.interactions ?? 0} int.`, status: 'pending' };
    }
    return { summary: kpiPrincipal, status: 'pending' };
  }

  const passed = checks.filter((c) => c.ok).length;
  const status = passed === checks.length ? 'met' : passed > 0 ? 'partial' : 'missed';
  return { summary: checks.map((c) => c.detail).join(' · '), status };
}

interface RawSheetRow {
  sheetName: string;
  record: Record<string, string>;
}

export async function importCronopostFile(params: {
  fileName: string;
  buffer: Buffer;
  defaultYear?: number;
  defaultMonthKey?: string;
  mode: 'preview' | 'commit';
}) {
  const defaultYear = params.defaultYear ?? 2026;
  const checksumSha256 = crypto.createHash('sha256').update(params.buffer).digest('hex');

  const rawRows: RawSheetRow[] = [];

  if (params.fileName.toLowerCase().endsWith('.csv')) {
    const text = params.buffer.toString('utf8').replace(/^\uFEFF/, '');
    const parsed = parse(text, {
      columns: true,
      skip_empty_lines: true,
      relax_column_count: true,
      trim: true
    }) as Record<string, string>[];
    for (const r of parsed) {
      rawRows.push({ sheetName: 'CSV', record: r });
    }
  } else {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(params.buffer as unknown as ArrayBuffer);
    if (workbook.worksheets.length === 0) throw new Error('El libro Excel no contiene hojas.');

    for (const sheet of workbook.worksheets) {
      if (sheet.state === 'hidden' || sheet.state === 'veryHidden') continue;

      let headerRowIndex = 0;
      let headers: string[] = [];
      for (let r = 1; r <= Math.min(10, sheet.rowCount); r++) {
        const vals = (sheet.getRow(r).values as Array<unknown>).slice(1).map((v) => String(v ?? '').trim());
        const joined = norm(vals.join(' | '));
        if (joined.includes('territorio') && (joined.includes('personaje') || joined.includes('contenido'))) {
          headerRowIndex = r;
          headers = vals;
          break;
        }
      }

      if (headerRowIndex === 0) continue;

      for (let r = headerRowIndex + 1; r <= sheet.rowCount; r++) {
        const row = sheet.getRow(r);
        const record: Record<string, string> = {};
        let hasData = false;
        for (let c = 1; c <= headers.length; c++) {
          const key = headers[c - 1];
          if (!key) continue;
          const cellVal = row.getCell(c).value;
          let textVal = '';
          if (cellVal instanceof Date) {
            textVal = cellVal.toISOString().slice(0, 10);
          } else if (cellVal && typeof cellVal === 'object' && 'richText' in cellVal) {
            textVal = (cellVal.richText as Array<{ text: string }>).map((t) => t.text).join('');
          } else if (cellVal && typeof cellVal === 'object' && 'result' in cellVal) {
            const resVal = (cellVal as { result: unknown }).result;
            textVal = resVal instanceof Date ? resVal.toISOString().slice(0, 10) : String(resVal ?? '');
          } else {
            textVal = String(cellVal ?? '');
          }
          if (textVal.trim()) hasData = true;
          record[key] = textVal.trim();
        }
        if (hasData) rawRows.push({ sheetName: sheet.name, record });
      }
    }

    if (rawRows.length === 0) {
      throw new Error('No se encontraron hojas con cabeceras válidas del Cronopost (MES, TERRITORIO, PERSONAJE, CONTENIDO / TEMA).');
    }
  }

  const getField = (row: Record<string, string>, keys: string[]): string => {
    for (const [k, v] of Object.entries(row)) {
      const nk = norm(k);
      if (keys.some((cand) => nk === cand || nk.includes(cand))) return v;
    }
    return '';
  };

  const warnings: string[] = [];
  const lastMonthBySheet = new Map<string, string>();
  const seenFingerprints = new Map<string, number>();
  let intraFileDuplicates = 0;

  const normalizedRows: Array<{
    monthKey: string;
    monthLabel: string;
    weekRange: string;
    territory: string;
    personajeRaw: string;
    role: string;
    formatPlanned: string;
    productSku: string;
    contentTopic: string;
    executionFocus: string;
    ctaSuggested: string;
    kpiPrincipal: string;
    plannedDateLabel: string;
    plannedDate: Date | null;
    editorialStatus: string;
    manualResult: string;
    fingerprint: string;
  }> = [];

  for (const { sheetName, record } of rawRows) {
    const topic = getField(record, ['contenido / tema', 'contenido', 'tema']);
    if (!topic) continue;

    const mesRaw = getField(record, ['mes']);
    const sheetMonthHint = parseMonthKeyFromCell(sheetName, defaultYear, null).monthKey;
    const rawDateStr = getField(record, ['fecha de publicacion', 'fecha']);
    const dateHint = parsePlannedDate(rawDateStr, `${defaultYear}-01`).explicitMonthKey;

    const fallbackMonth =
      lastMonthBySheet.get(sheetName) ||
      dateHint ||
      sheetMonthHint ||
      params.defaultMonthKey ||
      null;

    const parsedMonth = parseMonthKeyFromCell(mesRaw, defaultYear, fallbackMonth);
    if (!parsedMonth.monthKey) {
      warnings.push(
        `Fila "${topic}" en hoja "${sheetName}" omitida: no se pudo determinar el mes (columna MES="${mesRaw || 'vacía'}").`
      );
      continue;
    }

    const monthKey = parsedMonth.monthKey;
    if (!parsedMonth.inferredFromFallback) {
      lastMonthBySheet.set(sheetName, monthKey);
    }

    const plannedInfo = parsePlannedDate(rawDateStr, monthKey);
    if (plannedInfo.explicitMonthKey && plannedInfo.explicitMonthKey !== monthKey) {
      warnings.push(
        `Posible cruce de mes en "${topic}": columna MES indica ${monthKey}, pero la fecha "${plannedInfo.label}" cae en ${plannedInfo.explicitMonthKey}. Se mantuvo ${monthKey}.`
      );
    }

    const personajeRaw = getField(record, ['personaje', 'creador']) || 'Marca';
    const productSku = getField(record, ['producto / sku', 'producto', 'sku']);
    const fingerprint = buildCronopostFingerprint({
      monthKey,
      personajeRaw,
      contentTopic: topic,
      plannedDateLabel: plannedInfo.label,
      productSku
    });

    const seenCount = (seenFingerprints.get(fingerprint) ?? 0) + 1;
    seenFingerprints.set(fingerprint, seenCount);
    if (seenCount > 1) {
      intraFileDuplicates++;
      warnings.push(
        `Fila repetida dentro del mismo archivo (${monthKey}): "${personajeRaw} · ${topic}" (${plannedInfo.label || 'sin fecha'}). Se consolidará en un único registro.`
      );
    }

    normalizedRows.push({
      monthKey,
      monthLabel: parsedMonth.monthLabel,
      weekRange: getField(record, ['semana']),
      territory: getField(record, ['territorio', 'pilar']),
      personajeRaw,
      role: getField(record, ['rol']),
      formatPlanned: getField(record, ['formato']),
      productSku,
      contentTopic: topic,
      executionFocus: getField(record, ['ejecucion / enfoque', 'ejecucion', 'enfoque']),
      ctaSuggested: getField(record, ['cta sugerido', 'cta']),
      kpiPrincipal: getField(record, ['kpi principal', 'kpi']),
      plannedDateLabel: plannedInfo.label,
      plannedDate: plannedInfo.date,
      editorialStatus: getField(record, ['estado']),
      manualResult: getField(record, ['resultado']),
      fingerprint
    });
  }

  // Deduplicar filas idénticas dentro del mismo archivo antes de comparar contra BD (prevalece la última aparición)
  const dedupMap = new Map<string, (typeof normalizedRows)[number]>();
  for (const row of normalizedRows) {
    dedupMap.set(row.fingerprint, row);
  }
  const uniqueRows = Array.from(dedupMap.values());

  const monthBreakdown: Record<string, number> = {};
  for (const r of uniqueRows) {
    monthBreakdown[r.monthKey] = (monthBreakdown[r.monthKey] ?? 0) + 1;
  }

  const brand = await prisma.brand.findFirst({ where: { slug: 'fideos-sumesa' } });
  const detectedMonths = Object.keys(monthBreakdown);
  const lockedSet = await getLockedMonthsSet(brand?.id, detectedMonths);
  const lockedMonthsFound = detectedMonths.filter((m) => lockedSet.has(m));
  if (lockedMonthsFound.length > 0) {
    warnings.push(
      `Mes(es) cerrado(s) en expediente (${lockedMonthsFound.join(', ')}): debes reabrir el cierre mensual antes de importar filas del Cronopost para esos meses.`
    );
  }
  const existingEntries = brand
    ? await prisma.cronopostEntry.findMany({ where: { brandId: brand.id } })
    : [];

  const findExistingMatch = (row: (typeof uniqueRows)[number]) => {
    const rowAlias = norm(deriveShortCreatorAlias(row.personajeRaw));
    const rowDate = norm(row.plannedDateLabel);
    const rowSku = norm(row.productSku);
    const rowTopic = norm(row.contentTopic);

    const sameMonthAndTopic = existingEntries.filter(
      (e) =>
        e.monthKey === row.monthKey &&
        norm(e.contentTopic) === rowTopic &&
        (norm(e.personajeRaw) === norm(row.personajeRaw) || norm(deriveShortCreatorAlias(e.personajeRaw)) === rowAlias)
    );

    if (sameMonthAndTopic.length === 0) return null;

    // Prioridad 1: coincidencia exacta incluyendo fecha planeada (evita mezclar dos piezas del mismo creador/tema en fechas distintas del mismo mes)
    const exactDate = sameMonthAndTopic.find((e) => norm(e.plannedDateLabel || '') === rowDate);
    if (exactDate) return exactDate;

    // Prioridad 2: si una no tiene fecha, usar coincidencia de SKU solo si solo existe 1 candidata sin fecha
    if (!rowDate) {
      return sameMonthAndTopic.find((e) => !e.plannedDateLabel && norm(e.productSku || '') === rowSku) || null;
    }
    return null;
  };

  if (params.mode === 'preview') {
    let willUpdate = 0;
    let willCreate = 0;
    for (const row of uniqueRows) {
      if (findExistingMatch(row)) willUpdate++;
      else willCreate++;
    }

    return {
      checksumSha256,
      rowCount: uniqueRows.length,
      intraFileDuplicates,
      monthBreakdown,
      willCreate,
      willUpdate,
      warnings,
      sample: uniqueRows.slice(0, 6)
    };
  }

  if (!brand) throw new Error('Marca base Fideos Sumesa no encontrada.');
  await assertNoLockedMonths(detectedMonths, 'Importar Cronopost');

  await prisma.rawExtraction.create({
    data: {
      sourceType: 'cronopost_import',
      endpointOrFile: params.fileName,
      checksumSha256,
      payloadJson: JSON.stringify({
        rowCount: uniqueRows.length,
        monthBreakdown,
        warnings,
        rows: uniqueRows
      }),
      status: 'success'
    }
  });

  const allContentItems = await prisma.contentItem.findMany({
    include: { creator: true }
  });

  let createdCount = 0;
  let updatedCount = 0;
  let autoMatchedCount = 0;

  for (const row of uniqueRows) {
    const alias = deriveShortCreatorAlias(row.personajeRaw);
    const creator = await prisma.creator.upsert({
      where: { brandId_fullName: { brandId: brand.id, fullName: row.personajeRaw } },
      update: {},
      create: {
        brandId: brand.id,
        fullName: row.personajeRaw,
        displayName: alias,
        isInternal: norm(row.personajeRaw) === 'marca'
      }
    });

    const existingRow = findExistingMatch(row);

    // Buscar mejor match contra ContentItem existente del MISMO mes (caption similarity + ventana ±3 días)
    const snippet = extractCaptionSnippet(`${row.executionFocus} ${row.contentTopic} ${row.productSku}`);
    let bestMatchId: string | null = null;
    let bestScore = 0;

    if (!existingRow?.contentItemId) {
      for (const item of allContentItems) {
        if (item.monthKey !== row.monthKey) continue;
        const itemText = norm(`${item.caption ?? ''} ${item.titleOrTopic ?? ''}`);
        let score = tokenSimilarity(snippet, itemText);
        if (item.creator?.displayName && norm(item.creator.displayName) === norm(alias)) {
          score += 0.25;
        }
        if (row.plannedDate) {
          const diffDays = Math.abs(item.publishedAt.getTime() - row.plannedDate.getTime()) / (1000 * 60 * 60 * 24);
          if (diffDays <= 3) score += 0.2;
        }
        if (score > bestScore && score >= 0.45) {
          bestScore = score;
          bestMatchId = item.id;
        }
      }
    }

    const existingCrono = bestMatchId
      ? await prisma.cronopostEntry.findUnique({ where: { contentItemId: bestMatchId } })
      : null;
    const finalMatchId = existingRow?.contentItemId ?? (existingCrono ? null : bestMatchId);

    if (existingRow) {
      await prisma.cronopostEntry.update({
        where: { id: existingRow.id },
        data: {
          monthLabel: row.monthLabel,
          weekRange: row.weekRange || null,
          territory: row.territory || null,
          creatorId: creator.id,
          personajeRaw: row.personajeRaw,
          role: row.role || null,
          formatPlanned: row.formatPlanned || null,
          productSku: row.productSku || null,
          executionFocus: row.executionFocus || null,
          ctaSuggested: row.ctaSuggested || null,
          kpiPrincipal: row.kpiPrincipal || null,
          plannedDateLabel: row.plannedDateLabel || null,
          plannedDate: row.plannedDate,
          editorialStatus: row.editorialStatus || null,
          manualResult: row.manualResult || existingRow.manualResult || null,
          contentItemId: finalMatchId,
          matchConfidence: existingRow.contentItemId
            ? existingRow.matchConfidence
            : finalMatchId
              ? Number(Math.min(1, bestScore).toFixed(2))
              : null,
          matchStatus: existingRow.contentItemId
            ? existingRow.matchStatus
            : finalMatchId
              ? 'auto_matched'
              : 'unmatched'
        }
      });
      updatedCount++;
    } else {
      const created = await prisma.cronopostEntry.create({
        data: {
          brandId: brand.id,
          monthKey: row.monthKey,
          monthLabel: row.monthLabel,
          weekRange: row.weekRange || null,
          territory: row.territory || null,
          creatorId: creator.id,
          personajeRaw: row.personajeRaw,
          role: row.role || null,
          formatPlanned: row.formatPlanned || null,
          productSku: row.productSku || null,
          contentTopic: row.contentTopic,
          executionFocus: row.executionFocus || null,
          ctaSuggested: row.ctaSuggested || null,
          kpiPrincipal: row.kpiPrincipal || null,
          plannedDateLabel: row.plannedDateLabel || null,
          plannedDate: row.plannedDate,
          editorialStatus: row.editorialStatus || null,
          manualResult: row.manualResult || null,
          contentItemId: finalMatchId,
          matchConfidence: finalMatchId ? Number(Math.min(1, bestScore).toFixed(2)) : null,
          matchStatus: finalMatchId ? 'auto_matched' : 'unmatched'
        }
      });
      existingEntries.push(created);
      createdCount++;
    }

    if (finalMatchId) {
      await prisma.contentItem.update({
        where: { id: finalMatchId },
        data: {
          creatorId: creator.id,
          territory: row.territory || undefined,
          productSku: row.productSku || undefined,
          role: row.role || undefined
        }
      });
      if (!existingRow?.contentItemId) autoMatchedCount++;
    }
  }

  return {
    checksumSha256,
    imported: createdCount + updatedCount,
    created: createdCount,
    updated: updatedCount,
    autoMatched: autoMatchedCount,
    monthBreakdown,
    intraFileDuplicates,
    warnings
  };
}
