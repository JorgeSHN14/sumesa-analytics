import React from 'react';
import { KpiCard } from '../components/KpiCard';
import { ReportSectionHeader } from '../components/ReportSectionHeader';
import { InsightStrip } from '../components/InsightStrip';
import { MonthlyBarChart } from '../components/MonthlyBarChart';
import { DailyBusinessSuitePanel } from '../components/DailyBusinessSuitePanel';
import { formatIntEs, formatMonthTitleEs, formatPctEs } from '../utils/formatters';

interface FacebookViewProps {
  data: any;
  monthKey: string;
  onSelectMonth: (monthKey: string) => void;
}

export const FacebookView: React.FC<FacebookViewProps> = ({ data, monthKey, onSelectMonth }) => {
  if (!data) return null;

  const currTitle = formatMonthTitleEs(monthKey);
  const prevShort = formatMonthTitleEs(data.prevMonthKey).split(' ')[0].toLowerCase();
  const act = data.organicActivity;
  const page = data.pageOverview;

  return (
    <div className="space-y-10">
      {/* Slide 11: Histórico reproducciones 3s */}
      <section>
        <ReportSectionHeader
          eyebrow="FIDEOS SUMESA / FACEBOOK"
          title="Facebook | histórico de reproducciones de 3 segundos"
          subtitle="Resultados diarios agregados según la cobertura disponible; no equivalen a alcance de página."
          showMiniGoldBar={false}
        />

        <MonthlyBarChart data={data.video3sSeries} activeMonthKey={monthKey} onSelectMonth={onSelectMonth} />

        <InsightStrip
          text={`${currTitle}: ${formatIntEs(act.video3sViews)} reproducciones (${formatPctEs(data.video3sDeltaPct, 1, true)} vs. ${prevShort}); cobertura parcial de videos.`}
          sourceFooter="Fuente: Meta Business Suite / API | Facebook"
          pageNumber="11"
        />
      </section>

      {/* Slide 12: Actividad orgánica de videos */}
      <section className="border-t border-slate-200 pt-8">
        <ReportSectionHeader
          eyebrow="FIDEOS SUMESA / FACEBOOK"
          title={`Facebook | actividad orgánica de ${currTitle.split(' ')[0].toLowerCase()}`}
          subtitle="Detalle de videos exportados; el desempeño global de página se presenta por separado abajo."
          showMiniGoldBar={false}
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <KpiCard label="Reproducciones de 3 s" value={formatIntEs(act.video3sViews)} subtext="100% orgánicas (o según filtro)" />
          <KpiCard
            label="Interacciones"
            value={formatIntEs(act.interactions)}
            subtext={
              act.reactions !== null
                ? `${formatIntEs(act.reactions)} reacciones · ${formatIntEs(act.comments)} comentarios · ${formatIntEs(act.shares)} compartidos`
                : act.videos.length === 0
                  ? 'Sin videos/Reels propios de la página este mes (las interacciones globales salen abajo)'
                  : 'Suma de interacciones en videos'
            }
          />
          <KpiCard
            label="Seguidores de página"
            value={act.followersClose ? `${formatIntEs(act.followersClose)}` : 'S/D'}
            subtext="Snapshot al cierre disponible"
          />
        </div>

        <div className="mt-6 sumesa-card overflow-hidden border border-[#DEDEDE]">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#123D80] text-white">
              <tr>
                <th className="px-5 py-3.5 font-bold">Contenido</th>
                <th className="px-5 py-3.5 font-bold">Reproducciones de 3 s</th>
                <th className="px-5 py-3.5 font-bold">Interacciones</th>
                <th className="px-5 py-3.5 font-bold">Distribución / Pauta</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DEDEDE]">
              {act.videos.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-5 py-6 text-center text-sm text-[#53677E]">
                    Sin videos individuales exportados para {currTitle}.
                  </td>
                </tr>
              ) : (
                act.videos.map((v: any) => (
                  <tr key={v.id} className="odd:bg-white even:bg-[#EFF4FA]">
                    <td className="px-5 py-3 font-bold text-[#092D63]">{v.title}</td>
                    <td className="px-5 py-3 tabular-nums">{formatIntEs(v.video3sViews)}</td>
                    <td className="px-5 py-3 tabular-nums">{formatIntEs(v.interactions)}</td>
                    <td className="px-5 py-3 text-xs">
                      {v.adInvestmentUsd > 0 ? (
                        <span className="rounded bg-[#FFF2C6] border border-[#F4D87A] px-2 py-0.5 font-semibold text-[#092D63]">
                          Con pauta (${v.adInvestmentUsd.toFixed(2)})
                        </span>
                      ) : (
                        <span className="text-[#53677E]">Orgánico</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <InsightStrip text="No atribuir el resultado de Instagram a Facebook: son coberturas distintas." />
      </section>

      {/* Slide 13: Comunidad y actividad de página */}
      <section className="border-t border-slate-200 pt-8">
        <ReportSectionHeader
          eyebrow="FIDEOS SUMESA / FACEBOOK · CUENTA"
          title="Facebook | comunidad y actividad de página"
          subtitle="Resultados generales del mes. No equivalen al detalle de los videos exportados."
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard
            label="Visualizaciones"
            value={formatIntEs(page.views)}
            subtext={page.viewsDeltaPct !== null ? `${formatPctEs(page.viewsDeltaPct, 1, true)} vs. ${prevShort}` : 'Resultados de página'}
          />
          <KpiCard
            label="Interacciones"
            value={formatIntEs(page.interactions)}
            subtext={page.interactionsDeltaPct !== null ? `${formatPctEs(page.interactionsDeltaPct, 1, true)} vs. ${prevShort}` : 'Con el contenido'}
          />
          <KpiCard
            label="Visitas"
            value={formatIntEs(page.profileVisits)}
            variant="cream"
            subtext={page.profileVisitsDeltaPct !== null ? `${formatPctEs(page.profileVisitsDeltaPct, 1, true)} vs. ${prevShort}` : 'A la página'}
          />
          <KpiCard
            label="Seguimientos"
            value={formatIntEs(page.follows)}
            subtext={
              page.hasUnfollowsData
                ? (() => {
                    const net = data.dailyBusinessSuite?.find((c: any) => c.key === 'follows')?.netGrowthSum;
                    return net !== null && net !== undefined
                      ? `Altas brutas · ${net > 0 ? '+' : ''}${formatIntEs(net)} neto`
                      : 'Altas brutas registradas (ver neto abajo)';
                  })()
                : 'Registrados; no netos'
            }
          />
        </div>

        <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-3">
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-[#123D80]">COMUNIDAD</div>
            <div className="mt-1 text-3xl font-bold text-[#092D63] tabular-nums">
              {page.followersClose ? `≈${formatIntEs(page.followersClose)} seguidores` : 'S/D'}
            </div>
            <p className="mt-1 text-xs text-[#53677E]">Captura al cierre disponible del mes.</p>
          </div>
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-[#123D80]">ESPECTADORES DIARIOS</div>
            <div className="mt-1 text-3xl font-bold text-[#092D63] tabular-nums">
              {formatIntEs(page.dailyViewersSum)}
            </div>
            <p className="mt-1 text-xs text-[#53677E]">Suma de valores diarios; no representa alcance único del mes.</p>
          </div>
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-[#123D80]">CLICS EN EL ENLACE</div>
            <div className="mt-1 text-3xl font-bold text-[#092D63] tabular-nums">
              {formatIntEs(page.linkClicks)}
            </div>
            <p className="mt-1 text-xs text-[#53677E]">
              {page.linkClicksDeltaPct !== null
                ? `${formatPctEs(page.linkClicksDeltaPct, 1, true)} vs. ${prevShort} · CTA e info de contacto`
                : 'Clics en contacto y botón CTA de página'}
            </p>
          </div>
        </div>

        <DailyBusinessSuitePanel platform="facebook" monthKey={monthKey} cards={data.dailyBusinessSuite} />

        {!page.hasUnfollowsData && (
          <InsightStrip
            variant="cream"
            text="Sin datos de bajas ni demografía de Facebook: no calcular crecimiento neto ni perfilar su audiencia."
            sourceFooter="Fuente: Meta Business Suite / API | Facebook"
            pageNumber="13"
          />
        )}
      </section>
    </div>
  );
};
