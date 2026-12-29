import { prisma } from '../db';
import { getMonthDateBounds } from './metricsEngine';
import { sanitizeSecrets } from './cryptoUtils';
import { getRuntimeMetaCredentials } from './syncConfigService';
import { syncFromMetaApi, SyncLogLevel } from './metaClient';
import { ecuadorDateMinuteToUtc, evaluateScheduleState, getOperationalContext, toEcuadorParts } from './timeUtils';

const LOCK_DURATION_MS = 10 * 60 * 1000;
let inProcessRunning = false;
let schedulerTimer: NodeJS.Timeout | null = null;

async function releaseStaleRunningJobs() {
  const now = new Date();
  const stale = await prisma.extractionRun.findMany({
    where: {
      status: 'running',
      OR: [{ lockedUntil: { lt: now } }, { lockedUntil: null }]
    }
  });

  for (const run of stale) {
    // Solo expirar si no hay job en este mismo proceso y ya pasaron >=10 min
    if (!inProcessRunning && now.getTime() - run.startedAt.getTime() > LOCK_DURATION_MS) {
      await prisma.extractionRun.update({
        where: { id: run.id },
        data: {
          status: 'failed',
          finishedAt: now,
          errorCount: run.errorCount + 1,
          summaryMessage: 'Bloqueo expirado tras reinicio o caída inesperada del servidor.'
        }
      });
      await prisma.syncLogEntry.create({
        data: {
          runId: run.id,
          level: 'error',
          platform: 'system',
          step: 'crash_recovery',
          message: 'Extracción interrumpida por caída o redespliegue del servidor. Bloqueo liberado automáticamente.'
        }
      });
    }
  }
}

export async function getActiveRunningJob() {
  await releaseStaleRunningJobs();
  return prisma.extractionRun.findFirst({
    where: { status: 'running' },
    orderBy: { startedAt: 'desc' }
  });
}

