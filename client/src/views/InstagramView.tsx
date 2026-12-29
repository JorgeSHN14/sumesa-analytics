import React, { useEffect, useState } from 'react';
import { KpiCard } from '../components/KpiCard';
import { ReportSectionHeader } from '../components/ReportSectionHeader';
import { InsightStrip } from '../components/InsightStrip';
import { SourceSplitBar } from '../components/SourceSplitBar';
import { MonthlyBarChart } from '../components/MonthlyBarChart';
import { AudienceAgeChart } from '../components/AudienceAgeChart';
import { AudienceManualEditor } from '../components/AudienceManualEditor';
import { DailyBusinessSuitePanel } from '../components/DailyBusinessSuitePanel';
import { api } from '../api/client';
import {
  formatDecimalEs,
  formatIntEs,
  formatMonthTitleEs,
  formatPctEs,
  formatPpEs
} from '../utils/formatters';

interface InstagramViewProps {
  data: any;
  monthKey: string;
  isMonthLocked?: boolean;
  onSelectMonth: (monthKey: string) => void;
  onRefresh: () => void;
}

export const InstagramView: React.FC<InstagramViewProps> = ({
  data,
  monthKey,
  isMonthLocked = false,
  onSelectMonth,
  onRefresh
}) => {
  const [editingPanel, setEditingPanel] = useState(false);
  const [savingPanel, setSavingPanel] = useState(false);
  const [selectedAudienceDate, setSelectedAudienceDate] = useState<string>('');
  const [dailyViewData, setDailyViewData] = useState<any>(null);

  useEffect(() => {
    setSelectedAudienceDate('');
    setDailyViewData(null);
  }, [monthKey]);

  const handleSelectAudienceDate = async (dateStr: string) => {
    setSelectedAudienceDate(dateStr);
    if (!dateStr) {
      setDailyViewData(null);
      return;
    }
    const res = await api.getInstagram(monthKey, dateStr);
    setDailyViewData(res);
  };
  const [panelForm, setPanelForm] = useState({
    views: '',
    followers_close: '',
    follows: '',
    unfollows: '',
    profile_visits: '',
    bio_link_taps: '',
    views_followers: '',
    views_non_followers: ''
  });

  if (!data) return null;

  const panel = data.accountPanel;
  const prevTitle = formatMonthTitleEs(data.prevMonthKey);
  const currTitle = formatMonthTitleEs(monthKey);

  const openPanelEditor = () => {
    setPanelForm({
      views: panel.views !== null ? String(panel.views) : '',
      followers_close: panel.followersClose !== null ? String(panel.followersClose) : '',
      follows: panel.follows !== null ? String(panel.follows) : '',
      unfollows: panel.unfollows !== null ? String(panel.unfollows) : '',
      profile_visits: panel.profileVisits !== null ? String(panel.profileVisits) : '',
      bio_link_taps: panel.bioLinkTaps !== null ? String(panel.bioLinkTaps) : '',
      views_followers: panel.viewsFollowers !== null ? String(panel.viewsFollowers) : '',
      views_non_followers: panel.viewsNonFollowers !== null ? String(panel.viewsNonFollowers) : ''
    });
    setEditingPanel(true);
  };

  const handleSavePanel = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPanel(true);
    try {
      const toNumOrUndef = (v: string) => (v.trim() === '' ? undefined : Number(v));
      await api.savePanelManual({
        monthKey,
        platform: 'instagram',
        sourceScope: 'account_panel',
        metrics: {
          views: toNumOrUndef(panelForm.views),
          followers_close: toNumOrUndef(panelForm.followers_close),
          follows: toNumOrUndef(panelForm.follows),
          unfollows: toNumOrUndef(panelForm.unfollows),
          profile_visits: toNumOrUndef(panelForm.profile_visits),
          bio_link_taps: toNumOrUndef(panelForm.bio_link_taps),
          views_followers: toNumOrUndef(panelForm.views_followers),
          views_non_followers: toNumOrUndef(panelForm.views_non_followers)
        }
      });
      setEditingPanel(false);
      onRefresh();
    } finally {
      setSavingPanel(false);
    }
  };

  // Máximo previo para lectura histórica (Slide 5)
  const prevSeries = data.monthlySeries.filter((p: any) => p.monthKey < monthKey && p.views !== null);
  const maxPrevPoint = prevSeries.sort((a: any, b: any) => (b.views ?? 0) - (a.views ?? 0))[0] ?? null;
  const currPoint = data.monthlySeries.find((p: any) => p.monthKey === monthKey);
  const ratioMax =
    maxPrevPoint && currPoint?.views && maxPrevPoint.views
      ? currPoint.views / maxPrevPoint.views
      : null;

  const activeAudience = dailyViewData?.audience || data.audience;
  const genderWomen = activeAudience.gender.find((g: any) => g.segmentKey.toLowerCase().includes('mujer'));
  const genderMen = activeAudience.gender.find((g: any) => g.segmentKey.toLowerCase().includes('hombre'));
  const mainCountry = activeAudience.country[0];
  const mainLang = activeAudience.language[0];
  const activeHours = activeAudience.activeHours[0];
  const declaredShare = activeAudience.genderDeclaredShare;

  const age25_54 = activeAudience.age
    .filter((a: any) => ['25-34', '35-44', '45-54'].includes(a.segmentKey))
    .reduce((sum: number, a: any) => sum + (a.percentage ?? 0), 0);

  return (
    <div className="space-y-10">
      {/* SECCIÓN 1: INSTAGRAM CUENTA (Slide 3) */}
      <section>
        <ReportSectionHeader
          eyebrow="FIDEOS SUMESA / INSTAGRAM · CUENTA"
          title="Instagram | indicadores globales de cuenta"
          subtitle={`Panel profesional: ${currTitle}. Indicadores globales, distintos de los acumulados por publicación.`}
          rightSlot={
            <button
              type="button"
              disabled={isMonthLocked}
              title={isMonthLocked ? 'Mes cerrado: reabre para ajustar' : undefined}
              onClick={openPanelEditor}
              className="rounded border border-[#123D80] px-3 py-1.5 text-xs font-semibold text-[#123D80] hover:bg-[#EFF4FA] disabled:opacity-50"
            >
              {isMonthLocked ? 'Panel bloqueado (mes cerrado)' : 'Completar / ajustar panel manual'}
            </button>
          }
        />

        {editingPanel && (
          <form onSubmit={handleSavePanel} className="mb-6 rounded border border-[#123D80]/30 bg-[#EFF4FA] p-4">
            <div className="mb-3 text-sm font-bold text-[#092D63]">
              Carga manual / ajuste del Panel Profesional ({currTitle})
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                ['views', 'Visualizaciones panel'],
                ['followers_close', 'Seguidores al cierre'],
                ['follows', 'Altas (follows)'],
                ['unfollows', 'Bajas (unfollows)'],
                ['profile_visits', 'Visitas al perfil'],
                ['bio_link_taps', 'Clics en bio'],
                ['views_followers', 'Vistas seguidores'],
                ['views_non_followers', 'Vistas no seguidores']
              ].map(([k, lbl]) => (
                <label key={k} className="block text-xs font-semibold text-[#123D80]">
                  {lbl}
                  <input
                    type="number"
                    value={(panelForm as Record<string, string>)[k]}
                    onChange={(e) => setPanelForm({ ...panelForm, [k]: e.target.value })}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                    placeholder="S/D"
                  />
                </label>
              ))}
            </div>
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingPanel(false)}
                className="rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingPanel}
                className="rounded bg-[#123D80] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#092D63]"
              >
                {savingPanel ? 'Guardando...' : 'Guardar en BD'}
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard
            label="Visualizaciones"
            value={formatIntEs(panel.views)}
            subtext={
              panel.viewsDeltaPct !== null
                ? `${formatPctEs(panel.viewsDeltaPct, 1, true)} frente al mes anterior`
                : 'Sin dato comparativo previo'
            }
          />
          <KpiCard
            label="Seguidores totales"
            value={formatIntEs(panel.followersClose)}
            subtext={
              panel.followersDeltaPct !== null
                ? `${formatPctEs(panel.followersDeltaPct, 1, true)} frente al cierre previo`
                : 'Snapshot de cierre'
            }
          />
          <KpiCard
            label="Crecimiento neto"
            value={panel.netGrowth !== null ? `${panel.netGrowth > 0 ? '+' : ''}${formatIntEs(panel.netGrowth)}` : 'S/D'}
            variant="cream"
            subtext={
              panel.follows !== null && panel.unfollows !== null
                ? `${formatIntEs(panel.follows)} altas − ${formatIntEs(panel.unfollows)} bajas`
                : 'Requiere altas y bajas'
            }
          />
          <KpiCard
            label="Visitas al perfil"
            value={formatIntEs(panel.profileVisits)}
            subtext={panel.bioLinkTaps !== null ? `${formatIntEs(panel.bioLinkTaps)} clics en enlace de bio` : 'Clics en bio S/D'}
          />
        </div>

        <div className="mt-6">
          <SourceSplitBar followersViews={panel.viewsFollowers} nonFollowersViews={panel.viewsNonFollowers} />
        </div>

        {panel.reelsViewsApprox !== null && (
          <p className="mt-4 text-sm font-bold text-[#092D63]">
            Reels: {formatIntEs(panel.reelsViewsApprox)} vistas
            {panel.reelsInteractionsApprox !== null
              ? ` y ${formatIntEs(panel.reelsInteractionsApprox)} interacciones`
              : ''}
            ; principal formato de exposición.
            {(panel.postsViews !== null || panel.storiesViews !== null) && (
              <span className="ml-2 font-normal text-[#53677E]">
                (Posts: {panel.postsViews !== null ? formatIntEs(panel.postsViews) : 'S/D'} · Stories:{' '}
                {panel.storiesViews !== null ? formatIntEs(panel.storiesViews) : 'S/D'})
              </span>
            )}
          </p>
        )}

        {panel.panelViewers !== null && (
          <InsightStrip
            variant="cream"
            text={
              panel.panelViewersSource === 'meta_api'
                ? `Alcance único de cuenta reportado por Meta API (tarjeta «Alcance» en Business Suite, ventana ≤ 30 días): ${formatIntEs(panel.panelViewers)} cuentas alcanzadas.`
                : `${formatIntEs(panel.panelViewers)} espectadores reportados en el panel; no se confirma equivalencia con alcance único mensual.`
            }
          />
        )}

        <DailyBusinessSuitePanel platform="instagram" monthKey={monthKey} cards={data.dailyBusinessSuite} />
      </section>

      {/* SECCIÓN 2: HISTÓRICO MENSUAL IG (Slide 5) */}
      <section className="border-t border-slate-200 pt-8">
        <ReportSectionHeader
          eyebrow="FIDEOS SUMESA / HISTÓRICO"
          title="Instagram | visualizaciones por mes"
          subtitle="Haz clic en cualquier barra para cambiar el mes activo en toda la interfaz."
        />

        <MonthlyBarChart data={data.monthlySeries} activeMonthKey={monthKey} onSelectMonth={onSelectMonth} />

        <InsightStrip
          text={
            ratioMax !== null && maxPrevPoint
              ? `${currTitle}: ${formatDecimalEs(ratioMax, 2)} veces el máximo anterior de ${maxPrevPoint.label}. Meses sin cobertura se mantienen como S/D.`
              : 'Serie mensual normalizada. Los meses sin datos disponibles permanecen marcados como S/D.'
          }
          sourceFooter="Fuente: Meta Business Suite / API | Instagram"
          pageNumber="05"
        />
      </section>

      {/* SECCIÓN 3: COMPARATIVO MES ANTERIOR VS ACTUAL + REFERENTES (Slides 6 y 7) */}
      <section className="border-t border-slate-200 pt-8 grid grid-cols-1 gap-8 lg:grid-cols-2">
        <div>
          <ReportSectionHeader
            eyebrow="FIDEOS SUMESA / COMPARATIVO"
            title={`Instagram | ${prevTitle.split(' ')[0].toLowerCase()} vs. ${currTitle.split(' ')[0].toLowerCase()}`}
            subtitle="Consolidado de publicaciones con datos exportados."
            showMiniGoldBar={false}
          />
          <div className="sumesa-card overflow-hidden border border-[#DEDEDE]">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#123D80] text-white">
                <tr>
                  <th className="px-4 py-3 font-bold">Indicador</th>
                  <th className="px-4 py-3 font-bold">{prevTitle.split(' ')[0]}</th>
                  <th className="px-4 py-3 font-bold">{currTitle.split(' ')[0]}</th>
                  <th className="px-4 py-3 font-bold">Variación</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DEDEDE]">
                {data.comparisonTable.map((r: any) => (
                  <tr key={r.key} className="odd:bg-white even:bg-[#EFF4FA]">
                    <td className="px-4 py-2.5 font-bold text-[#092D63]">{r.label}</td>
                    <td className="px-4 py-2.5 tabular-nums">
                      {r.unit === 'pp' ? formatPctEs(r.prev, 2) : formatIntEs(r.prev)}
                    </td>
                    <td className="px-4 py-2.5 tabular-nums font-semibold">
                      {r.unit === 'pp' ? formatPctEs(r.curr, 2) : formatIntEs(r.curr)}
                    </td>
                    <td className="px-4 py-2.5 tabular-nums font-semibold text-[#092D63]">
                      {r.unit === 'pp' ? formatPpEs(r.variation) : formatPctEs(r.variation, 1, true)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.viewsPerPost?.curr !== null && (
            <InsightStrip
              text={`Visualizaciones por pieza: ${formatIntEs(data.viewsPerPost.prev)} → ${formatIntEs(data.viewsPerPost.curr)} (${formatPctEs(data.viewsPerPost.deltaPct, 1, true)}).`}
            />
          )}
        </div>

        <div>
          <ReportSectionHeader
            eyebrow="FIDEOS SUMESA / REFERENTES"
            title="Instagram | resultados y referencia típica"
            subtitle="Medianas por publicación del histórico previo frente al promedio del mes."
            showMiniGoldBar={false}
          />
          <div className="sumesa-card overflow-hidden border border-[#DEDEDE]">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#123D80] text-white">
                <tr>
                  <th className="px-4 py-3 font-bold">KPI por publicación</th>
                  <th className="px-4 py-3 font-bold">Referencia histórica</th>
                  <th className="px-4 py-3 font-bold">Promedio mes</th>
                  <th className="px-4 py-3 font-bold">Lectura</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DEDEDE]">
                {data.benchmarksTable.map((r: any) => (
                  <tr key={r.key} className="odd:bg-white even:bg-[#EFF4FA]">
                    <td className="px-4 py-2.5 font-bold text-[#092D63]">{r.label}</td>
                    <td className="px-4 py-2.5 tabular-nums">{formatIntEs(r.historicalMedian)}</td>
                    <td className="px-4 py-2.5 tabular-nums font-semibold">
                      {r.key === 'follows' ? formatDecimalEs(r.currentAvg, 1) : formatIntEs(r.currentAvg)}
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-[#092D63]">{r.reading}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <InsightStrip text="Referencia orientativa: promedio actual frente a mediana histórica; no es benchmark sectorial." />
        </div>
      </section>

      {/* SECCIÓN 4: AUDIENCIA (Slide 8) */}
      <section className="border-t border-slate-200 pt-8">
        <AudienceManualEditor
          key={monthKey}
          monthKey={monthKey}
          monthLabel={currTitle}
          isLocked={isMonthLocked}
          audience={data.audience}
          onSaved={onRefresh}
        />

        {(data.audienceMeta?.availableDates?.length > 0 || data.dailyFollowersSeries?.length > 0) && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded border border-slate-200 bg-[#EFF4FA]/70 px-3.5 py-2 text-xs text-[#092D63]">
            <div className="flex flex-wrap items-center gap-3">
              {data.audienceMeta?.availableDates?.length > 0 && (
                <span>
                  <strong>Capturas diarias de audiencia en {currTitle}:</strong> {data.audienceMeta.availableDates.length} día(s) guardado(s)
                  {data.audienceMeta.latestCapturedDate ? ` (última: ${data.audienceMeta.latestCapturedDate})` : ''}
                </span>
              )}
              {data.dailyFollowersSeries?.length > 0 && (
                <span className="text-[#53677E]">
                  · <strong>Seguidores diarios capturados:</strong> {data.dailyFollowersSeries.length} corte(s) (último:{' '}
                  {formatIntEs(data.dailyFollowersSeries[data.dailyFollowersSeries.length - 1].value)} el{' '}
                  {data.dailyFollowersSeries[data.dailyFollowersSeries.length - 1].date})
                </span>
              )}
            </div>
            {data.audienceMeta?.availableDates?.length > 0 && (
              <label className="flex items-center gap-2 font-semibold text-[#123D80]">
                Corte por día:
                <select
                  value={selectedAudienceDate}
                  onChange={(e) => handleSelectAudienceDate(e.target.value)}
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-[#092D63]"
                >
                  <option value="">Cierre consolidado del mes</option>
                  {data.audienceMeta.availableDates.map((d: string) => (
                    <option key={d} value={d}>
                      Foto del día {d}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-5">
            <div className="grid grid-cols-2 gap-4">
              <KpiCard
                label={genderWomen ? genderWomen.segmentKey : 'Mujeres'}
                value={genderWomen ? `${formatDecimalEs(genderWomen.percentage, 1)}%` : 'S/D'}
                subtext={
                  genderMen
                    ? `${genderMen.segmentKey}: ${formatDecimalEs(genderMen.percentage, 1)}%${
                        declaredShare
                          ? ` · No esp.: ${formatDecimalEs(declaredShare.unknownPct, 1)}% (${formatDecimalEs(declaredShare.womenPct, 1)}%/${formatDecimalEs(declaredShare.menPct, 1)}% declarado)`
                          : ''
                      }`
                    : 'Hombres: S/D'
                }
              />
              <KpiCard
                variant="cream"
                label={mainCountry ? mainCountry.segmentKey : 'País principal'}
                value={mainCountry ? `${formatDecimalEs(mainCountry.percentage, 1)}%` : 'S/D'}
                subtext={mainLang ? `Idioma ${mainLang.segmentKey.toLowerCase()}: ${formatDecimalEs(mainLang.percentage, 1)}%` : 'Idioma: S/D'}
              />
            </div>

            {activeAudience.country.length > 1 && (
              <div className="text-xs text-[#53677E]">
                <span className="font-semibold text-[#123D80]">Principales ubicaciones: </span>
                {activeAudience.country
                  .slice(0, 5)
                  .map((c: any) => `${c.segmentKey} ${formatDecimalEs(c.percentage, 1)}%`)
                  .join(' · ')}
              </div>
            )}

            {activeAudience.city?.length > 0 && (
              <div className="text-xs text-[#53677E]">
                <span className="font-semibold text-[#123D80]">Principales ciudades: </span>
                {activeAudience.city
                  .slice(0, 5)
                  .map((c: any) => `${c.segmentKey} ${formatDecimalEs(c.percentage, 1)}%`)
                  .join(' · ')}
              </div>
            )}

            {age25_54 > 0 && (
              <p className="text-lg font-bold text-[#092D63]">
                {formatDecimalEs(age25_54, 1)}% tiene entre 25 y 54 años.
              </p>
            )}

            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-[#123D80]">
                HORARIOS DE MAYOR ACTIVIDAD
              </div>
              <div className="mt-1.5 text-lg font-bold text-[#092D63]">
                {activeHours ? (
                  <>
                    <div>{activeHours.segmentKey}</div>
                    {activeHours.highlightNote && <div className="text-base">{activeHours.highlightNote}</div>}
                  </>
                ) : (
                  <span className="text-sm font-normal text-[#53677E]">S/D para este mes</span>
                )}
              </div>
            </div>
          </div>

          <div className="lg:col-span-7">
            <div className="mb-3 text-xs font-bold uppercase tracking-wider text-[#123D80]">
              EDADES DE LA COMUNIDAD{selectedAudienceDate ? ` (${selectedAudienceDate})` : ''}
            </div>
            <AudienceAgeChart segments={activeAudience.age} />
          </div>
        </div>
      </section>
    </div>
  );
};
