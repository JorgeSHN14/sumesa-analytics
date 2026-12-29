import crypto from 'node:crypto';
import { prisma } from '../db';
import { calcNetFollowerGrowth, getMonthDateBounds } from './metricsEngine';
import { sanitizeSecrets } from './cryptoUtils';
import { addDaysIso, getOperationalContext } from './timeUtils';
import {
  getPublicSyncStatus,
  getRuntimeMetaCredentials,
  saveSyncConfig,
  SyncConfigInput
} from './syncConfigService';
import { isSignificantMetricDiff, recordConflictIfNeeded } from './conflictService';

export interface MetaConfigPayload {
  graphVersion?: string;
  pageId?: string;
  igAccountId?: string;
  accessToken?: string;
}

export type SyncLogLevel = 'info' | 'warn' | 'error';

export type SyncLogHook = (entry: {
  level: SyncLogLevel;
  platform: 'instagram' | 'facebook' | 'system';
  step: string;
  message: string;
  detail?: unknown;
}) => Promise<void> | void;

export interface MetaSyncRequest {
  monthKey?: string;
  startDate?: string; // YYYY-MM-DD
  endDate?: string;   // YYYY-MM-DD
  platforms: Array<'instagram' | 'facebook'>;
  mode?: 'snapshots_only' | 'daily_auto' | 'custom_range';
  extractionRunId?: string;
  onLog?: SyncLogHook;
}

export interface MetaSyncResult {
  operationalDate: string;
  operationalMonthKey: string;
  period: { startDate: string; endDate: string };
  metricsSynced: number;
  dailyMetricsSynced: number;
  itemsSynced: number;
  conflictsCreated: number;
  warningsCount: number;
  errorCount: number;
  warnings: string[];
}

export async function getPublicMetaStatus() {
  return getPublicSyncStatus();
}

export async function saveLocalMetaEnvConfig(payload: MetaConfigPayload & Partial<SyncConfigInput>) {
  return saveSyncConfig(payload);
}

export function sanitizeMetaPayload(raw: unknown): string {
  return sanitizeSecrets(JSON.stringify(raw));
}

function stripLoneSurrogates(text: string): string {
  return text.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
}

function safeTitleSlice(text: string, maxChars = 60): string {
  const firstLine = stripLoneSurrogates(text).split('\n')[0];
  return Array.from(firstLine).slice(0, maxChars).join('');
}

async function graphGet<T = Record<string, unknown>>(url: string): Promise<T> {
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  const json = (await res.json()) as Record<string, unknown>;
  if (!res.ok || json.error) {
    const errObj = json.error as { message?: string; code?: number } | undefined;
    const msg = sanitizeSecrets(errObj?.message || `HTTP ${res.status} al consultar Meta Graph API`);
    const err = new Error(msg) as Error & { metaCode?: number };
    err.metaCode = errObj?.code;
    throw err;
  }
  return json as T;
}

