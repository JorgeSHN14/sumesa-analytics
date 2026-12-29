import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  RefreshCw,
  ScrollText,
  Settings2,
  TimerReset
} from 'lucide-react';
import { api } from '../api/client';

interface SyncSchedulerPanelProps {
  metaStatus: any;
  schedulerStatus: any;
  onRefreshAll: () => void;
}

function formatCountdown(targetIso: string | null | undefined, serverOffsetMs: number): string {
  if (!targetIso) return '—';
  const nowAdjusted = Date.now() + serverOffsetMs;
  const diffSec = Math.max(0, Math.floor((new Date(targetIso).getTime() - nowAdjusted) / 1000));
  const h = Math.floor(diffSec / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  const s = diffSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

function formatEcuadorClock(serverOffsetMs: number): string {
  const nowAdjusted = Date.now() + serverOffsetMs;
  const ec = new Date(nowAdjusted - 5 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(ec.getUTCDate())}/${pad(ec.getUTCMonth() + 1)}/${ec.getUTCFullYear()} ${pad(ec.getUTCHours())}:${pad(ec.getUTCMinutes())}:${pad(ec.getUTCSeconds())} ECT`;
}

function minutesToTimeInput(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function timeInputToMinutes(val: string): number {
  const [h, m] = val.split(':').map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

const TRIGGER_LABELS: Record<string, string> = {
  scheduled: 'Automática 00:00',
  retry: 'Reintento error',
  catchup: 'Recuperación caída',
  external_cron: 'Cron externo',
  manual: 'Manual'
};

export const SyncSchedulerPanel: React.FC<SyncSchedulerPanelProps> = ({
  metaStatus,
  schedulerStatus,
  onRefreshAll
}) => {
  const [tick, setTick] = useState(0);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);

  // Settings form
  const [cfgForm, setCfgForm] = useState({
    isEnabled: metaStatus?.isEnabled ?? true,
    syncScope: (metaStatus?.syncScope || 'snapshots_only') as 'snapshots_only' | 'full_current_month',
    windowStart: minutesToTimeInput(metaStatus?.windowStartMinute ?? 0),
    windowEnd: minutesToTimeInput(metaStatus?.windowEndMinute ?? 120),
    cutoffHour: String(metaStatus?.cutoffHour ?? 2),
    retryIntervalMinutes: String(metaStatus?.retryIntervalMinutes ?? 10),
    rollingLookbackDays: String(metaStatus?.rollingLookbackDays ?? 3),
    cronSecret: ''
  });
  const [savingCfg, setSavingCfg] = useState(false);
  const [cfgMsg, setCfgMsg] = useState<string | null>(null);

  // History + Detailed Logs
  const [runs, setRuns] = useState<any[]>([]);
  const [runFilter, setRunFilter] = useState<string>('all');
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [logMode, setLogMode] = useState<'run' | 'global'>('run');
  const [logLevelFilter, setLogLevelFilter] = useState<'all' | 'warn_error' | 'error'>('all');
  const [logs, setLogs] = useState<any[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  useEffect(() => {
    if (schedulerStatus?.serverNowUtc) {
      setServerOffsetMs(new Date(schedulerStatus.serverNowUtc).getTime() - Date.now());
    }
  }, [schedulerStatus?.serverNowUtc]);

  useEffect(() => {
    setCfgForm({
      isEnabled: metaStatus?.isEnabled ?? true,
      syncScope: (metaStatus?.syncScope || 'snapshots_only') as 'snapshots_only' | 'full_current_month',
      windowStart: minutesToTimeInput(metaStatus?.windowStartMinute ?? 0),
      windowEnd: minutesToTimeInput(metaStatus?.windowEndMinute ?? 120),
      cutoffHour: String(metaStatus?.cutoffHour ?? 2),
      retryIntervalMinutes: String(metaStatus?.retryIntervalMinutes ?? 10),
      rollingLookbackDays: String(metaStatus?.rollingLookbackDays ?? 3),
      cronSecret: ''
    });
  }, [
    metaStatus?.isEnabled,
    metaStatus?.syncScope,
    metaStatus?.windowStartMinute,
    metaStatus?.windowEndMinute,
    metaStatus?.cutoffHour,
    metaStatus?.retryIntervalMinutes,
    metaStatus?.rollingLookbackDays
  ]);

  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, []);

  const loadRunsAndLogs = async (focusRunId?: string | null) => {
    try {
      const res = await api.getSyncRuns(runFilter, 30);
      const list = res.runs || [];
      setRuns(list);
      const targetRunId = focusRunId ?? selectedRunId ?? list[0]?.id ?? null;
      if (targetRunId && !selectedRunId) {
        setSelectedRunId(targetRunId);
      }
      if (logMode === 'run' && targetRunId) {
        setLoadingLogs(true);
        const lRes = await api.getRunLogs(targetRunId);
        setLogs(lRes.logs || []);
      } else if (logMode === 'global') {
        setLoadingLogs(true);
        const lRes = await api.getRecentLogs(logLevelFilter === 'error' ? 'error' : 'all', 150);
        setLogs(lRes.logs || []);
      }
    } finally {
      setLoadingLogs(false);
    }
  };

  useEffect(() => {
    loadRunsAndLogs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runFilter, logMode, logLevelFilter, schedulerStatus?.activeRun?.id, schedulerStatus?.latestRunForOpDate?.id]);

  const handleSelectRun = async (runId: string) => {
    setSelectedRunId(runId);
    setLogMode('run');
    setLoadingLogs(true);
    try {
      const res = await api.getRunLogs(runId);
      setLogs(res.logs || []);
    } finally {
      setLoadingLogs(false);
    }
  };

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCfg(true);
    setCfgMsg(null);
    try {
      await api.saveMetaConfig({
        isEnabled: cfgForm.isEnabled,
        syncScope: cfgForm.syncScope,
        windowStartMinute: timeInputToMinutes(cfgForm.windowStart),
        windowEndMinute: timeInputToMinutes(cfgForm.windowEnd),
        cutoffHour: Number(cfgForm.cutoffHour || 2),
        retryIntervalMinutes: Number(cfgForm.retryIntervalMinutes || 10),
        rollingLookbackDays: Number(cfgForm.rollingLookbackDays || 3),
        ...(cfgForm.cronSecret.trim() ? { cronSecret: cfgForm.cronSecret.trim() } : {})
      });
      setCfgForm((p) => ({ ...p, cronSecret: '' }));
      setCfgMsg('Configuración automática guardada en base de datos (persistente en Railway/Render).');
      onRefreshAll();
    } catch (err) {
      setCfgMsg(`Error: ${(err as Error).message}`);
    } finally {
      setSavingCfg(false);
    }
  };

  // tick forces re-eval each second
  void tick;
  const evalObj = schedulerStatus?.evaluation;
  const countdownText =
    evalObj?.state === 'running'
      ? 'EN EJECUCIÓN'
      : evalObj?.state === 'disabled'
        ? 'PAUSADA'
        : formatCountdown(evalObj?.nextRunAt, serverOffsetMs);

  const visibleLogs = logs.filter((l) => {
    if (logLevelFilter === 'error') return l.level === 'error';
    if (logLevelFilter === 'warn_error') return l.level === 'error' || l.level === 'warn';
    return true;
  });

  const statusBadge = (status: string) => {
    if (status === 'success') return 'bg-emerald-100 text-emerald-800 border-emerald-200';
    if (status === 'partial') return 'bg-[#FFF2C6] text-[#092D63] border-[#F4D87A]';
    if (status === 'running') return 'bg-sky-100 text-sky-900 border-sky-200';
    return 'bg-rose-100 text-rose-800 border-rose-200';
  };

  return (
    <section className="border-t border-slate-200 pt-8 space-y-6">
      {/* RELOJ EN VIVO + CONFIGURACIÓN AUTOMÁTICA */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Reloj & Estado Operativo */}
        <div className="sumesa-card border border-[#DEDEDE] bg-[#092D63] text-white p-6 lg:col-span-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#FFD02C]">
              <Clock className="h-4 w-4" />
              Reloj de Extracción Automática
            </div>
            <span
              className={`rounded px-2 py-0.5 text-[11px] font-bold ${
                evalObj?.state === 'running'
                  ? 'bg-sky-400 text-[#092D63]'
                  : evalObj?.state === 'waiting_retry'
                    ? 'bg-amber-400 text-[#092D63]'
                    : evalObj?.state === 'disabled'
                      ? 'bg-slate-600 text-white'
                      : 'bg-[#FFD02C] text-[#092D63]'
              }`}
            >
              {evalObj?.state === 'waiting_retry'
                ? 'Reintento pendiente'
                : evalObj?.state === 'completed_today'
                  ? 'Jornada al día'
                  : evalObj?.state === 'running'
                    ? 'Extrayendo'
                    : evalObj?.state === 'disabled'
                      ? 'Desactivado'
                      : 'Programado'}
            </span>
          </div>

          <div>
            <div className="text-xs text-slate-300">Siguiente ejecución automática en</div>
            <div className="mt-1 text-4xl font-bold tracking-tight text-[#FFD02C] tabular-nums">
              {countdownText}
            </div>
            <div className="mt-1 text-xs text-slate-200">{evalObj?.reason || 'Cargando estado del programador...'}</div>
          </div>

          <div className="grid grid-cols-2 gap-3 border-t border-white/15 pt-3 text-xs">
            <div>
              <div className="text-slate-300">Hora oficial Ecuador</div>
              <div className="font-semibold tabular-nums">{formatEcuadorClock(serverOffsetMs)}</div>
            </div>
            <div>
              <div className="text-slate-300">Fecha operativa actual</div>
              <div className="font-bold text-[#FFD02C]">
                {schedulerStatus?.operationalDate || '—'}
                {schedulerStatus?.isBeforeCutoff ? ' (corte <02:00 -> día previo)' : ''}
              </div>
            </div>
          </div>

          {schedulerStatus?.isBeforeCutoff && (
            <div className="rounded bg-white/10 p-2.5 text-[11px] text-[#FFF2C6]">
              Estás dentro de la franja <strong>00:00 – 01:59 AM</strong>: cualquier extracción automática o manual hecha antes de las 02:00 AM se guarda automáticamente en el día previo (<strong>{schedulerStatus.operationalDate}</strong>).
            </div>
          )}
        </div>

        {/* Configuración persistente en BD */}
        <form onSubmit={handleSaveSchedule} className="sumesa-card border border-[#DEDEDE] bg-white p-6 lg:col-span-7 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-[#092D63]">
              <Settings2 className="h-4 w-4 text-[#123D80]" />
              Configuración del Programador Diario (Railway / Render / Local)
            </div>
            <label className="flex items-center gap-2 text-xs font-bold text-[#092D63] cursor-pointer">
              <input
                type="checkbox"
                checked={cfgForm.isEnabled}
                onChange={(e) => setCfgForm({ ...cfgForm, isEnabled: e.target.checked })}
              />
              Auto-extracción diaria activa
            </label>
          </div>

          <label className="block text-xs font-semibold text-[#123D80]">
            Alcance de la captura nocturna automática (00:00–02:00 AM)
            <select
              value={cfgForm.syncScope}
              onChange={(e) =>
                setCfgForm({ ...cfgForm, syncScope: e.target.value as 'snapshots_only' | 'full_current_month' })
              }
              className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
            >
              <option value="snapshots_only">
                Solo datos sin histórico por fechas (Demografía IG, Ciudades y Seguidores al cierre)
              </option>
              <option value="full_current_month">
                Snapshots + actualización completa de métricas y piezas del mes vigente
              </option>
            </select>
          </label>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <label className="block text-xs font-semibold text-[#123D80]">
              Inicio ventana (ECT)
              <input
                type="time"
                value={cfgForm.windowStart}
                onChange={(e) => setCfgForm({ ...cfgForm, windowStart: e.target.value })}
                className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
              />
            </label>
            <label className="block text-xs font-semibold text-[#123D80]">
              Límite ventana / catch-up
              <input
                type="time"
                value={cfgForm.windowEnd}
                onChange={(e) => setCfgForm({ ...cfgForm, windowEnd: e.target.value })}
                className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
              />
            </label>
            <label className="block text-xs font-semibold text-[#123D80]">
              Hora corte día previo (h)
              <input
                type="number"
                min={0}
                max={6}
                value={cfgForm.cutoffHour}
                onChange={(e) => setCfgForm({ ...cfgForm, cutoffHour: e.target.value })}
                className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
              />
            </label>
            <label className="block text-xs font-semibold text-[#123D80]">
              Reintento si hay error (min)
              <input
                type="number"
                min={1}
                max={60}
                value={cfgForm.retryIntervalMinutes}
                onChange={(e) => setCfgForm({ ...cfgForm, retryIntervalMinutes: e.target.value })}
                className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
              />
            </label>
            <label className="block text-xs font-semibold text-[#123D80]">
              Días móviles IG/FB
              <input
                type="number"
                min={1}
                max={14}
                value={cfgForm.rollingLookbackDays}
                onChange={(e) => setCfgForm({ ...cfgForm, rollingLookbackDays: e.target.value })}
                className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
              />
            </label>
            <label className="block text-xs font-semibold text-[#123D80]">
              Token Cron externo ({metaStatus?.cronSecretHint || 'auto'})
              <input
                type="password"
                value={cfgForm.cronSecret}
                onChange={(e) => setCfgForm({ ...cfgForm, cronSecret: e.target.value })}
                placeholder="Vacío = conservar"
                className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <p className="text-[11px] text-[#53677E]">
              Para Render Free (si se suspende sin tráfico), apunta un cron externo cada 10 min entre 05:00 y 07:00 UTC a{' '}
              <code>POST /api/sync/scheduler/tick</code> con header <code>x-cron-secret</code>.
            </p>
            <button
              type="submit"
              disabled={savingCfg}
              className="rounded bg-[#123D80] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#092D63] disabled:opacity-50"
            >
              {savingCfg ? 'Guardando...' : 'Guardar reglas de programación'}
            </button>
          </div>

          {cfgMsg && (
            <div className="rounded bg-[#EFF4FA] border border-[#123D80]/20 px-3 py-2 text-xs font-semibold text-[#092D63]">
              {cfgMsg}
            </div>
          )}
        </form>
      </div>

      {/* HISTORIAL DE EXTRACCIONES + VISOR DETALLADO DE LOGS */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Historial de corridas */}
        <div className="sumesa-card border border-[#DEDEDE] bg-white p-5 lg:col-span-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-[#092D63]">
              <TimerReset className="h-4 w-4 text-[#123D80]" />
              Historial detallado de extracciones
            </div>
            <div className="flex items-center gap-1.5">
              <select
                value={runFilter}
                onChange={(e) => setRunFilter(e.target.value)}
                className="rounded border border-slate-300 px-2 py-1 text-xs"
              >
                <option value="all">Todos los estados</option>
                <option value="success">Exitosos</option>
                <option value="partial">Parciales / Alertas</option>
                <option value="failed">Fallidos</option>
              </select>
              <button
                type="button"
                onClick={() => loadRunsAndLogs()}
                className="rounded border border-slate-300 p-1 text-[#123D80] hover:bg-slate-50"
                title="Actualizar historial"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="max-h-96 overflow-auto divide-y divide-slate-100">
            {runs.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#53677E]">
                Aún no hay extracciones registradas en el historial nuevo.
              </div>
            ) : (
              runs.map((r) => {
                const selected = logMode === 'run' && selectedRunId === r.id;
                const durSec =
                  r.finishedAt && r.startedAt
                    ? Math.max(1, Math.round((new Date(r.finishedAt).getTime() - new Date(r.startedAt).getTime()) / 1000))
                    : null;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => handleSelectRun(r.id)}
                    className={`w-full text-left px-3 py-2.5 transition-colors space-y-1 ${
                      selected ? 'bg-[#EFF4FA]' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-[#092D63]">
                        <span>{TRIGGER_LABELS[r.triggerType] || r.triggerType}</span>
                        {r.retryAttempt > 0 && (
                          <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px]">
                            Intento #{r.retryAttempt + 1}
                          </span>
                        )}
                        <span className="text-[#53677E] font-normal">· Op: {r.operationalDate}</span>
                      </div>
                      <span className={`rounded border px-2 py-0.5 text-[10px] font-bold ${statusBadge(r.status)}`}>
                        {r.status}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#53677E] flex flex-wrap gap-x-3">
                      <span>Rango: {r.periodStart} → {r.periodEnd}</span>
                      <span>Mensuales: {r.metricsSynced} · Diarias: {r.dailyMetricsSynced} · Piezas: {r.itemsSynced}</span>
                      {durSec !== null && <span>{durSec}s</span>}
                    </div>
                    {r.summaryMessage && (
                      <div className="text-[11px] text-slate-700 truncate">{r.summaryMessage}</div>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Log detallado de errores y mensajes */}
        <div className="sumesa-card border border-[#DEDEDE] bg-white p-5 lg:col-span-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-[#092D63]">
              <ScrollText className="h-4 w-4 text-[#123D80]" />
              Log detallado de errores y mensajes
            </div>
            <div className="flex items-center gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => setLogMode('run')}
                className={`rounded px-2 py-1 font-semibold ${
                  logMode === 'run' ? 'bg-[#123D80] text-white' : 'bg-slate-100 text-slate-700'
                }`}
              >
                Por corrida
              </button>
              <button
                type="button"
                onClick={() => setLogMode('global')}
                className={`rounded px-2 py-1 font-semibold ${
                  logMode === 'global' ? 'bg-[#123D80] text-white' : 'bg-slate-100 text-slate-700'
                }`}
              >
                Recientes
              </button>
              <select
                value={logLevelFilter}
                onChange={(e) => setLogLevelFilter(e.target.value as any)}
                className="rounded border border-slate-300 px-2 py-1 text-xs"
              >
                <option value="all">Todos</option>
                <option value="warn_error">Alertas y errores</option>
                <option value="error">Solo errores</option>
              </select>
            </div>
          </div>

          <div className="max-h-96 overflow-auto rounded border border-slate-200 bg-slate-950 p-3 font-mono text-[11px] text-slate-100 space-y-1.5">
            {loadingLogs ? (
              <div className="text-slate-400">Cargando bitácora...</div>
            ) : visibleLogs.length === 0 ? (
              <div className="text-slate-400 flex items-center gap-2">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                Sin eventos para este filtro. Selecciona una corrida a la izquierda o inicia una extracción.
              </div>
            ) : (
              visibleLogs.map((l) => {
                const lvlCls =
                  l.level === 'error'
                    ? 'text-rose-400'
                    : l.level === 'warn'
                      ? 'text-amber-300'
                      : 'text-sky-300';
                const ecTime = new Date(new Date(l.createdAt).getTime() - 5 * 60 * 60 * 1000)
                  .toISOString()
                  .replace('T', ' ')
                  .slice(0, 19);
                return (
                  <div key={l.id} className="leading-relaxed border-b border-slate-800/80 pb-1">
                    <span className="text-slate-400">[{ecTime}]</span>{' '}
                    <span className={`font-bold uppercase ${lvlCls}`}>[{l.level}]</span>{' '}
                    <span className="text-amber-200">[{l.platform}:{l.step}]</span>{' '}
                    <span className="text-slate-100 break-words">{l.message}</span>
                  </div>
                );
              })
            )}
          </div>

          {runs.some((r) => r.status === 'failed' || r.status === 'partial') && (
            <div className="flex items-center gap-2 text-[11px] text-[#53677E]">
              <AlertCircle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
              Ante cualquier error mínimo dentro de la ventana nocturna (00:00–02:00 AM), el programador reintentará automáticamente cada {metaStatus?.retryIntervalMinutes ?? 10} minutos hasta completar sin alertas.
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
