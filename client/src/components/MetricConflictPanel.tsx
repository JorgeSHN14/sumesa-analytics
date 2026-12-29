import React, { useState } from 'react';
import { AlertTriangle, Check } from 'lucide-react';
import { api } from '../api/client';
import { formatDecimalEs, formatMonthTitleEs } from '../utils/formatters';

interface MetricConflict {
  id: string;
  targetType: string;
  platform: string;
  monthKey: string;
  sourceScope: string;
  metricKey: string;
  metricLabel: string;
  existingValue: number | null;
  existingSource: string;
  existingExplanation: string;
  incomingValue: number | null;
  incomingSource: string;
  incomingExplanation: string;
  incomingDefinition: string | null;
  status: string;
  resolvedAt: string | null;
}

interface MetricConflictPanelProps {
  conflicts: MetricConflict[];
  onResolved: () => Promise<void> | void;
}

const SOURCE_TITLES: Record<string, string> = {
  manual: 'Dato Manual / App Móvil',
  csv_business_suite: 'CSV Meta Business Suite',
  report_pdf_reference: 'PDF Referencia',
  meta_api: 'Meta Graph API'
};

export const MetricConflictPanel: React.FC<MetricConflictPanelProps> = ({ conflicts, onResolved }) => {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showResolved, setShowResolved] = useState(false);

  const pending = conflicts.filter((c) => c.status === 'pending');
  const resolved = conflicts.filter((c) => c.status !== 'pending');

  if (conflicts.length === 0) return null;

  const handleResolve = async (id: string, decision: 'kept_existing' | 'accepted_incoming') => {
    setBusyId(id);
    try {
      await api.resolveConflict(id, decision);
      await onResolved();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="sumesa-card border-2 border-[#F4D87A] bg-[#FFFDF4] p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-5 w-5 text-amber-600" />
          <div>
            <h3 className="text-base font-bold text-[#092D63]">
              Diferencias detectadas para tu elección ({pending.length} pendiente{pending.length === 1 ? '' : 's'})
            </h3>
            <p className="text-xs text-[#53677E]">
              La extracción automática nunca sobreescribe datos manuales ni CSV auditados sin preguntarte. Elige qué valor deseas conservar en cada caso.
            </p>
          </div>
        </div>

        {resolved.length > 0 && (
          <button
            type="button"
            onClick={() => setShowResolved((v) => !v)}
            className="rounded border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-[#123D80]"
          >
            {showResolved ? 'Ocultar resueltos' : `Ver resueltos (${resolved.length})`}
          </button>
        )}
      </div>

      {pending.length === 0 ? (
        <div className="flex items-center gap-2 rounded bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-800">
          <Check className="h-4 w-4" /> Todos los conflictos detectados están resueltos.
        </div>
      ) : (
        <div className="space-y-4">
          {pending.map((c) => (
            <div key={c.id} className="rounded border border-[#DEDEDE] bg-white p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-bold text-[#092D63]">
                  [{c.platform.toUpperCase()} · {formatMonthTitleEs(c.monthKey)}] {c.metricLabel}
                </div>
                <span className="rounded bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                  Pendiente de decisión
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="rounded border border-[#123D80]/25 bg-[#EFF4FA] p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wide text-[#123D80]">
                      Opción A · {SOURCE_TITLES[c.existingSource] || c.existingSource}
                    </span>
                    <span className="text-lg font-bold text-[#092D63] tabular-nums">
                      {c.existingValue !== null ? formatDecimalEs(c.existingValue, c.targetType === 'audience_demographic' ? 1 : 0) : 'S/D'}
                      {c.targetType === 'audience_demographic' ? '%' : ''}
                    </span>
                  </div>
                  <p className="text-xs text-[#53677E]">{c.existingExplanation}</p>
                  <button
                    type="button"
                    disabled={busyId === c.id}
                    onClick={() => handleResolve(c.id, 'kept_existing')}
                    className="rounded bg-[#123D80] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#092D63] disabled:opacity-50"
                  >
                    Conservar este dato actual
                  </button>
                </div>

                <div className="rounded border border-[#F4D87A] bg-[#FFF8DC] p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wide text-[#092D63]">
                      Opción B · Meta Graph API (Nuevo)
                    </span>
                    <span className="text-lg font-bold text-[#092D63] tabular-nums">
                      {c.incomingValue !== null ? formatDecimalEs(c.incomingValue, c.targetType === 'audience_demographic' ? 1 : 0) : 'S/D'}
                      {c.targetType === 'audience_demographic' ? '%' : ''}
                    </span>
                  </div>
                  <p className="text-xs text-slate-700">{c.incomingExplanation}</p>
                  <button
                    type="button"
                    disabled={busyId === c.id}
                    onClick={() => handleResolve(c.id, 'accepted_incoming')}
                    className="rounded bg-[#FFD02C] px-3 py-1.5 text-xs font-bold text-[#092D63] hover:brightness-95 disabled:opacity-50"
                  >
                    Reemplazar con dato de Meta API
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {showResolved && resolved.length > 0 && (
        <div className="border-t border-amber-200 pt-3 space-y-2">
          <div className="text-xs font-bold uppercase tracking-wider text-[#53677E]">Decisiones anteriores</div>
          {resolved.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded bg-white/80 px-3 py-2 text-xs border border-slate-200">
              <div>
                <span className="font-bold text-[#092D63]">
                  [{c.monthKey} · {c.platform.toUpperCase()}] {c.metricLabel}
                </span>
                <span className="ml-2 text-[#53677E]">
                  Actual={c.existingValue} ({c.existingSource}) vs Meta={c.incomingValue}
                </span>
              </div>
              <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                {c.status === 'accepted_incoming' ? 'Elegido: Meta API' : 'Conservado: Dato actual'}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