export function shiftMetaEndTimeToEcuadorDate(endTimeIso: string): string {
  const ms = new Date(endTimeIso).getTime() - 12 * 60 * 60 * 1000;
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Divide un rango en bloques <= 85 días (límite de 90 días para Facebook Page Insights).
 */
export function chunkDateRange(startDate: string, endDate: string, maxDays = 85): Array<{ start: string; end: string }> {
  const chunks: Array<{ start: string; end: string }> = [];
  let cursor = new Date(`${startDate}T00:00:00-05:00`);
  const end = new Date(`${endDate}T23:59:59-05:00`);

  while (cursor <= end) {
    const chunkEnd = new Date(cursor.getTime() + (maxDays - 1) * 24 * 60 * 60 * 1000);
    const actualEnd = chunkEnd < end ? chunkEnd : end;
    const shiftCursor = new Date(cursor.getTime() - 5 * 60 * 60 * 1000);
    const shiftEnd = new Date(actualEnd.getTime() - 5 * 60 * 60 * 1000);
    chunks.push({
      start: shiftCursor.toISOString().slice(0, 10),
      end: shiftEnd.toISOString().slice(0, 10)
    });
    cursor = new Date(actualEnd.getTime() + 24 * 60 * 60 * 1000);
  }
  return chunks;
}

/**
 * Divide un rango para Instagram Account Insights respetando el límite estricto de 30 días (2,592,000 s)
 * y alineando cada segmento al mes calendario para no mezclar meses.
 */
export function chunkIgAccountRanges(
  startDate: string,
  endDate: string
): Array<{ monthKey: string; start: string; end: string; isFullMonthSingleCall: boolean }> {
  const result: Array<{ monthKey: string; start: string; end: string; isFullMonthSingleCall: boolean }> = [];
  let y = Number(startDate.slice(0, 4));
  let m = Number(startDate.slice(5, 7));
  const endYm = endDate.slice(0, 7);

  while (`${y}-${String(m).padStart(2, '0')}` <= endYm) {
    const mKey = `${y}-${String(m).padStart(2, '0')}`;
    const bounds = getMonthDateBounds(mKey);
    const segStart = bounds.startDate > startDate ? bounds.startDate : startDate;
    const segEnd = bounds.endDate < endDate ? bounds.endDate : endDate;

    const dStart = new Date(`${segStart}T00:00:00-05:00`).getTime();
    const dEnd = new Date(`${segEnd}T23:59:59-05:00`).getTime();
    const diffSeconds = Math.floor((dEnd - dStart) / 1000);

    if (diffSeconds <= 2591999) {
      result.push({ monthKey: mKey, start: segStart, end: segEnd, isFullMonthSingleCall: true });
    } else {
      const splitEnd = `${mKey}-28`;
      const splitNext = `${mKey}-29`;
      result.push({ monthKey: mKey, start: segStart, end: splitEnd, isFullMonthSingleCall: false });
      result.push({ monthKey: mKey, start: splitNext, end: segEnd, isFullMonthSingleCall: false });
    }

    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return result;
}

export async function testMetaConnection() {
  const cfg = await getRuntimeMetaCredentials();
  if (!cfg.accessToken) {
    throw new Error('Falta configurar META_ACCESS_TOKEN en credenciales.');
  }
  const base = `https://graph.facebook.com/${cfg.graphVersion}`;
  const accountsRes = await graphGet<{
    data?: Array<{
      id: string;
      name: string;
      tasks?: string[];
      instagram_business_account?: { id: string; username?: string; followers_count?: number };
    }>;
  }>(
    `${base}/me/accounts?fields=id,name,tasks,instagram_business_account{id,username,followers_count}&access_token=${encodeURIComponent(cfg.accessToken)}`
  );

  let directIg: Record<string, unknown> | null = null;
  if (cfg.igAccountId) {
    try {
      directIg = await graphGet(
        `${base}/${cfg.igAccountId}?fields=id,username,name,followers_count,media_count&access_token=${encodeURIComponent(cfg.accessToken)}`
      );
    } catch {
      directIg = null;
    }
  }

  const connections = await prisma.apiConnection.findMany();
  for (const conn of connections) {
    await prisma.apiConnection.update({
      where: { id: conn.id },
      data: {
        status: 'connected',
        tokenHint: cfg.accessToken.slice(-6),
        lastValidatedAt: new Date(),
        lastErrorMessage: null
      }
    });
  }

  return {
    connected: true,
    graphVersion: cfg.graphVersion,
    pagesFound: accountsRes.data ?? [],
    directIg
  };
}

const COUNTRY_NAMES: Record<string, string> = {
  EC: 'Ecuador',
  US: 'Estados Unidos',
  ES: 'España',
  VE: 'Venezuela',
  CO: 'Colombia',
  PE: 'Perú',
  CL: 'Chile',
  MX: 'México',
  AR: 'Argentina',
  CA: 'Canadá',
  IT: 'Italia'
};

export async function syncFromMetaApi(req: MetaSyncRequest): Promise<MetaSyncResult> {
  const cfg = await getRuntimeMetaCredentials();
  if (!cfg.accessToken) {
    throw new Error('Configura primero el Access Token de Meta para extraer datos.');
  }

  const opCtx = getOperationalContext(new Date(), cfg.cutoffHour);
  const mode = req.mode || (req.monthKey || (req.startDate && req.endDate) ? 'custom_range' : 'snapshots_only');
  const isSnapshotsOnly = mode === 'snapshots_only';

  const rawBounds = isSnapshotsOnly
    ? {
        startDate: opCtx.operationalDate,
        endDate: opCtx.operationalDate
      }
    : mode === 'daily_auto'
      ? {
          startDate: `${opCtx.operationalMonthKey}-01`,
          endDate: opCtx.operationalDate
        }
      : req.monthKey
        ? getMonthDateBounds(req.monthKey)
        : {
            startDate: req.startDate || `${opCtx.operationalMonthKey}-01`,
            endDate: req.endDate || opCtx.operationalDate
          };

  const bounds =
    rawBounds.startDate <= opCtx.operationalDate && rawBounds.endDate > opCtx.operationalDate
      ? { startDate: rawBounds.startDate, endDate: opCtx.operationalDate }
      : rawBounds;

  const base = `https://graph.facebook.com/${cfg.graphVersion}`;
  const brand = await prisma.brand.findFirst({ where: { slug: 'fideos-sumesa' } });
  if (!brand) throw new Error('Marca Fideos Sumesa no encontrada.');

  const warnings: string[] = [];
  let metricsSynced = 0;
  let dailyMetricsSynced = 0;
  let itemsSynced = 0;
  let conflictsCreated = 0;
  let errorCount = 0;

  const emitLog = async (
    level: SyncLogLevel,
    platform: 'instagram' | 'facebook' | 'system',
    step: string,
    message: string,
    detail?: unknown
  ) => {
    const cleanMsg = sanitizeSecrets(message);
    if (level === 'warn') warnings.push(cleanMsg);
    if (level === 'error') {
      errorCount++;
      warnings.push(cleanMsg);
    }
    if (req.onLog) {
      await req.onLog({
        level,
        platform,
        step,
        message: cleanMsg,
        detail: detail !== undefined ? JSON.parse(sanitizeSecrets(JSON.stringify(detail))) : undefined
      });
    }
  };

  await emitLog(
    'info',
    'system',
    'init',
    `Iniciando extracción (${mode}) para ventana ${bounds.startDate} .. ${bounds.endDate}. Fecha operativa asignada: ${opCtx.operationalDate} (${opCtx.isBeforeCutoff ? 'corte madrugada < 02:00 AM -> día previo' : 'jornada vigente'}).`
  );

  // Caché de meses cerrados/bloqueados (v3)
  const lockedRows = await prisma.monthlyClosure.findMany({
    where: { brandId: brand.id, isLocked: true },
    select: { monthKey: true }
  });
  const lockedMonths = new Set(lockedRows.map((r) => r.monthKey));
  const loggedLockedDailyMonths = new Set<string>();

  const upsertDaily = async (params: {
    socialAccountId: string;
    metricDate: string;
    platform: 'instagram' | 'facebook';
    sourceScope: string;
    metricKey: string;
    metricValue: number | null;
    definitionVersion: string;
  }) => {
    const mKey = params.metricDate.slice(0, 7);
    if (lockedMonths.has(mKey)) {
      if (!loggedLockedDailyMonths.has(`${params.platform}:${mKey}`)) {
        loggedLockedDailyMonths.add(`${params.platform}:${mKey}`);
        await emitLog(
          'info',
          params.platform,
          'closure_lock',
          `Mes ${mKey} cerrado: se omite modificación automática de serie diaria.`
        );
      }
      return;
    }
    await prisma.dailyAccountMetric.upsert({
      where: {
        socialAccountId_metricDate_sourceScope_metricKey: {
          socialAccountId: params.socialAccountId,
          metricDate: params.metricDate,
          sourceScope: params.sourceScope,
          metricKey: params.metricKey
        }
      },
      update: {
        metricValue: params.metricValue,
        sourceSystem: 'meta_api',
        definitionVersion: params.definitionVersion,
        extractionRunId: req.extractionRunId ?? null
      },
      create: {
        socialAccountId: params.socialAccountId,
        metricDate: params.metricDate,
        monthKey: mKey,
        platform: params.platform,
        sourceScope: params.sourceScope,
        metricKey: params.metricKey,
        metricValue: params.metricValue,
        sourceSystem: 'meta_api',
        definitionVersion: params.definitionVersion,
        extractionRunId: req.extractionRunId ?? null
      }
    });
    dailyMetricsSynced++;
  };

  const upsertMonthlySafe = async (params: {
    socialAccountId: string;
    monthKey: string;
    platform: 'instagram' | 'facebook';
    sourceScope: string;
    metricKey: string;
    metricValue: number | null;
    definitionVersion: string;
    extractionId?: string;
    dataStatus?: string;
    notes?: string;
  }) => {
    if (lockedMonths.has(params.monthKey)) {
      await emitLog(
        'info',
        params.platform,
        'closure_lock',
        `Mes ${params.monthKey} bloqueado en expediente: se omite modificación automática de ${params.metricKey}.`
      );
      return;
    }

    const existing = await prisma.monthlyAccountMetric.findUnique({
      where: {
        socialAccountId_monthKey_sourceScope_metricKey: {
          socialAccountId: params.socialAccountId,
          monthKey: params.monthKey,
          sourceScope: params.sourceScope,
          metricKey: params.metricKey
        }
      }
    });

    if (
      existing &&
      existing.sourceSystem !== 'meta_api' &&
      existing.metricValue !== null &&
      params.metricValue !== null &&
      isSignificantMetricDiff(existing.metricValue, params.metricValue)
    ) {
      const { created } = await recordConflictIfNeeded({
        socialAccountId: params.socialAccountId,
        extractionRunId: req.extractionRunId,
        targetType: 'monthly_metric',
        platform: params.platform,
        monthKey: params.monthKey,
        sourceScope: params.sourceScope,
        metricKey: params.metricKey,
        existingValue: existing.metricValue,
        existingSource: existing.sourceSystem,
        incomingValue: params.metricValue,
        operationalDate: opCtx.operationalDate,
        definitionVersion: params.definitionVersion
      });
      if (created) {
        conflictsCreated++;
        await emitLog(
          'info',
          params.platform,
          'conflict_check',
          `Diferencia detectada en ${params.monthKey} · ${params.metricKey}: actual (${existing.sourceSystem})=${existing.metricValue} vs Meta API=${params.metricValue}. Queda pendiente de tu elección.`
        );
      }
      return;
    }

    await prisma.monthlyAccountMetric.upsert({
      where: {
        socialAccountId_monthKey_sourceScope_metricKey: {
          socialAccountId: params.socialAccountId,
          monthKey: params.monthKey,
          sourceScope: params.sourceScope,
          metricKey: params.metricKey
        }
      },
      update: {
        metricValue: params.metricValue,
        sourceSystem: 'meta_api',
        definitionVersion: params.definitionVersion,
        extractionId: params.extractionId,
        dataStatus: params.dataStatus ?? 'real',
        notes: params.notes
      },
      create: {
        socialAccountId: params.socialAccountId,
        monthKey: params.monthKey,
        platform: params.platform,
        sourceScope: params.sourceScope,
        metricKey: params.metricKey,
        metricValue: params.metricValue,
        sourceSystem: 'meta_api',
        definitionVersion: params.definitionVersion,
        extractionId: params.extractionId,
        dataStatus: params.dataStatus ?? 'real',
        notes: params.notes
      }
    });
    metricsSynced++;
  };

  // =========================================================================
  // 1. INSTAGRAM EXTRACTION
  // =========================================================================
  if (req.platforms.includes('instagram')) {
    if (!cfg.igAccountId) {
      await emitLog('error', 'instagram', 'config', 'Omitido Instagram: falta configurar IG Business ID.');
    } else {
      const igAccount = await prisma.socialAccount.upsert({
        where: { platform_externalAccountId: { platform: 'instagram', externalAccountId: cfg.igAccountId } },
        update: { isActive: true },
        create: {
          brandId: brand.id,
          platform: 'instagram',
          externalAccountId: cfg.igAccountId,
          accountName: 'Fideos Sumesa (Instagram)',
          isActive: true
        }
      });

      await prisma.socialAccount.updateMany({
        where: { brandId: brand.id, platform: 'instagram', externalAccountId: { startsWith: 'pending-' } },
        data: { isActive: false }
      });

      // 1.1 Perfil IG (snapshot seguidores actuales atribuido a operationalDate / mes)
      try {
        const profile = await graphGet<{ id: string; username?: string; followers_count?: number }>(
          `${base}/${cfg.igAccountId}?fields=id,username,followers_count&access_token=${encodeURIComponent(cfg.accessToken)}`
        );
        if (profile.username) {
          await prisma.socialAccount.update({ where: { id: igAccount.id }, data: { username: profile.username } });
        }
        if (typeof profile.followers_count === 'number') {
          const rangeIncludesCurrent = bounds.endDate >= opCtx.operationalDate || bounds.endDate.slice(0, 7) >= opCtx.operationalMonthKey;
          if (rangeIncludesCurrent) {
            await upsertDaily({
              socialAccountId: igAccount.id,
              metricDate: opCtx.operationalDate,
              platform: 'instagram',
              sourceScope: 'account_panel',
              metricKey: 'followers_close',
              metricValue: profile.followers_count,
              definitionVersion: `${cfg.graphVersion}:ig_profile_followers_count`
            });
            await upsertMonthlySafe({
              socialAccountId: igAccount.id,
              monthKey: opCtx.operationalMonthKey,
              platform: 'instagram',
              sourceScope: 'account_panel',
              metricKey: 'followers_close',
              metricValue: profile.followers_count,
              definitionVersion: `${cfg.graphVersion}:ig_profile_followers_count`
            });
            await emitLog(
              'info',
              'instagram',
              'ig_profile',
              `Seguidores actuales IG (${profile.followers_count}) guardados en fecha operativa ${opCtx.operationalDate}.`
            );
          }
        }
      } catch (e) {
        await emitLog('error', 'instagram', 'ig_profile', `IG perfil: ${(e as Error).message}`);
      }

      // 1.2 Insights mensuales IG (solo cuando no es snapshots_only)
      if (!isSnapshotsOnly) {
        const igChunks = chunkIgAccountRanges(bounds.startDate, bounds.endDate);
        const igMonthlyAcc = new Map<string, Record<string, number>>();
        const igReachByMonth = new Map<string, { value: number; isPartial: boolean }>();

      for (const ch of igChunks) {
        const sinceUnix = Math.floor(new Date(`${ch.start}T00:00:00-05:00`).getTime() / 1000);
        const untilUnix = Math.floor(new Date(`${ch.end}T23:59:59-05:00`).getTime() / 1000);
        const rawResponses: Record<string, unknown> = {};

        for (const metricName of ['views', 'profile_views', 'total_interactions', 'profile_links_taps']) {
          try {
            const url = `${base}/${cfg.igAccountId}/insights?metric=${metricName}&period=day&metric_type=total_value&since=${sinceUnix}&until=${untilUnix}&access_token=${encodeURIComponent(cfg.accessToken)}`;
            const res = await graphGet<{ data?: Array<{ total_value?: { value?: unknown }; values?: Array<{ value: unknown }> }> }>(url);
            rawResponses[metricName] = res;
            const entry = res.data?.[0];
            if (!entry) continue;

            const bucket = igMonthlyAcc.get(ch.monthKey) ?? {};
            if (entry.total_value && typeof entry.total_value.value === 'number') {
              bucket[metricName] = (bucket[metricName] ?? 0) + entry.total_value.value;
            } else if (Array.isArray(entry.values)) {
              for (const v of entry.values) {
                if (typeof v.value === 'number') bucket[metricName] = (bucket[metricName] ?? 0) + v.value;
              }
            }
            igMonthlyAcc.set(ch.monthKey, bucket);
          } catch (err) {
            await emitLog('error', 'instagram', 'ig_insights', `IG Insight '${metricName}' (${ch.start}..${ch.end}): ${(err as Error).message}`);
          }
        }

        // Vistas por tipo de seguidor
        try {
          const url = `${base}/${cfg.igAccountId}/insights?metric=views&period=day&metric_type=total_value&breakdown=follow_type&since=${sinceUnix}&until=${untilUnix}&access_token=${encodeURIComponent(cfg.accessToken)}`;
          const res = await graphGet<{
            data?: Array<{ total_value?: { breakdowns?: Array<{ results?: Array<{ dimension_values?: string[]; value?: number }> }> } }>;
          }>(url);
          rawResponses['views_by_follow_type'] = res;
          const results = res.data?.[0]?.total_value?.breakdowns?.[0]?.results ?? [];
          const bucket = igMonthlyAcc.get(ch.monthKey) ?? {};
          for (const r of results) {
            const dim = (r.dimension_values?.[0] || '').toUpperCase();
            if (typeof r.value !== 'number') continue;
            if (dim === 'FOLLOWER') bucket['views_followers'] = (bucket['views_followers'] ?? 0) + r.value;
            if (dim === 'NON_FOLLOWER') bucket['views_non_followers'] = (bucket['views_non_followers'] ?? 0) + r.value;
          }
          igMonthlyAcc.set(ch.monthKey, bucket);
        } catch (err) {
          await emitLog('error', 'instagram', 'ig_follow_type', `IG 'views' breakdown follow_type (${ch.start}..${ch.end}): ${(err as Error).message}`);
        }

        // Follows & Unfollows
        try {
          const url = `${base}/${cfg.igAccountId}/insights?metric=follows_and_unfollows&period=day&metric_type=total_value&breakdown=follow_type&since=${sinceUnix}&until=${untilUnix}&access_token=${encodeURIComponent(cfg.accessToken)}`;
          const res = await graphGet<{
            data?: Array<{ total_value?: { breakdowns?: Array<{ results?: Array<{ dimension_values?: string[]; value?: number }> }> } }>;
          }>(url);
          rawResponses['follows_and_unfollows'] = res;
          const results = res.data?.[0]?.total_value?.breakdowns?.[0]?.results ?? [];
          const bucket = igMonthlyAcc.get(ch.monthKey) ?? {};
          for (const r of results) {
            const dim = (r.dimension_values?.[0] || '').toUpperCase();
            if (typeof r.value !== 'number') continue;
            if (dim === 'FOLLOWER') bucket['follows'] = (bucket['follows'] ?? 0) + r.value;
            if (dim === 'NON_FOLLOWER') bucket['unfollows'] = (bucket['unfollows'] ?? 0) + r.value;
          }
          igMonthlyAcc.set(ch.monthKey, bucket);
        } catch (err) {
          await emitLog('error', 'instagram', 'ig_follows', `IG 'follows_and_unfollows' (${ch.start}..${ch.end}): ${(err as Error).message}`);
        }

        // Alcance diario (time_series -> daily_reach no aditivo en DailyAccountMetric)
        try {
          const urlDailyReach = `${base}/${cfg.igAccountId}/insights?metric=reach&period=day&metric_type=time_series&since=${sinceUnix}&until=${untilUnix}&access_token=${encodeURIComponent(cfg.accessToken)}`;
          const resDaily = await graphGet<{ data?: Array<{ values?: Array<{ value: number; end_time?: string }> }> }>(urlDailyReach);
          rawResponses['daily_reach_series'] = resDaily;
          for (const v of resDaily.data?.[0]?.values ?? []) {
            if (typeof v.value !== 'number' || !v.end_time) continue;
            const dStr = v.end_time.slice(0, 10);
            if (dStr >= bounds.startDate && dStr <= bounds.endDate) {
              await upsertDaily({
                socialAccountId: igAccount.id,
                metricDate: dStr,
                platform: 'instagram',
                sourceScope: 'account_panel',
                metricKey: 'daily_reach',
                metricValue: v.value,
                definitionVersion: `${cfg.graphVersion}:ig_daily_reach_time_series`
              });
            }
          }
        } catch (err) {
          await emitLog('warn', 'instagram', 'ig_daily_reach', `IG reach diario (${ch.start}..${ch.end}): ${(err as Error).message}`);
        }

        // Reach único mensual (<=30 días en 1 sola llamada por mes)
        if (ch.isFullMonthSingleCall || ch.start.endsWith('-01')) {
          try {
            const reachEnd = ch.isFullMonthSingleCall ? ch.end : `${ch.monthKey}-30`;
            const reachUntilUnix = Math.floor(new Date(`${reachEnd}T23:59:59-05:00`).getTime() / 1000);
            const url = `${base}/${cfg.igAccountId}/insights?metric=reach&period=day&metric_type=total_value&since=${sinceUnix}&until=${reachUntilUnix}&access_token=${encodeURIComponent(cfg.accessToken)}`;
            const res = await graphGet<{ data?: Array<{ total_value?: { value?: number } }> }>(url);
            rawResponses['reach'] = res;
            const reachVal = res.data?.[0]?.total_value?.value;
            if (typeof reachVal === 'number') {
              igReachByMonth.set(ch.monthKey, {
                value: reachVal,
                isPartial: !ch.isFullMonthSingleCall
              });
            }
          } catch (err) {
            await emitLog('error', 'instagram', 'ig_monthly_reach', `IG 'reach' (${ch.monthKey}): ${(err as Error).message}`);
          }
        }

        // Desglose por formato (Reels / Posts / Stories)
        for (const [apiMetric, suffix] of [
          ['views', 'views'],
          ['total_interactions', 'interactions']
        ] as const) {
          try {
            const url = `${base}/${cfg.igAccountId}/insights?metric=${apiMetric}&period=day&metric_type=total_value&breakdown=media_product_type&since=${sinceUnix}&until=${untilUnix}&access_token=${encodeURIComponent(cfg.accessToken)}`;
            const res = await graphGet<{
              data?: Array<{ total_value?: { breakdowns?: Array<{ results?: Array<{ dimension_values?: string[]; value?: number }> }> } }>;
            }>(url);
            rawResponses[`${apiMetric}_by_format`] = res;
            const results = res.data?.[0]?.total_value?.breakdowns?.[0]?.results ?? [];
            const bucket = igMonthlyAcc.get(ch.monthKey) ?? {};
            for (const r of results) {
              const rawType = (r.dimension_values?.[0] || '').toUpperCase();
              const val = typeof r.value === 'number' ? r.value : 0;
              if (rawType === 'REELS' || rawType === 'REEL') {
                bucket[`reels_${suffix}`] = (bucket[`reels_${suffix}`] ?? 0) + val;
              } else if (rawType === 'FEED' || rawType === 'POST' || rawType === 'CAROUSEL_ALBUM') {
                bucket[`posts_${suffix}`] = (bucket[`posts_${suffix}`] ?? 0) + val;
              } else if (rawType === 'STORY' || rawType === 'STORIES') {
                bucket[`stories_${suffix}`] = (bucket[`stories_${suffix}`] ?? 0) + val;
              }
            }
            igMonthlyAcc.set(ch.monthKey, bucket);
          } catch (err) {
            await emitLog('warn', 'instagram', 'ig_format_breakdown', `IG formato '${apiMetric}' (${ch.start}..${ch.end}): ${(err as Error).message}`);
          }
        }

        await prisma.rawExtraction.create({
          data: {
            socialAccountId: igAccount.id,
            sourceType: 'meta_api',
            endpointOrFile: `/${cfg.igAccountId}/insights`,
            checksumSha256: crypto.createHash('sha256').update(sanitizeMetaPayload(rawResponses)).digest('hex'),
            apiVersion: cfg.graphVersion,
            periodStart: ch.start,
            periodEnd: ch.end,
            payloadJson: sanitizeMetaPayload(rawResponses),
            status: 'success'
          }
        });
      }

      // Guardar acumulados mensuales IG en MonthlyAccountMetric
      for (const [mKey, vals] of igMonthlyAcc.entries()) {
        const mapKeys: Array<[string, string]> = [
          ['views', 'views'],
          ['profile_views', 'profile_visits'],
          ['total_interactions', 'interactions'],
          ['profile_links_taps', 'bio_link_taps'],
          ['views_followers', 'views_followers'],
          ['views_non_followers', 'views_non_followers'],
          ['follows', 'follows'],
          ['unfollows', 'unfollows'],
          ['reels_views', 'reels_views_approx'],
          ['posts_views', 'posts_views'],
          ['stories_views', 'stories_views'],
          ['reels_interactions', 'reels_interactions_approx']
        ];
        for (const [apiKey, dbKey] of mapKeys) {
          if (vals[apiKey] !== undefined) {
            await upsertMonthlySafe({
              socialAccountId: igAccount.id,
              monthKey: mKey,
              platform: 'instagram',
              sourceScope: 'account_panel',
              metricKey: dbKey,
              metricValue: vals[apiKey],
              definitionVersion: `${cfg.graphVersion}:ig_${apiKey}`
            });
          }
        }
        const net = calcNetFollowerGrowth(vals['follows'] ?? null, vals['unfollows'] ?? null);
        if (net !== null) {
          await upsertMonthlySafe({
            socialAccountId: igAccount.id,
            monthKey: mKey,
            platform: 'instagram',
            sourceScope: 'account_panel',
            metricKey: 'net_growth',
            metricValue: net,
            definitionVersion: `${cfg.graphVersion}:ig_follows_minus_unfollows`
          });
        }
      }

      for (const [mKey, reachInfo] of igReachByMonth.entries()) {
        await upsertMonthlySafe({
          socialAccountId: igAccount.id,
          monthKey: mKey,
          platform: 'instagram',
          sourceScope: 'account_panel',
          metricKey: 'panel_viewers',
          metricValue: reachInfo.value,
          definitionVersion: `${cfg.graphVersion}:ig_account_reach_total_value`,
          dataStatus: reachInfo.isPartial ? 'partial' : 'real',
          notes: reachInfo.isPartial ? 'Ventana de 30 días (días 1-30) por límite de 30 días de Meta IG Insights.' : undefined
        });
      }

      // 1.2b Serie diaria segmentada (6 tarjetas Business Suite IG -> DailyAccountMetric)
      const igDailyEnd = bounds.endDate > opCtx.operationalDate ? opCtx.operationalDate : bounds.endDate;
      const igAllDates: string[] = [];
      let cursorDate = bounds.startDate;
      while (cursorDate <= igDailyEnd) {
        igAllDates.push(cursorDate);
        cursorDate = addDaysIso(cursorDate, 1);
      }
      const igDailyDates = igAllDates.length > 45 ? igAllDates.slice(-31) : igAllDates;
      if (igAllDates.length > 45) {
        await emitLog(
          'info',
          'instagram',
          'ig_daily_suite',
          `Rango de ${igAllDates.length} días: serie diaria detallada IG extraída para los últimos 31 días (${igDailyDates[0]}..${igDailyDates[igDailyDates.length - 1]}) para proteger cuota Meta. Para un mes previo completo, extrae ese mes individualmente.`
        );
      }

      const igDailyKeyMap: Record<string, string> = {
        views: 'views',
        reach: 'daily_reach',
        total_interactions: 'interactions',
        profile_views: 'profile_visits',
        profile_links_taps: 'bio_link_taps'
      };
      let igDailyDaysSynced = 0;
      let igRateLimited = false;

      for (let idx = 0; idx < igDailyDates.length && !igRateLimited; idx += 3) {
        const batch = igDailyDates.slice(idx, idx + 3);
        await Promise.all(
          batch.map(async (dStr) => {
            const sdUnix = Math.floor(new Date(`${dStr}T00:00:00-05:00`).getTime() / 1000);
            const udUnix = Math.floor(new Date(`${dStr}T23:59:59-05:00`).getTime() / 1000);

            try {
              const suiteUrl = `${base}/${cfg.igAccountId}/insights?metric=views,reach,total_interactions,profile_views,profile_links_taps&period=day&metric_type=total_value&since=${sdUnix}&until=${udUnix}&access_token=${encodeURIComponent(cfg.accessToken)}`;
              const resSuite = await graphGet<{
                data?: Array<{ name?: string; total_value?: { value?: number } }>;
              }>(suiteUrl);

              let savedAny = false;
              for (const row of resSuite.data ?? []) {
                const dbKey = row.name ? igDailyKeyMap[row.name] : undefined;
                const val = row.total_value?.value;
                if (dbKey && typeof val === 'number') {
                  await upsertDaily({
                    socialAccountId: igAccount.id,
                    metricDate: dStr,
                    platform: 'instagram',
                    sourceScope: 'account_panel',
                    metricKey: dbKey,
                    metricValue: val,
                    definitionVersion: `${cfg.graphVersion}:ig_daily_suite_${row.name}`
                  });
                  savedAny = true;
                }
              }

              const folUrl = `${base}/${cfg.igAccountId}/insights?metric=follows_and_unfollows&period=day&metric_type=total_value&breakdown=follow_type&since=${sdUnix}&until=${udUnix}&access_token=${encodeURIComponent(cfg.accessToken)}`;
              const resFol = await graphGet<{
                data?: Array<{ total_value?: { breakdowns?: Array<{ results?: Array<{ dimension_values?: string[]; value?: number }> }> } }>;
              }>(folUrl);
              const folResults = resFol.data?.[0]?.total_value?.breakdowns?.[0]?.results ?? [];
              let dayFollows: number | null = null;
              let dayUnfollows: number | null = null;
              for (const r of folResults) {
                const dim = (r.dimension_values?.[0] || '').toUpperCase();
                if (typeof r.value !== 'number') continue;
                if (dim === 'FOLLOWER') dayFollows = (dayFollows ?? 0) + r.value;
                if (dim === 'NON_FOLLOWER') dayUnfollows = (dayUnfollows ?? 0) + r.value;
              }
              if (dayFollows !== null) {
                await upsertDaily({
                  socialAccountId: igAccount.id,
                  metricDate: dStr,
                  platform: 'instagram',
                  sourceScope: 'account_panel',
                  metricKey: 'follows',
                  metricValue: dayFollows,
                  definitionVersion: `${cfg.graphVersion}:ig_daily_follows`
                });
              }
              if (dayUnfollows !== null) {
                await upsertDaily({
                  socialAccountId: igAccount.id,
                  metricDate: dStr,
                  platform: 'instagram',
                  sourceScope: 'account_panel',
                  metricKey: 'unfollows',
                  metricValue: dayUnfollows,
                  definitionVersion: `${cfg.graphVersion}:ig_daily_unfollows`
                });
              }
              const dayNet = calcNetFollowerGrowth(dayFollows, dayUnfollows);
              if (dayNet !== null) {
                await upsertDaily({
                  socialAccountId: igAccount.id,
                  metricDate: dStr,
                  platform: 'instagram',
                  sourceScope: 'account_panel',
                  metricKey: 'net_growth',
                  metricValue: dayNet,
                  definitionVersion: `${cfg.graphVersion}:ig_daily_net_growth`
                });
              }

              if (savedAny || dayFollows !== null) igDailyDaysSynced++;
            } catch (err) {
              const mErr = err as Error & { metaCode?: number };
              if (mErr.metaCode === 4 || mErr.metaCode === 17 || mErr.metaCode === 613) {
                igRateLimited = true;
              }
              await emitLog('warn', 'instagram', 'ig_daily_suite', `IG serie diaria ${dStr}: ${mErr.message}`);
            }
          })
        );
      }
      if (igDailyDaysSynced > 0) {
        await emitLog(
          'info',
          'instagram',
          'ig_daily_suite',
          `Tarjetas diarias IG Business Suite sincronizadas para ${igDailyDaysSynced} día(s) (${igDailyDates[0]}..${igDailyDates[igDailyDates.length - 1]}).`
        );
      }
      } // fin bloque !isSnapshotsOnly insights mensuales IG

      // 1.4 Demografía IG (guardada día por día en DailyAudienceSnapshot y consolidada al mes si está vigente)
      const nowMs = Date.now();
      const rangeEndMs = new Date(`${bounds.endDate}T23:59:59-05:00`).getTime();
      const daysSinceEnd = (nowMs - rangeEndMs) / (1000 * 60 * 60 * 24);
      const demoMonthKey =
        isSnapshotsOnly || bounds.endDate >= opCtx.operationalDate
          ? opCtx.operationalMonthKey
          : bounds.endDate.slice(0, 7);

      if (!isSnapshotsOnly && daysSinceEnd > 15) {
        await emitLog(
          'info',
          'instagram',
          'ig_demographics',
          `Demografía histórica omitida para ${demoMonthKey}: Meta API solo entrega snapshot móvil de los últimos 30 días (no meses cerrados antiguos).`
        );
      } else {
        const snapshotCaptureDate =
          isSnapshotsOnly || bounds.endDate >= opCtx.operationalDate ? opCtx.operationalDate : null;

        for (const [dim, breakdown] of [
          ['age', 'age'],
          ['gender', 'gender'],
          ['country', 'country'],
          ['city', 'city']
        ] as const) {
          try {
            const url = `${base}/${cfg.igAccountId}/insights?metric=follower_demographics&period=lifetime&metric_type=total_value&timeframe=last_30_days&breakdown=${breakdown}&access_token=${encodeURIComponent(cfg.accessToken)}`;
            const res = await graphGet<{
              data?: Array<{ total_value?: { breakdowns?: Array<{ results?: Array<{ dimension_values?: string[]; value?: number }> }> } }>;
            }>(url);
            const results = res.data?.[0]?.total_value?.breakdowns?.[0]?.results ?? [];
            const total = results.reduce((s, r) => s + (typeof r.value === 'number' ? r.value : 0), 0);
            if (total > 0) {
              const sorted = [...results].sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
              const itemsToSave = dim === 'city' ? sorted.slice(0, 15) : sorted;
              for (const r of itemsToSave) {
                const rawKey = r.dimension_values?.[0] || 'Desconocido';
                const val = r.value ?? 0;
                const segKey =
                  dim === 'gender'
                    ? rawKey === 'F'
                      ? 'Mujeres'
                      : rawKey === 'M'
                        ? 'Hombres'
                        : rawKey === 'U'
                          ? 'No especificado'
                          : rawKey
                    : dim === 'country'
                      ? COUNTRY_NAMES[rawKey] ?? rawKey
                      : rawKey;
                const pct = Number(((val / total) * 100).toFixed(1));

                // Foto diaria histórica propia (siempre bajo operationalDate cuando la corrida cubre el corte actual)
                if (snapshotCaptureDate && !lockedMonths.has(snapshotCaptureDate.slice(0, 7))) {
                  await prisma.dailyAudienceSnapshot.upsert({
                    where: {
                      socialAccountId_capturedDate_dimension_segmentKey: {
                        socialAccountId: igAccount.id,
                        capturedDate: snapshotCaptureDate,
                        dimension: dim,
                        segmentKey: segKey
                      }
                    },
                    update: {
                      percentage: pct,
                      countValue: val,
                      denominatorTotal: total,
                      sourceSystem: 'meta_api',
                      extractionRunId: req.extractionRunId ?? null
                    },
                    create: {
                      socialAccountId: igAccount.id,
                      capturedDate: snapshotCaptureDate,
                      monthKey: snapshotCaptureDate.slice(0, 7),
                      dimension: dim,
                      segmentKey: segKey,
                      percentage: pct,
                      countValue: val,
                      denominatorTotal: total,
                      sourceSystem: 'meta_api',
                      extractionRunId: req.extractionRunId ?? null
                    }
                  });
                }

                // Consolidado mensual (con verificación de cierre y conflictos manuales)
                if (!lockedMonths.has(demoMonthKey)) {
                  const existingDemo = await prisma.audienceDemographic.findUnique({
                    where: {
                      socialAccountId_monthKey_dimension_segmentKey: {
                        socialAccountId: igAccount.id,
                        monthKey: demoMonthKey,
                        dimension: dim,
                        segmentKey: segKey
                      }
                    }
                  });

                  if (
                    existingDemo &&
                    existingDemo.sourceSystem !== 'meta_api' &&
                    existingDemo.percentage !== null &&
                    isSignificantMetricDiff(existingDemo.percentage, pct)
                  ) {
                    const { created } = await recordConflictIfNeeded({
                      socialAccountId: igAccount.id,
                      extractionRunId: req.extractionRunId,
                      targetType: 'audience_demographic',
                      platform: 'instagram',
                      monthKey: demoMonthKey,
                      sourceScope: dim,
                      metricKey: segKey,
                      existingValue: existingDemo.percentage,
                      existingSource: existingDemo.sourceSystem,
                      incomingValue: pct,
                      operationalDate: opCtx.operationalDate,
                      definitionVersion: `${cfg.graphVersion}:ig_follower_demographics_${dim}`
                    });
                    if (created) conflictsCreated++;
                  } else {
                    await prisma.audienceDemographic.upsert({
                      where: {
                        socialAccountId_monthKey_dimension_segmentKey: {
                          socialAccountId: igAccount.id,
                          monthKey: demoMonthKey,
                          dimension: dim,
                          segmentKey: segKey
                        }
                      },
                      update: { percentage: pct, countValue: val, denominatorTotal: total, sourceSystem: 'meta_api' },
                      create: {
                        socialAccountId: igAccount.id,
                        monthKey: demoMonthKey,
                        dimension: dim,
                        segmentKey: segKey,
                        percentage: pct,
                        countValue: val,
                        denominatorTotal: total,
                        sourceSystem: 'meta_api'
                      }
                    });
                  }
                }
              }
            }
          } catch (err) {
            await emitLog('error', 'instagram', 'ig_demographics', `IG Demografía '${dim}': ${(err as Error).message}`);
          }
        }
      }

      // 1.5 Medios / Publicaciones IG (solo cuando no es snapshots_only)
      if (!isSnapshotsOnly) {
      try {
        let nextUrl: string | undefined = `${base}/${cfg.igAccountId}/media?fields=id,caption,media_type,media_product_type,timestamp,permalink,like_count,comments_count&limit=50&access_token=${encodeURIComponent(cfg.accessToken)}`;
        const rangeStartMs = new Date(`${bounds.startDate}T00:00:00-05:00`).getTime();
        const rangeEndMs = new Date(`${bounds.endDate}T23:59:59-05:00`).getTime();
        const aggPosts = new Map<string, { posts: number; views: number; reach: number; interactions: number }>();

        while (nextUrl) {
          const mediaRes: {
            data?: Array<{
              id: string;
              caption?: string;
              media_type?: string;
              media_product_type?: string;
              timestamp: string;
              permalink?: string;
              like_count?: number;
              comments_count?: number;
            }>;
            paging?: { next?: string };
          } = await graphGet(nextUrl);

          const list = mediaRes.data ?? [];
          let stopPaging = false;

          for (const m of list) {
            const pubDate = new Date(m.timestamp);
            const tMs = pubDate.getTime();
            if (tMs < rangeStartMs) {
              stopPaging = true;
              continue;
            }
            if (tMs > rangeEndMs) continue;

            const shifted = new Date(pubDate.getTime() - 5 * 60 * 60 * 1000);
            const mKey = shifted.toISOString().slice(0, 7);
            if (lockedMonths.has(mKey)) continue;
            const contentType =
              m.media_product_type === 'REELS' || m.media_type === 'VIDEO'
                ? 'reel'
                : m.media_type === 'CAROUSEL_ALBUM'
                  ? 'carousel'
                  : 'post';

            let views: number | null = null;
            let reach: number | null = null;
            let shares: number | null = null;
            let saves: number | null = null;
            let totalInt: number | null = null;

            try {
              const ins = await graphGet<{ data?: Array<{ name: string; values?: Array<{ value: number }> }> }>(
                `${base}/${m.id}/insights?metric=views,reach,saved,shares,total_interactions&access_token=${encodeURIComponent(cfg.accessToken)}`
              );
              for (const row of ins.data ?? []) {
                const v = row.values?.[0]?.value ?? null;
                if (row.name === 'views') views = v;
                if (row.name === 'reach') reach = v;
                if (row.name === 'saved') saves = v;
                if (row.name === 'shares') shares = v;
                if (row.name === 'total_interactions') totalInt = v;
              }
            } catch (err) {
              await emitLog('warn', 'instagram', 'ig_media_insights', `IG Media ${m.id} insights: ${(err as Error).message}`);
            }

            const likes = m.like_count ?? null;
            const comments = m.comments_count ?? null;
            const interactions = totalInt ?? ((likes ?? 0) + (comments ?? 0) + (shares ?? 0) + (saves ?? 0));

            const item = await prisma.contentItem.upsert({
              where: { socialAccountId_externalMediaId: { socialAccountId: igAccount.id, externalMediaId: m.id } },
              update: {
                monthKey: mKey,
                publishedAt: pubDate,
                contentType,
                titleOrTopic: m.caption ? safeTitleSlice(m.caption) : undefined,
                caption: m.caption ? stripLoneSurrogates(m.caption) : undefined,
                permalink: m.permalink ?? undefined
              },
              create: {
                socialAccountId: igAccount.id,
                externalMediaId: m.id,
                monthKey: mKey,
                publishedAt: pubDate,
                contentType,
                titleOrTopic: m.caption ? safeTitleSlice(m.caption) : `IG ${m.id}`,
                caption: m.caption ? stripLoneSurrogates(m.caption) : null,
                permalink: m.permalink ?? null,
                distribution: 'organic'
              }
            });

            await prisma.contentMetricSnapshot.upsert({
              where: {
                contentItemId_monthKey_sourceSystem: {
                  contentItemId: item.id,
                  monthKey: mKey,
                  sourceSystem: 'meta_api'
                }
              },
              update: { views, reach, interactions, likes, comments, shares, saves },
              create: {
                contentItemId: item.id,
                monthKey: mKey,
                views,
                reach,
                interactions,
                likes,
                comments,
                shares,
                saves,
                sourceSystem: 'meta_api'
              }
            });

            itemsSynced++;
            const bucket = aggPosts.get(mKey) ?? { posts: 0, views: 0, reach: 0, interactions: 0 };
            bucket.posts += 1;
            bucket.views += views ?? 0;
            bucket.reach += reach ?? 0;
            bucket.interactions += interactions ?? 0;
            aggPosts.set(mKey, bucket);
          }

          nextUrl = !stopPaging ? mediaRes.paging?.next : undefined;
        }

        for (const [mKey, bucket] of aggPosts.entries()) {
          for (const [metricKey, val] of [
            ['posts_count', bucket.posts],
            ['views', bucket.views],
            ['reach', bucket.reach],
            ['interactions', bucket.interactions]
          ] as const) {
            await upsertMonthlySafe({
              socialAccountId: igAccount.id,
              monthKey: mKey,
              platform: 'instagram',
              sourceScope: 'posts_aggregated',
              metricKey,
              metricValue: val,
              definitionVersion: `${cfg.graphVersion}:ig_media_${metricKey}_sum`
            });
          }
        }
      } catch (err) {
        await emitLog('error', 'instagram', 'ig_media', `IG Media list: ${(err as Error).message}`);
      }
      } // fin !isSnapshotsOnly media IG
    }
  }

  // =========================================================================
  // 2. FACEBOOK EXTRACTION
  // =========================================================================
  if (req.platforms.includes('facebook')) {
    if (!cfg.pageId) {
      await emitLog('error', 'facebook', 'config', 'Omitido Facebook: falta configurar Facebook Page ID.');
    } else {
      const fbAccount = await prisma.socialAccount.upsert({
        where: { platform_externalAccountId: { platform: 'facebook', externalAccountId: cfg.pageId } },
        update: { isActive: true },
        create: {
          brandId: brand.id,
          platform: 'facebook',
          externalAccountId: cfg.pageId,
          accountName: 'Fideos Sumesa (Facebook)',
          isActive: true
        }
      });

      await prisma.socialAccount.updateMany({
        where: { brandId: brand.id, platform: 'facebook', externalAccountId: { startsWith: 'pending-' } },
        data: { isActive: false }
      });

      let pageToken = cfg.accessToken;
      try {
        const pageInfo = await graphGet<{ id: string; name?: string; followers_count?: number; fan_count?: number; access_token?: string }>(
          `${base}/${cfg.pageId}?fields=id,name,followers_count,fan_count,access_token&access_token=${encodeURIComponent(cfg.accessToken)}`
        );
        if (pageInfo.access_token) pageToken = pageInfo.access_token;
        if (pageInfo.name) {
          await prisma.socialAccount.update({ where: { id: fbAccount.id }, data: { accountName: pageInfo.name } });
        }
        const fbLiveFollowers = typeof pageInfo.followers_count === 'number' ? pageInfo.followers_count : pageInfo.fan_count;
        if (typeof fbLiveFollowers === 'number' && (isSnapshotsOnly || bounds.endDate >= opCtx.operationalDate)) {
          await upsertDaily({
            socialAccountId: fbAccount.id,
            metricDate: opCtx.operationalDate,
            platform: 'facebook',
            sourceScope: 'page_overview',
            metricKey: 'followers_close',
            metricValue: fbLiveFollowers,
            definitionVersion: `${cfg.graphVersion}:fb_page_followers_count`
          });
          if (isSnapshotsOnly) {
            await upsertMonthlySafe({
              socialAccountId: fbAccount.id,
              monthKey: opCtx.operationalMonthKey,
              platform: 'facebook',
              sourceScope: 'page_overview',
              metricKey: 'followers_close',
              metricValue: fbLiveFollowers,
              definitionVersion: `${cfg.graphVersion}:fb_page_followers_count`
            });
          }
          await emitLog(
            'info',
            'facebook',
            'fb_profile',
            `Seguidores actuales FB (${fbLiveFollowers}) guardados en fecha operativa ${opCtx.operationalDate}.`
          );
        }
      } catch (err) {
        await emitLog('error', 'facebook', 'fb_page_info', `FB Page info: ${(err as Error).message}`);
      }

      if (!isSnapshotsOnly) {
      const fbChunks = chunkDateRange(bounds.startDate, bounds.endDate, 85);
      const fbMonthlyAcc = new Map<string, Record<string, number>>();
      const fbFollowersCloseByMonth = new Map<string, { date: string; value: number }>();

      const fbDailyKeyMap: Record<string, { scope: string; dbKey: string }> = {
        page_views_total: { scope: 'page_overview', dbKey: 'profile_visits' },
        page_post_engagements: { scope: 'page_overview', dbKey: 'interactions' },
        page_follows: { scope: 'page_overview', dbKey: 'followers_close' },
        page_daily_follows_unique: { scope: 'page_overview', dbKey: 'follows' },
        page_daily_unfollows_unique: { scope: 'page_overview', dbKey: 'unfollows' },
        page_media_view: { scope: 'page_overview', dbKey: 'views' },
        page_total_media_view_unique: { scope: 'page_overview', dbKey: 'daily_viewers_sum' },
        page_total_actions: { scope: 'page_overview', dbKey: 'link_clicks' },
        page_video_views: { scope: 'video_3s_daily', dbKey: 'video_3s_views' }
      };

      for (const ch of fbChunks) {
        const sinceUnix = Math.floor(new Date(`${ch.start}T00:00:00-05:00`).getTime() / 1000);
        const untilUnix = Math.floor(new Date(`${ch.end}T23:59:59-05:00`).getTime() / 1000);
        const fbMetrics = Object.keys(fbDailyKeyMap);
        const rawFb: Record<string, unknown> = {};
        const dailyFollowsPair = new Map<string, { follows?: number; unfollows?: number }>();

        for (const metricName of fbMetrics) {
          try {
            const url = `${base}/${cfg.pageId}/insights?metric=${metricName}&period=day&since=${sinceUnix}&until=${untilUnix}&access_token=${encodeURIComponent(pageToken)}`;
            const res = await graphGet<{ data?: Array<{ values?: Array<{ value: number; end_time?: string }> }> }>(url);
            rawFb[metricName] = res;

            for (const v of res.data?.[0]?.values ?? []) {
              if (typeof v.value !== 'number') continue;
              const measuredDate = v.end_time ? shiftMetaEndTimeToEcuadorDate(v.end_time) : ch.start;
              if (measuredDate < bounds.startDate || measuredDate > bounds.endDate) continue;
              const mKey = measuredDate.slice(0, 7);

              // Guardar cada día real en DailyAccountMetric
              const mapped = fbDailyKeyMap[metricName];
              await upsertDaily({
                socialAccountId: fbAccount.id,
                metricDate: measuredDate,
                platform: 'facebook',
                sourceScope: mapped.scope,
                metricKey: mapped.dbKey,
                metricValue: v.value,
                definitionVersion: `${cfg.graphVersion}:fb_${metricName}`
              });

              if (metricName === 'page_daily_follows_unique' || metricName === 'page_daily_unfollows_unique') {
                const pair = dailyFollowsPair.get(measuredDate) ?? {};
                if (metricName === 'page_daily_follows_unique') pair.follows = v.value;
                else pair.unfollows = v.value;
                dailyFollowsPair.set(measuredDate, pair);
              }

              if (metricName === 'page_follows') {
                const prevSnap = fbFollowersCloseByMonth.get(mKey);
                if (!prevSnap || measuredDate >= prevSnap.date) {
                  fbFollowersCloseByMonth.set(mKey, { date: measuredDate, value: v.value });
                }
              } else {
                const bucket = fbMonthlyAcc.get(mKey) ?? {};
                bucket[metricName] = (bucket[metricName] ?? 0) + v.value;
                fbMonthlyAcc.set(mKey, bucket);
              }
            }
          } catch (err) {
            await emitLog('error', 'facebook', 'fb_insights', `FB Insight '${metricName}' (${ch.start}..${ch.end}): ${(err as Error).message}`);
          }
        }

        for (const [dDate, pair] of dailyFollowsPair.entries()) {
          const net = calcNetFollowerGrowth(pair.follows ?? null, pair.unfollows ?? null);
          if (net !== null) {
            await upsertDaily({
              socialAccountId: fbAccount.id,
              metricDate: dDate,
              platform: 'facebook',
              sourceScope: 'page_overview',
              metricKey: 'net_growth',
              metricValue: net,
              definitionVersion: `${cfg.graphVersion}:fb_daily_net_growth`
            });
          }
        }

        await prisma.rawExtraction.create({
          data: {
            socialAccountId: fbAccount.id,
            sourceType: 'meta_api',
            endpointOrFile: `/${cfg.pageId}/insights`,
            checksumSha256: crypto.createHash('sha256').update(sanitizeMetaPayload(rawFb)).digest('hex'),
            apiVersion: cfg.graphVersion,
            periodStart: ch.start,
            periodEnd: ch.end,
            payloadJson: sanitizeMetaPayload(rawFb),
            status: 'success'
          }
        });
      }

      for (const [mKey, vals] of fbMonthlyAcc.entries()) {
        for (const [apiKey, mapped] of Object.entries(fbDailyKeyMap)) {
          if (apiKey === 'page_follows') continue;
          if (vals[apiKey] !== undefined) {
            await upsertMonthlySafe({
              socialAccountId: fbAccount.id,
              monthKey: mKey,
              platform: 'facebook',
              sourceScope: mapped.scope,
              metricKey: mapped.dbKey,
              metricValue: vals[apiKey],
              definitionVersion: `${cfg.graphVersion}:fb_${apiKey}`
            });
          }
        }
        const net = calcNetFollowerGrowth(vals['page_daily_follows_unique'] ?? null, vals['page_daily_unfollows_unique'] ?? null);
        if (net !== null) {
          await upsertMonthlySafe({
            socialAccountId: fbAccount.id,
            monthKey: mKey,
            platform: 'facebook',
            sourceScope: 'page_overview',
            metricKey: 'net_growth',
            metricValue: net,
            definitionVersion: `${cfg.graphVersion}:fb_follows_minus_unfollows`
          });
        }
      }

      for (const [mKey, snap] of fbFollowersCloseByMonth.entries()) {
        await upsertMonthlySafe({
          socialAccountId: fbAccount.id,
          monthKey: mKey,
          platform: 'facebook',
          sourceScope: 'page_overview',
          metricKey: 'followers_close',
          metricValue: snap.value,
          definitionVersion: `${cfg.graphVersion}:fb_page_follows_snapshot`
        });
      }

      // Videos y Reels individuales de Facebook
      try {
        let nextFbVideos: string | undefined = `${base}/${cfg.pageId}/videos?fields=id,title,description,created_time,permalink_url,likes.summary(true).limit(0),comments.summary(true).limit(0)&limit=50&access_token=${encodeURIComponent(pageToken)}`;
        const rangeStartMs = new Date(`${bounds.startDate}T00:00:00-05:00`).getTime();
        const rangeEndMs = new Date(`${bounds.endDate}T23:59:59-05:00`).getTime();

        const sumObjValues = (val: unknown): number | null => {
          if (!val || typeof val !== 'object') return null;
          const entries = Object.values(val as Record<string, unknown>).filter((n): n is number => typeof n === 'number');
          return entries.length > 0 ? entries.reduce((s, n) => s + n, 0) : null;
        };

        while (nextFbVideos) {
          const vRes: {
            data?: Array<{
              id: string;
              title?: string;
              description?: string;
              created_time: string;
              permalink_url?: string;
              likes?: { summary?: { total_count?: number } };
              comments?: { summary?: { total_count?: number } };
            }>;
            paging?: { next?: string };
          } = await graphGet(nextFbVideos);

          let stopPaging = false;
          for (const vid of vRes.data ?? []) {
            const pubDate = new Date(vid.created_time);
            if (pubDate.getTime() < rangeStartMs) {
              stopPaging = true;
              continue;
            }
            if (pubDate.getTime() > rangeEndMs) continue;

            const shifted = new Date(pubDate.getTime() - 5 * 60 * 60 * 1000);
            const mKey = shifted.toISOString().slice(0, 7);
            if (lockedMonths.has(mKey)) continue;
            let totalVideoViews: number | null = null;
            let fbReelsTotalPlays: number | null = null;
            let blueReelsPlays: number | null = null;
            let reelReactions: number | null = null;
            let videoReactions: number | null = null;
            let socialComment: number | null = null;
            let socialShare: number | null = null;
            let storiesFallback: number | null = null;
            let storiesComment: number | null = null;
            let storiesShare: number | null = null;

            try {
              const fbVidMetrics = [
                'total_video_views',
                'fb_reels_total_plays',
                'blue_reels_play_count',
                'total_video_reactions_by_type_total',
                'post_video_likes_by_reaction_type',
                'post_video_social_actions',
                'total_video_stories_by_action_type'
              ].join(',');
              const ins = await graphGet<{ data?: Array<{ name: string; values?: Array<{ value: unknown }> }> }>(
                `${base}/${vid.id}/video_insights?metric=${fbVidMetrics}&access_token=${encodeURIComponent(pageToken)}`
              );
              for (const row of ins.data ?? []) {
                const v = row.values?.[0]?.value;
                if (row.name === 'total_video_views' && typeof v === 'number') totalVideoViews = v;
                if (row.name === 'fb_reels_total_plays' && typeof v === 'number') fbReelsTotalPlays = v;
                if (row.name === 'blue_reels_play_count' && typeof v === 'number') blueReelsPlays = v;
                if (row.name === 'post_video_likes_by_reaction_type') reelReactions = sumObjValues(v);
                if (row.name === 'total_video_reactions_by_type_total') videoReactions = sumObjValues(v);
                if (row.name === 'post_video_social_actions' && v && typeof v === 'object') {
                  const obj = v as Record<string, unknown>;
                  if (typeof obj.COMMENT === 'number') socialComment = obj.COMMENT;
                  else if (typeof obj.comment === 'number') socialComment = obj.comment;
                  if (typeof obj.SHARE === 'number') socialShare = obj.SHARE;
                  else if (typeof obj.share === 'number') socialShare = obj.share;
                }
                if (row.name === 'total_video_stories_by_action_type' && v && typeof v === 'object') {
                  const obj = v as Record<string, unknown>;
                  storiesFallback = sumObjValues(obj);
                  if (typeof obj.comment === 'number') storiesComment = obj.comment;
                  if (typeof obj.share === 'number') storiesShare = obj.share;
                }
              }
            } catch (err) {
              await emitLog('warn', 'facebook', 'fb_video_insights', `FB Video ${vid.id} insights: ${(err as Error).message}`);
            }

            const nodeLikes = typeof vid.likes?.summary?.total_count === 'number' ? vid.likes.summary.total_count : null;
            const nodeComments = typeof vid.comments?.summary?.total_count === 'number' ? vid.comments.summary.total_count : null;

            const v3s =
              totalVideoViews !== null && totalVideoViews > 0
                ? totalVideoViews
                : (blueReelsPlays ?? totalVideoViews);
            const views = fbReelsTotalPlays ?? totalVideoViews ?? null;
            const likes = reelReactions ?? videoReactions ?? nodeLikes;
            const comments = socialComment ?? nodeComments ?? storiesComment;
            const shares = socialShare ?? storiesShare;
            const interactions =
              likes !== null || comments !== null || shares !== null
                ? (likes ?? 0) + (comments ?? 0) + (shares ?? 0)
                : storiesFallback;

            const item = await prisma.contentItem.upsert({
              where: { socialAccountId_externalMediaId: { socialAccountId: fbAccount.id, externalMediaId: vid.id } },
              update: {
                monthKey: mKey,
                publishedAt: pubDate,
                titleOrTopic: vid.title || vid.description ? safeTitleSlice(vid.title || vid.description || '') : undefined,
                caption: vid.description ? stripLoneSurrogates(vid.description) : undefined,
                permalink: vid.permalink_url ? `https://www.facebook.com${vid.permalink_url}` : undefined
              },
              create: {
                socialAccountId: fbAccount.id,
                externalMediaId: vid.id,
                monthKey: mKey,
                publishedAt: pubDate,
                contentType: fbReelsTotalPlays !== null || blueReelsPlays !== null ? 'reel' : 'video',
                titleOrTopic: safeTitleSlice(vid.title || vid.description || `FB Video ${vid.id}`),
                caption: vid.description ? stripLoneSurrogates(vid.description) : null,
                permalink: vid.permalink_url ? `https://www.facebook.com${vid.permalink_url}` : null,
                distribution: 'organic'
              }
            });

            await prisma.contentMetricSnapshot.upsert({
              where: {
                contentItemId_monthKey_sourceSystem: {
                  contentItemId: item.id,
                  monthKey: mKey,
                  sourceSystem: 'meta_api'
                }
              },
              update: { views, video3sViews: v3s, interactions, likes, comments, shares },
              create: {
                contentItemId: item.id,
                monthKey: mKey,
                views,
                video3sViews: v3s,
                interactions,
                likes,
                comments,
                shares,
                sourceSystem: 'meta_api'
              }
            });
            itemsSynced++;
          }
          nextFbVideos = !stopPaging ? vRes.paging?.next : undefined;
        }
      } catch (err) {
        await emitLog('error', 'facebook', 'fb_videos', `FB Videos list: ${(err as Error).message}`);
      }
      } // fin !isSnapshotsOnly FB insights y videos
    }
  }

  await emitLog(
    warnings.length > 0 || errorCount > 0 ? 'warn' : 'info',
    'system',
    'finish',
    `Extracción finalizada: ${metricsSynced} métricas mensuales, ${dailyMetricsSynced} registros diarios, ${itemsSynced} piezas, ${conflictsCreated} conflictos detectados, ${warnings.length} alertas/errores.`
  );

  return {
    operationalDate: opCtx.operationalDate,
    operationalMonthKey: opCtx.operationalMonthKey,
    period: bounds,
    metricsSynced,
    dailyMetricsSynced,
    itemsSynced,
    conflictsCreated,
    warningsCount: warnings.length,
    errorCount,
    warnings
  };
}