export async function launchExtractionRun(params: {
  triggerType: 'scheduled' | 'retry' | 'catchup' | 'external_cron' | 'manual';
  mode?: 'snapshots_only' | 'daily_auto' | 'custom_range';
  monthKey?: string;
  startDate?: string;
  endDate?: string;
  platforms?: Array<'instagram' | 'facebook'>;
  retryAttempt?: number;
  triggeredByUserId?: string;
}) {
  const active = await getActiveRunningJob();
  if (active || inProcessRunning) {
    const err = new Error('Ya existe una extracción en ejecución. Espera a que finalice antes de iniciar otra.') as Error & {
      statusCode?: number;
    };
    err.statusCode = 409;
    throw err;
  }

  const cfg = await getRuntimeMetaCredentials();
  const now = new Date();
  const opCtx = getOperationalContext(now, cfg.cutoffHour);
  const mode =
    params.mode ||
    (params.monthKey || (params.startDate && params.endDate)
      ? 'custom_range'
      : cfg.syncScope === 'full_current_month'
        ? 'daily_auto'
        : 'snapshots_only');

  const bounds =
    mode === 'snapshots_only'
      ? { startDate: opCtx.operationalDate, endDate: opCtx.operationalDate }
      : mode === 'daily_auto'
        ? { startDate: `${opCtx.operationalMonthKey}-01`, endDate: opCtx.operationalDate }
        : params.monthKey
          ? getMonthDateBounds(params.monthKey)
          : {
              startDate: params.startDate || `${opCtx.operationalMonthKey}-01`,
              endDate: params.endDate || opCtx.operationalDate
            };

  const platforms = params.platforms && params.platforms.length > 0 ? params.platforms : (['instagram', 'facebook'] as Array<'instagram' | 'facebook'>);

  const run = await prisma.extractionRun.create({
    data: {
      triggerType: params.triggerType,
      operationalDate: opCtx.operationalDate,
      monthKey: mode === 'daily_auto' || mode === 'snapshots_only' ? opCtx.operationalMonthKey : bounds.endDate.slice(0, 7),
      periodStart: bounds.startDate,
      periodEnd: bounds.endDate,
      platformsJson: JSON.stringify(platforms),
      status: 'running',
      retryAttempt: params.retryAttempt ?? 0,
      lockedUntil: new Date(Date.now() + LOCK_DURATION_MS),
      triggeredByUserId: params.triggeredByUserId ?? null
    }
  });

  inProcessRunning = true;

  const appendLog = async (entry: {
    level: SyncLogLevel;
    platform: 'instagram' | 'facebook' | 'system';
    step: string;
    message: string;
    detail?: unknown;
  }) => {
    try {
      await prisma.syncLogEntry.create({
        data: {
          runId: run.id,
          level: entry.level,
          platform: entry.platform,
          step: entry.step,
          message: sanitizeSecrets(entry.message),
          detailJson: entry.detail ? sanitizeSecrets(JSON.stringify(entry.detail)) : null
        }
      });
    } catch {
      // No romper el hilo principal por error secundario de log
    }
  };

  setImmediate(async () => {
    try {
      const result = await syncFromMetaApi({
        mode,
        monthKey: params.monthKey,
        startDate: params.startDate,
        endDate: params.endDate,
        platforms,
        extractionRunId: run.id,
        onLog: appendLog
      });

      const hasAnyIssue = result.warningsCount > 0 || result.errorCount > 0;
      const finalStatus = hasAnyIssue
        ? result.metricsSynced > 0 || result.dailyMetricsSynced > 0 || result.itemsSynced > 0
          ? 'partial'
          : 'failed'
        : 'success';

      // Calcular próximo reintento cada retryIntervalMinutes si hubo el más mínimo error y sigue dentro de la ventana 00:00-02:00 AM
      let nextRetryAt: Date | null = null;
      if (finalStatus !== 'success' && params.triggerType !== 'manual') {
        const endNow = new Date();
        const ecNow = toEcuadorParts(endNow);
        const windowEndsAt = ecuadorDateMinuteToUtc(ecNow.dateStr, cfg.windowEndMinute);
        const candidateRetry = new Date(endNow.getTime() + cfg.retryIntervalMinutes * 60 * 1000);
        if (ecNow.minutesOfDay >= cfg.windowStartMinute && ecNow.minutesOfDay < cfg.windowEndMinute && candidateRetry.getTime() < windowEndsAt.getTime()) {
          nextRetryAt = candidateRetry;
        }
      }

      const summary =
        finalStatus === 'success'
          ? `Extracción limpia (${result.period.startDate}..${result.period.endDate}): ${result.metricsSynced} métricas mensuales, ${result.dailyMetricsSynced} registros diarios, ${result.itemsSynced} piezas.`
          : `Finalizado con ${result.warningsCount} alerta(s)/error(es) (${result.metricsSynced} métricas, ${result.dailyMetricsSynced} diarios).${nextRetryAt ? ` Reintento automático en ${cfg.retryIntervalMinutes} min.` : ''}`;

      await prisma.extractionRun.update({
        where: { id: run.id },
        data: {
          status: finalStatus,
          metricsSynced: result.metricsSynced,
          dailyMetricsSynced: result.dailyMetricsSynced,
          itemsSynced: result.itemsSynced,
          conflictsCreated: result.conflictsCreated,
          warningsCount: result.warningsCount,
          errorCount: result.errorCount,
          summaryMessage: summary,
          nextRetryAt,
          finishedAt: new Date(),
          lockedUntil: null
        }
      });
    } catch (err) {
      const msg = sanitizeSecrets((err as Error).message || 'Error fatal en extracción Meta API.');
      await appendLog({
        level: 'error',
        platform: 'system',
        step: 'fatal',
        message: msg
      });

      let nextRetryAt: Date | null = null;
      if (params.triggerType !== 'manual') {
        const endNow = new Date();
        const ecNow = toEcuadorParts(endNow);
        const windowEndsAt = ecuadorDateMinuteToUtc(ecNow.dateStr, cfg.windowEndMinute);
        const candidateRetry = new Date(endNow.getTime() + cfg.retryIntervalMinutes * 60 * 1000);
        if (ecNow.minutesOfDay >= cfg.windowStartMinute && ecNow.minutesOfDay < cfg.windowEndMinute && candidateRetry.getTime() < windowEndsAt.getTime()) {
          nextRetryAt = candidateRetry;
        }
      }

      await prisma.extractionRun.update({
        where: { id: run.id },
        data: {
          status: 'failed',
          errorCount: 1,
          warningsCount: 1,
          summaryMessage: `${msg}${nextRetryAt ? ` | Reintento en ${cfg.retryIntervalMinutes} min.` : ''}`,
          nextRetryAt,
          finishedAt: new Date(),
          lockedUntil: null
        }
      });
    } finally {
      inProcessRunning = false;
    }
  });

  return run;
}

