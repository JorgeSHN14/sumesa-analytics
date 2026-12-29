import React from 'react';
import { KpiCard } from '../components/KpiCard';
import { ReportSectionHeader } from '../components/ReportSectionHeader';
import { InsightStrip } from '../components/InsightStrip';
import { formatIntEs, formatMonthTitleEs, formatPctEs, sourceBadgeLabel } from '../utils/formatters';

interface OverviewViewProps {
  data: any;
  monthKey: string;
}

export const OverviewView: React.FC<OverviewViewProps> = ({ data, monthKey }) => {
  if (!data) return null;
  const ig = data.instagram;
  const fb = data.facebook;
  const ch = data.creatorsHighlight;
  const prevLabel = formatMonthTitleEs(data.prevMonthKey).split(' ')[0].toLowerCase();
  const currLabel = formatMonthTitleEs(monthKey);

  const badge = sourceBadgeLabel(ig.views.source);

  return (
    <div>
      <ReportSectionHeader
        eyebrow="FIDEOS SUMESA / RESUMEN"
        title={`Desempeño digital · ${currLabel}`}
        subtitle={`${ig.postsCount ?? 0} publicaciones IG con datos registradas. Datos generales de ambas cuentas disponibles según cobertura.`}
        showMiniGoldBar={false}
        rightSlot={
          <span className={`inline-flex items-center rounded border px-2.5 py-1 text-xs font-semibold ${badge.tone}`}>
            Fuente principal: {badge.text}
          </span>
        }
      />

      {/* 4 KPI Cards principales (Slide 2) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Visualizaciones"
          value={formatIntEs(ig.views.value)}
          subtext={ig.views.deltaPct !== null ? `${formatPctEs(ig.views.deltaPct, 1, true)} vs. ${prevLabel}` : `Sin base en ${prevLabel}`}
        />
        <KpiCard
          label="Alcance sumado"
          value={formatIntEs(ig.reach.value)}
          subtext={ig.reach.deltaPct !== null ? `${formatPctEs(ig.reach.deltaPct, 1, true)} vs. ${prevLabel}` : `Sin base en ${prevLabel}`}
        />
        <KpiCard
          label="Interacciones"
          value={formatIntEs(ig.interactions.value)}
          subtext={ig.interactions.deltaPct !== null ? `${formatPctEs(ig.interactions.deltaPct, 1, true)} vs. ${prevLabel}` : `Sin base en ${prevLabel}`}
        />
        <KpiCard
          label="Seguimientos"
          value={formatIntEs(ig.follows.value)}
          badge={ig.follows.scopeLabel ?? null}
          subtext={ig.follows.deltaPct !== null ? `${formatPctEs(ig.follows.deltaPct, 1, true)} vs. ${prevLabel}` : `Sin base en ${prevLabel}`}
        />
      </div>

      {/* Bloque Creadores + Tarjeta Facebook (Slide 2) */}
      <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="sumesa-card bg-[#EFF4FA] px-6 py-5 lg:col-span-7 border border-[#E5ECF6]">
          <h3 className="text-lg font-bold text-[#092D63]">
            {ch.creatorSharePct !== null
              ? `${formatPctEs(ch.creatorSharePct, 1)} de las visualizaciones`
              : 'Concentración de creadores'}
          </h3>
          <p className="mt-2 text-sm leading-relaxed text-slate-700">
            {ch.creatorPiecesCount > 0 ? (
              <>
                {ch.creatorPiecesCount} publicaciones de creadores impulsaron la exposición en Instagram.
                {ch.topCreatorName && ch.topCreatorSharePct !== null && (
                  <>
                    {' '}
                    <strong>{ch.topCreatorName}</strong> concentró el{' '}
                    <strong>{formatPctEs(ch.topCreatorSharePct, 1)}</strong> de las vistas del mes.
                  </>
                )}
              </>
            ) : (
              'Asigna creadores en la pestaña Contenido & Cronopost para ver la atribución exacta de visualizaciones.'
            )}
          </p>
        </div>

        <div className="sumesa-card bg-[#FFF2C6] px-6 py-5 lg:col-span-5 border border-[#F4D87A]">
          <h3 className="text-lg font-bold text-[#092D63]">Facebook</h3>
          <p className="mt-2 text-sm leading-relaxed text-slate-800 tabular-nums">
            <strong>{formatIntEs(fb.views.value)}</strong> vistas ·{' '}
            <strong>{formatIntEs(fb.profileVisits.value)}</strong> visitas ·{' '}
            <strong>{formatIntEs(fb.interactions.value)}</strong> interacciones de página.
          </p>
        </div>
      </div>

      {data.discrepancies && data.discrepancies.length > 0 && (
        <div className="mt-5 space-y-2">
          {data.discrepancies.map((d: any) => (
            <div
              key={d.id}
              className="rounded border border-[#F4D87A] bg-[#FFF8DC] px-4 py-2.5 text-xs text-[#092D63]"
            >
              <strong className="uppercase mr-1.5">[{d.platform}]</strong>
              <strong>{d.title}:</strong> {d.description}
            </div>
          ))}
        </div>
      )}

      <InsightStrip
        text={
          ig.engagementRate !== null
            ? `Instagram: ${formatPctEs(ig.engagementRate, 2)} de interacción sobre alcance sumado; alcance sumado por pieza no equivale a personas únicas.`
            : 'Alcance sumado por pieza no equivale a personas únicas mensuales; compara siempre bajo la misma fuente.'
        }
        sourceFooter={`Fuente: Meta / Reporte Fideos Sumesa | Facebook e Instagram, ${currLabel.toLowerCase()}`}
        pageNumber="02"
      />
    </div>
  );
};
