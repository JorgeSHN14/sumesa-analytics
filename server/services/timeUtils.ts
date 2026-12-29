const ECUADOR_OFFSET_MS = -5 * 60 * 60 * 1000;

export interface EcuadorDateTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  minutesOfDay: number;
  dateStr: string;
  monthKey: string;
  isoEcuador: string;
}

export function toEcuadorParts(now: Date = new Date()): EcuadorDateTimeParts {
  const shifted = new Date(now.getTime() + ECUADOR_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const hour = shifted.getUTCHours();
  const minute = shifted.getUTCMinutes();
  const second = shifted.getUTCSeconds();

  const pad = (n: number) => String(n).padStart(2, '0');
  const dateStr = `${year}-${pad(month)}-${pad(day)}`;
  const monthKey = `${year}-${pad(month)}`;
  const isoEcuador = `${dateStr} ${pad(hour)}:${pad(minute)}:${pad(second)}`;

  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    minutesOfDay: hour * 60 + minute,
    dateStr,
    monthKey,
    isoEcuador
  };
}

/**
 * Regla operativa Sumesa (America/Guayaquil):
 * Cualquier extracción ejecutada hasta las 01:59:59 AM (cutoffHour = 2) se atribuye al día calendario previo.
 * Ejemplo: 7 dic 00:00..01:59 AM -> operationalDate = "2026-12-06".
 *          1 dic 00:00..01:59 AM -> operationalDate = "2026-11-30" (monthKey = "2026-11").
 */
export function getOperationalContext(now: Date = new Date(), cutoffHour = 2) {
  const ecuador = toEcuadorParts(now);
  const opInstant = new Date(now.getTime() - cutoffHour * 60 * 60 * 1000);
  const opParts = toEcuadorParts(opInstant);

  return {
    ecuador,
    operationalDate: opParts.dateStr,
    operationalMonthKey: opParts.monthKey,
    isBeforeCutoff: ecuador.hour < cutoffHour
  };
}

export function addDaysIso(dateStr: string, deltaDays: number): string {
  const base = new Date(`${dateStr}T12:00:00Z`);
  base.setUTCDate(base.getUTCDate() + deltaDays);
  return base.toISOString().slice(0, 10);
}

export function ecuadorDateMinuteToUtc(dateStr: string, minuteOfDay: number): Date {
  const hours = Math.floor(minuteOfDay / 60);
  const mins = minuteOfDay % 60;
  const baseMidnightUtcMs = new Date(`${dateStr}T00:00:00-05:00`).getTime();
  return new Date(baseMidnightUtcMs + (hours * 60 + mins) * 60 * 1000);
}

export interface NextScheduleEvaluation {
  state: 'disabled' | 'running' | 'due_now' | 'waiting_retry' | 'scheduled_next_window' | 'completed_today';
  inWindow: boolean;
  windowEndsAt: Date;
  nextRunAt: Date | null;
  reason: string;
}

export function evaluateScheduleState(params: {
  now?: Date;
  isEnabled: boolean;
  windowStartMinute: number;
  windowEndMinute: number;
  cutoffHour: number;
  retryIntervalMinutes: number;
  latestRunForOpDate?: {
    status: string;
    retryAttempt: number;
    finishedAt?: Date | null;
    startedAt: Date;
    nextRetryAt?: Date | null;
  } | null;
}): NextScheduleEvaluation {
  const now = params.now ?? new Date();
  const ec = toEcuadorParts(now);
  const inWindow = ec.minutesOfDay >= params.windowStartMinute && ec.minutesOfDay < params.windowEndMinute;
  const windowEndsAt = ecuadorDateMinuteToUtc(ec.dateStr, params.windowEndMinute);

  if (!params.isEnabled) {
    return {
      state: 'disabled',
      inWindow,
      windowEndsAt,
      nextRunAt: null,
      reason: 'Extracción automática pausada en configuración.'
    };
  }

  const nextMidnightWindow =
    ec.minutesOfDay < params.windowStartMinute
      ? ecuadorDateMinuteToUtc(ec.dateStr, params.windowStartMinute)
      : ecuadorDateMinuteToUtc(addDaysIso(ec.dateStr, 1), params.windowStartMinute);

  const run = params.latestRunForOpDate ?? null;

  if (run?.status === 'running') {
    return {
      state: 'running',
      inWindow,
      windowEndsAt,
      nextRunAt: null,
      reason: 'Extracción en ejecución.'
    };
  }

  if (run?.status === 'success') {
    return {
      state: 'completed_today',
      inWindow,
      windowEndsAt,
      nextRunAt: nextMidnightWindow,
      reason: 'Extracción de la jornada operativa completada sin errores.'
    };
  }

  if (inWindow) {
    if (!run) {
      return {
        state: 'due_now',
        inWindow: true,
        windowEndsAt,
        nextRunAt: now,
        reason: 'Dentro de ventana 00:00–02:00 AM y aún sin corrida exitosa para la fecha operativa.'
      };
    }

    // Si hubo error/parcial dentro de ventana, reintentar cada retryIntervalMinutes (ej. 10 min)
    const refTime = run.finishedAt ?? run.startedAt;
    const candidateRetry =
      run.nextRetryAt ?? new Date(refTime.getTime() + params.retryIntervalMinutes * 60 * 1000);

    if (candidateRetry.getTime() < windowEndsAt.getTime()) {
      if (now.getTime() >= candidateRetry.getTime()) {
        return {
          state: 'due_now',
          inWindow: true,
          windowEndsAt,
          nextRunAt: now,
          reason: `Reintento #${run.retryAttempt + 1} listo tras espera de ${params.retryIntervalMinutes} min.`
        };
      }
      return {
        state: 'waiting_retry',
        inWindow: true,
        windowEndsAt,
        nextRunAt: candidateRetry,
        reason: `Esperando ${params.retryIntervalMinutes} min para reintento automático #${run.retryAttempt + 1} dentro de ventana.`
      };
    }
  }

  return {
    state: 'scheduled_next_window',
    inWindow,
    windowEndsAt,
    nextRunAt: nextMidnightWindow,
    reason: 'Esperando apertura de la próxima ventana nocturna (00:00 AM ECT).'
  };
}