export async function getSchedulerStatusSummary() {
  await releaseStaleRunningJobs();
  const cfg = await getRuntimeMetaCredentials();
  const now = new Date();
  const opCtx = getOperationalContext(now, cfg.cutoffHour);

  const [latestRunForOpDate, activeRun, pendingConflictsCount] = await Promise.all([
    prisma.extractionRun.findFirst({
      where: {
        operationalDate: opCtx.operationalDate,
        OR: [
          { triggerType: { in: ['scheduled', 'retry', 'catchup', 'external_cron'] } },
          { triggerType: 'manual', status: 'success', periodEnd: { gte: opCtx.operationalDate } }
        ]
      },
      orderBy: { startedAt: 'desc' }
    }),
    prisma.extractionRun.findFirst({
      where: { status: 'running' },
      orderBy: { startedAt: 'desc' }
    }),
    prisma.metricConflict.count({ where: { status: 'pending' } })
  ]);

  const evaluation = evaluateScheduleState({
    now,
    isEnabled: cfg.isEnabled && cfg.accessToken.length > 0,
    windowStartMinute: cfg.windowStartMinute,
    windowEndMinute: cfg.windowEndMinute,
    cutoffHour: cfg.cutoffHour,
    retryIntervalMinutes: cfg.retryIntervalMinutes,
    latestRunForOpDate
  });

  return {
    serverNowUtc: now.toISOString(),
    ecuadorNowIso: opCtx.ecuador.isoEcuador,
    isBeforeCutoff: opCtx.isBeforeCutoff,
    operationalDate: opCtx.operationalDate,
    operationalMonthKey: opCtx.operationalMonthKey,
    hasToken: cfg.accessToken.length > 0,
    configSyncScope: cfg.syncScope,
    evaluation: {
      ...evaluation,
      windowEndsAt: evaluation.windowEndsAt.toISOString(),
      nextRunAt: evaluation.nextRunAt ? evaluation.nextRunAt.toISOString() : null
    },
    activeRun,
    latestRunForOpDate,
    pendingConflictsCount
  };
}

export async function evaluateAndMaybeRunScheduled(source: 'internal_tick' | 'startup_catchup' | 'external_cron') {
  const summary = await getSchedulerStatusSummary();
  if (!summary.hasToken) {
    return { executed: false, reason: 'Sin token configurado.', summary };
  }
  if (summary.evaluation.state !== 'due_now') {
    return { executed: false, reason: summary.evaluation.reason, summary };
  }

  const prevRun = summary.latestRunForOpDate;
  const triggerType =
    source === 'startup_catchup'
      ? 'catchup'
      : source === 'external_cron'
        ? prevRun
          ? 'retry'
          : 'external_cron'
        : prevRun
          ? 'retry'
          : 'scheduled';

  const scheduledMode =
    summary.configSyncScope === 'full_current_month' ? 'daily_auto' : 'snapshots_only';

  const run = await launchExtractionRun({
    triggerType,
    mode: scheduledMode,
    platforms: ['instagram', 'facebook'],
    retryAttempt: prevRun ? prevRun.retryAttempt + 1 : 0
  });

  return { executed: true, reason: `Extracción iniciada (${triggerType}).`, run };
}

export function startBackgroundScheduler() {
  if (schedulerTimer) return;

  // Chequeo inicial tras arrancar (recuperación si estuvo caída la app dentro de 00:00..02:00 AM)
  setTimeout(() => {
    evaluateAndMaybeRunScheduled('startup_catchup').catch((err) => {
      console.error('[Scheduler] Error en catch-up inicial:', (err as Error).message);
    });
  }, 4000);

  // Heartbeat cada 60s
  schedulerTimer = setInterval(() => {
    evaluateAndMaybeRunScheduled('internal_tick').catch((err) => {
      console.error('[Scheduler] Error en tick automático:', (err as Error).message);
    });
  }, 60 * 1000);
}
