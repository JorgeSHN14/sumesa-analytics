import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Lock, Unlock } from 'lucide-react';
import { api } from '../api/client';
import { formatMonthTitleEs } from '../utils/formatters';

interface MonthClosureCardProps {
  monthKey: string;
  closureDetail: any;
  onUpdated: () => Promise<void> | void;
}

export const MonthClosureCard: React.FC<MonthClosureCardProps> = ({
  monthKey,
  closureDetail,
  onUpdated
}) => {
  const [notes, setNotes] = useState(closureDetail?.notes || '');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    setNotes(closureDetail?.notes || '');
    setFeedback(null);
  }, [monthKey, closureDetail?.notes]);

  if (!closureDetail) return null;

  const isLocked = Boolean(closureDetail.isLocked);
  const c = closureDetail.checklist || {};
  const currTitle = formatMonthTitleEs(monthKey);

  const handleToggleLock = async () => {
    const nextLocked = !isLocked;
    if (nextLocked && c.pendingConflictsCount > 0) {
      const proceed = window.confirm(
        `Hay ${c.pendingConflictsCount} conflicto(s) pendiente(s) de resolver en Meta API & Backfill para ${currTitle}. ¿Deseas cerrar y bloquear el mes igualmente?`
      );
      if (!proceed) return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      await api.setMonthLock(monthKey, nextLocked, notes);
      setFeedback(
        nextLocked
          ? `Mes ${currTitle} cerrado y bloqueado contra cambios automáticos, CSV/Cronopost y ediciones manuales.`
          : `Mes ${currTitle} reabierto para permitir modificaciones y nuevas sincronizaciones.`
      );
      await onUpdated();
    } catch (err) {
      setFeedback(`Error: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={`sumesa-card border p-5 ${
        isLocked ? 'border-[#F4D87A] bg-[#FFF8E1]' : 'border-[#DEDEDE] bg-[#EFF4FA]'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            {isLocked ? (
              <Lock className="h-4 w-4 text-[#092D63]" />
            ) : (
              <Unlock className="h-4 w-4 text-[#123D80]" />
            )}
            <span className="text-xs font-bold uppercase tracking-wider text-[#123D80]">
              EXPEDIENTE Y CIERRE MENSUAL · {currTitle.toUpperCase()}
            </span>
            <span
              className={`rounded px-2 py-0.5 text-[11px] font-bold ${
                isLocked
                  ? 'bg-[#092D63] text-[#FFD02C]'
                  : 'border border-emerald-300 bg-emerald-50 text-emerald-800'
              }`}
            >
              {isLocked ? 'Cerrado (Solo lectura)' : 'Abierto (Editable)'}
            </span>
          </div>

          <p className="text-xs text-[#53677E]">
            {isLocked
              ? `Bloqueado el ${closureDetail.lockedAt ? closureDetail.lockedAt.slice(0, 16).replace('T', ' ') : '—'}: ni el programador automático, ni importaciones CSV/Cronopost, ni formularios manuales pueden alterar ${currTitle}.`
              : 'Cuando termines de validar métricas, Cronopost y metas del mes, cierra el expediente para proteger sus cifras históricas.'}
          </p>
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={handleToggleLock}
          className={`inline-flex items-center gap-1.5 rounded px-4 py-2 text-xs font-bold transition-colors disabled:opacity-50 ${
            isLocked
              ? 'border border-[#092D63] bg-white text-[#092D63] hover:bg-slate-50'
              : 'bg-[#092D63] text-[#FFD02C] hover:bg-[#123D80]'
          }`}
        >
          {isLocked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
          {busy ? 'Actualizando...' : isLocked ? 'Reabrir mes para edición' : 'Cerrar y bloquear mes'}
        </button>
      </div>

      {/* Checklist rápido de integridad del mes */}
      <div className="mt-4 grid grid-cols-2 gap-2 text-xs sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded border border-slate-200 bg-white px-3 py-2">
          <div className="text-[10px] font-semibold uppercase text-[#53677E]">KPIs IG / FB</div>
          <div className="font-bold text-[#092D63] tabular-nums">
            {c.igMetricsCount ?? 0} / {c.fbMetricsCount ?? 0}
          </div>
        </div>
        <div className="rounded border border-slate-200 bg-white px-3 py-2">
          <div className="text-[10px] font-semibold uppercase text-[#53677E]">Serie diaria</div>
          <div className="font-bold text-[#092D63] tabular-nums">{c.dailyMetricsCount ?? 0} reg.</div>
        </div>
        <div className="rounded border border-slate-200 bg-white px-3 py-2">
          <div className="text-[10px] font-semibold uppercase text-[#53677E]">Audiencia IG</div>
          <div className="font-bold text-[#092D63]">{c.hasAudience ? 'Cargada' : 'S/D'}</div>
        </div>
        <div className="rounded border border-slate-200 bg-white px-3 py-2">
          <div className="text-[10px] font-semibold uppercase text-[#53677E]">Metas mes</div>
          <div className="font-bold text-[#092D63] tabular-nums">{c.goalsCount ?? 0}</div>
        </div>
        <div className="rounded border border-slate-200 bg-white px-3 py-2">
          <div className="text-[10px] font-semibold uppercase text-[#53677E]">Cronopost</div>
          <div className="font-bold text-[#092D63] tabular-nums">
            {c.cronopostCount ?? 0}
            {c.unlinkedCronopostCount > 0 ? ` (${c.unlinkedCronopostCount} sin link)` : ''}
          </div>
        </div>
        <div
          className={`rounded border px-3 py-2 ${
            c.pendingConflictsCount > 0
              ? 'border-amber-300 bg-amber-50 text-amber-900'
              : 'border-emerald-200 bg-emerald-50 text-emerald-900'
          }`}
        >
          <div className="text-[10px] font-semibold uppercase">Conflictos API</div>
          <div className="flex items-center gap-1 font-bold tabular-nums">
            {c.pendingConflictsCount > 0 ? (
              <AlertTriangle className="h-3.5 w-3.5" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5" />
            )}
            {c.pendingConflictsCount > 0 ? `${c.pendingConflictsCount} pendiente(s)` : '0 pendientes'}
          </div>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          disabled={isLocked}
          placeholder="Nota de cierre o referencia (ej. Validado con reporte noviembre v1)"
          className="flex-1 min-w-[240px] rounded border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 disabled:bg-slate-100"
        />
        {isLocked && (
          <span className="text-[11px] font-semibold text-[#53677E]">
            Reabre el mes para editar la nota o ajustar datos.
          </span>
        )}
      </div>

      {feedback && (
        <div className="mt-3 rounded border border-[#123D80]/20 bg-white px-3 py-2 text-xs font-semibold text-[#092D63]">
          {feedback}
        </div>
      )}
    </div>
  );
};
