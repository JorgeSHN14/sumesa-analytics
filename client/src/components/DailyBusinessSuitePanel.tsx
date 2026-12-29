import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { api } from '../api/client';
import { downloadExportFile } from '../utils/download';
import { formatDecimalEs, formatIntEs, formatMonthTitleEs, formatPctEs } from '../utils/formatters';

export interface DailySeriesPoint {
  date: string;
  day: number;
  value: number | null;
  unfollows?: number | null;
  netGrowth?: number | null;
}

export interface BusinessSuiteCardData {
  key: string;
  metricKey: string;
  sourceScope: string;
  title: string;
  subtitle: string;
  isNonAdditive: boolean;
  summaryValue: number | null;
  summaryDeltaPct: number | null;
  dailySum: number | null;
  dailyAvg: number | null;
  daysWithData: number;
  totalDaysInMonth: number;
  peakDay: { date: string; day: number; value: number } | null;
  unfollowsSum?: number | null;
  netGrowthSum?: number | null;
  series: DailySeriesPoint[];
}

interface DailyBusinessSuitePanelProps {
  platform: 'instagram' | 'facebook';
  monthKey: string;
  cards?: BusinessSuiteCardData[];
}

export const DailyBusinessSuitePanel: React.FC<DailyBusinessSuitePanelProps> = ({
  platform,
  monthKey,
  cards
}) => {
  const [selectedKey, setSelectedKey] = useState<string>('views');
  const [hoveredDay, setHoveredDay] = useState<DailySeriesPoint | null>(null);
  const [showTable, setShowTable] = useState(false);

  useEffect(() => {
    setHoveredDay(null);
  }, [monthKey, selectedKey]);

  if (!cards || cards.length === 0) return null;

  const activeCard = cards.find((c) => c.key === selectedKey) ?? cards[0];
  const currTitle = formatMonthTitleEs(monthKey);
  const maxVal = Math.max(1, ...activeCard.series.map((p) => (p.value !== null && p.value > 0 ? p.value : 0)));
  const isFollowsCard = activeCard.key === 'follows';
  const focusPoint = hoveredDay ?? (activeCard.peakDay ? activeCard.series.find((p) => p.date === activeCard.peakDay?.date) ?? null : null);

  return (
    <div className="mt-8 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#123D80]">
            TARJETAS DIARIAS · META BUSINESS SUITE ({platform === 'instagram' ? 'INSTAGRAM' : 'FACEBOOK'})
          </div>
          <h4 className="mt-0.5 text-base font-bold text-[#092D63]">
            Desglose día a día dentro de {currTitle}
          </h4>
          <p className="text-xs text-[#53677E]">
            Selecciona cualquiera de las 6 tarjetas de Meta Business Suite para inspeccionar su comportamiento diario.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const ds = platform === 'instagram' ? 'ig_daily' : 'fb_daily';
              void downloadExportFile(api.exportCsvUrl(ds, monthKey), `sumesa_${ds}_${monthKey}.csv`);
            }}
            className="inline-flex items-center gap-1.5 rounded border border-[#123D80]/40 bg-white px-3 py-1.5 text-xs font-semibold text-[#123D80] hover:bg-[#EFF4FA]"
          >
            <Download className="h-3.5 w-3.5" /> CSV Diario
          </button>
          <button
            type="button"
            onClick={() => setShowTable((prev) => !prev)}
            className="rounded border border-[#123D80]/40 bg-[#EFF4FA] px-3 py-1.5 text-xs font-semibold text-[#123D80] hover:bg-[#E5ECF6]"
          >
            {showTable ? 'Ocultar tabla diaria' : 'Ver tabla diaria'}
          </button>
        </div>
      </div>

      {/* Selector de las 6 tarjetas de Meta Business Suite */}
      <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        {cards.map((card) => {
          const isSelected = card.key === activeCard.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => setSelectedKey(card.key)}
              className={`rounded border-l-4 px-3.5 py-3 text-left transition-all ${
                isSelected
                  ? 'border-[#FFD02C] bg-[#FFF8E1] ring-1 ring-[#F4D87A] shadow-sm'
                  : 'border-[#123D80]/40 bg-[#EFF4FA] hover:bg-[#E5ECF6]'
              }`}
            >
              <div className="flex items-start justify-between gap-1">
                <span className="text-xs font-bold leading-tight text-[#123D80]">{card.title}</span>
                {card.isNonAdditive && (
                  <span
                    title="Métrica única: no se obtiene sumando días directamente"
                    className="shrink-0 rounded bg-white/90 px-1 py-0.5 text-[9px] font-semibold text-[#53677E] border border-slate-200"
                  >
                    Única
                  </span>
                )}
              </div>
              <div className="mt-1.5 text-xl font-bold text-[#092D63] tabular-nums">
                {formatIntEs(card.summaryValue)}
              </div>
              <div className="mt-1 text-[11px] text-[#53677E] tabular-nums">
                {card.daysWithData > 0
                  ? `${card.daysWithData}/${card.totalDaysInMonth} días`
                  : 'Sin serie diaria'}
                {card.summaryDeltaPct !== null && (
                  <span className="ml-1 font-semibold text-[#092D63]">
                    · {formatPctEs(card.summaryDeltaPct, 1, true)}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Detalle y serie diaria de la tarjeta seleccionada */}
      <div className="mt-5 rounded border border-slate-200 bg-[#F8FAFC] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-sm font-bold text-[#092D63]">{activeCard.title}</div>
            <div className="text-xs text-[#53677E]">{activeCard.subtitle}</div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
            <span className="rounded bg-white px-2.5 py-1 border border-slate-200 text-[#092D63]">
              <strong>Cobertura:</strong> {activeCard.daysWithData}/{activeCard.totalDaysInMonth} días
            </span>
            {activeCard.dailyAvg !== null && (
              <span className="rounded bg-white px-2.5 py-1 border border-slate-200 text-[#092D63]">
                <strong>Promedio/día:</strong> {formatDecimalEs(activeCard.dailyAvg, 1)}
              </span>
            )}
            {activeCard.dailySum !== null && (
              <span
                className={`rounded px-2.5 py-1 border ${
                  activeCard.isNonAdditive
                    ? 'border-[#F4D87A] bg-[#FFF2C6] text-[#092D63]'
                    : 'border-slate-200 bg-white text-[#092D63]'
                }`}
              >
                <strong>{activeCard.isNonAdditive ? 'Suma diaria (no aditiva):' : 'Suma diaria:'}</strong>{' '}
                {formatIntEs(activeCard.dailySum)}
              </span>
            )}
            {activeCard.peakDay && (
              <span className="rounded border border-[#FFD02C] bg-[#FFF8E1] px-2.5 py-1 font-semibold text-[#092D63]">
                Pico día {String(activeCard.peakDay.day).padStart(2, '0')}: {formatIntEs(activeCard.peakDay.value)}
              </span>
            )}
            {isFollowsCard && activeCard.unfollowsSum !== null && activeCard.unfollowsSum !== undefined && (
              <span className="rounded border border-slate-200 bg-white px-2.5 py-1 text-[#092D63]">
                <strong>Bajas:</strong> {formatIntEs(activeCard.unfollowsSum)} ·{' '}
                <strong>Neto:</strong>{' '}
                {activeCard.netGrowthSum !== null && activeCard.netGrowthSum !== undefined
                  ? `${activeCard.netGrowthSum > 0 ? '+' : ''}${formatIntEs(activeCard.netGrowthSum)}`
                  : 'S/D'}
              </span>
            )}
          </div>
        </div>

        {/* Lectura puntual del día al pasar el cursor / seleccionado */}
        <div className="mt-3 flex items-center justify-between text-xs text-[#53677E]">
          <span>
            {focusPoint ? (
              <>
                <strong className="text-[#092D63]">{focusPoint.date}:</strong>{' '}
                {focusPoint.value !== null ? formatIntEs(focusPoint.value) : 'S/D'}
                {isFollowsCard && focusPoint.unfollows !== undefined && focusPoint.unfollows !== null && (
                  <span className="ml-2">
                    ({formatIntEs(focusPoint.value)} altas − {formatIntEs(focusPoint.unfollows)} bajas ={' '}
                    {focusPoint.netGrowth !== null && focusPoint.netGrowth !== undefined
                      ? `${focusPoint.netGrowth > 0 ? '+' : ''}${formatIntEs(focusPoint.netGrowth)}`
                      : 'S/D'}{' '}
                    neto)
                  </span>
                )}
              </>
            ) : (
              'Pasa el cursor sobre cualquier barra para ver el valor exacto de ese día.'
            )}
          </span>
          <span className="hidden sm:inline text-[11px]">
            Barras doradas = día pico · Días sin extracción = S/D
          </span>
        </div>

        {activeCard.daysWithData === 0 ? (
          <div className="mt-4 rounded border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-xs text-[#53677E]">
            Aún no hay serie diaria guardada para «{activeCard.title}» en {currTitle}. Ejecuta una extracción de este mes en <strong>Meta API & Backfill</strong> para cargar todos sus días.
          </div>
        ) : (
          <div className="mt-3 overflow-x-auto pb-1">
            <div className="min-w-[540px]">
              <div
                className="grid h-44 items-end gap-1 border-b-2 border-slate-500 px-1 pb-0.5"
                style={{ gridTemplateColumns: `repeat(${activeCard.series.length}, minmax(0, 1fr))` }}
              >
                {activeCard.series.map((pt) => {
                  const isMissing = pt.value === null;
                  const isPeak = activeCard.peakDay?.date === pt.date && (pt.value ?? 0) > 0;
                  const isHovered = hoveredDay?.date === pt.date;
                  const pct = isMissing
                    ? 0
                    : pt.value === 0
                      ? 3
                      : Math.max(5, Math.min(100, ((pt.value ?? 0) / maxVal) * 92));

                  return (
                    <button
                      key={pt.date}
                      type="button"
                      onMouseEnter={() => setHoveredDay(pt)}
                      onFocus={() => setHoveredDay(pt)}
                      onClick={() => setHoveredDay(pt)}
                      title={`${pt.date}: ${isMissing ? 'Sin datos (S/D)' : formatIntEs(pt.value)}`}
                      className="group flex h-full flex-col items-center justify-end focus:outline-none"
                    >
                      {isMissing ? (
                        <div className="h-[2px] w-full bg-slate-300/70" title={`${pt.date}: S/D`} />
                      ) : (
                        <div
                          style={{ height: `${pct}%` }}
                          className={`w-full rounded-t-[2px] transition-all duration-150 ${
                            isPeak
                              ? 'bg-[#FFD02C] shadow-[0_1px_4px_rgba(255,208,44,0.45)]'
                              : isHovered
                                ? 'bg-[#092D63]'
                                : pt.value === 0
                                  ? 'bg-slate-300'
                                  : 'bg-[#123D80] group-hover:bg-[#092D63]'
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              <div
                className="mt-1.5 grid gap-1 px-1"
                style={{ gridTemplateColumns: `repeat(${activeCard.series.length}, minmax(0, 1fr))` }}
              >
                {activeCard.series.map((pt) => {
                  const isPeak = activeCard.peakDay?.date === pt.date;
                  const isHovered = hoveredDay?.date === pt.date;
                  return (
                    <div
                      key={pt.date}
                      className={`text-center text-[10px] tabular-nums ${
                        isPeak || isHovered ? 'font-bold text-[#092D63]' : 'text-[#53677E]'
                      }`}
                    >
                      {pt.day}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {showTable && (
          <div className="mt-4 max-h-64 overflow-y-auto rounded border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-[#123D80] text-white">
                <tr>
                  <th className="px-3 py-2 font-bold">Fecha</th>
                  <th className="px-3 py-2 font-bold">{activeCard.title}</th>
                  {isFollowsCard && (
                    <>
                      <th className="px-3 py-2 font-bold">Bajas</th>
                      <th className="px-3 py-2 font-bold">Neto</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 tabular-nums">
                {activeCard.series.map((pt) => (
                  <tr key={pt.date} className="odd:bg-white even:bg-[#EFF4FA]/50">
                    <td className="px-3 py-1.5 font-semibold text-[#092D63]">{pt.date}</td>
                    <td className="px-3 py-1.5">{pt.value !== null ? formatIntEs(pt.value) : 'S/D'}</td>
                    {isFollowsCard && (
                      <>
                        <td className="px-3 py-1.5">
                          {pt.unfollows !== null && pt.unfollows !== undefined ? formatIntEs(pt.unfollows) : 'S/D'}
                        </td>
                        <td className="px-3 py-1.5 font-semibold text-[#092D63]">
                          {pt.netGrowth !== null && pt.netGrowth !== undefined
                            ? `${pt.netGrowth > 0 ? '+' : ''}${formatIntEs(pt.netGrowth)}`
                            : 'S/D'}
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
