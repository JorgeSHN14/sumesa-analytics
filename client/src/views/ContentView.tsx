import React, { useState } from 'react';
import { DollarSign, Download, Edit3, Link2, Plus, Trash2 } from 'lucide-react';
import { ReportSectionHeader } from '../components/ReportSectionHeader';
import { InsightStrip } from '../components/InsightStrip';
import { api } from '../api/client';
import { downloadExportFile } from '../utils/download';
import { formatDecimalEs, formatIntEs, formatMonthTitleEs, formatPctEs } from '../utils/formatters';

interface ContentViewProps {
  data: any;
  monthKey: string;
  isMonthLocked?: boolean;
  onRefresh: () => void;
}

export const ContentView: React.FC<ContentViewProps> = ({
  data,
  monthKey,
  isMonthLocked = false,
  onRefresh
}) => {
  const [filterTerritory, setFilterTerritory] = useState<string>('ALL');
  const [filterSku, setFilterSku] = useState<string>('ALL');
  const [adModalTarget, setAdModalTarget] = useState<{
    title: string;
    contentItemId: string | null;
    cronopostEntryId: string | null;
    platform: 'instagram' | 'facebook' | 'both';
    existingAds: any[];
  } | null>(null);
  const [adForm, setAdForm] = useState({
    platform: 'instagram',
    amountUsd: '',
    startDate: '',
    endDate: '',
    objective: 'Alcance / Promoción de publicación',
    audienceNote: '',
    paidViews: '',
    paidReach: '',
    details: ''
  });
  const [saving, setSaving] = useState(false);

  const emptyCronoForm = {
    monthKey,
    weekRange: '',
    territory: 'Sumesa te resuelve',
    personajeRaw: 'Marca',
    role: '',
    formatPlanned: 'Reel receta',
    productSku: '',
    contentTopic: '',
    executionFocus: '',
    ctaSuggested: '',
    kpiPrincipal: '',
    plannedDateLabel: '',
    editorialStatus: 'Planificado',
    manualResult: ''
  };
  const [cronoModal, setCronoModal] = useState<{ mode: 'create' | 'edit'; id?: string } | null>(null);
  const [cronoForm, setCronoForm] = useState(emptyCronoForm);

  if (!data) return null;

  const currTitle = formatMonthTitleEs(monthKey);
  const prevTitleShort = data.prevMonthKey ? formatMonthTitleEs(data.prevMonthKey).split(' ')[0].toLowerCase() : 'mes ant.';
  const territories = Array.from(new Set(data.cronopost.map((c: any) => c.territory).filter(Boolean))) as string[];
  const skus = Array.from(new Set(data.cronopost.map((c: any) => c.productSku).filter(Boolean))) as string[];

  const filteredCronopost = data.cronopost.filter((c: any) => {
    if (filterTerritory !== 'ALL' && c.territory !== filterTerritory) return false;
    if (filterSku !== 'ALL' && c.productSku !== filterSku) return false;
    return true;
  });

  const totalViews = data.creatorRanking.reduce((s: number, r: any) => s + r.views, 0);
  const totalFollows = data.creatorRanking.reduce((s: number, r: any) => s + r.follows, 0);
  const topTwoFollows = data.creatorRanking
    .filter((r: any) => !r.isInternal)
    .slice(0, 2)
    .reduce((s: number, r: any) => s + r.follows, 0);

  const handleAssignCreator = async (itemId: string, creatorId: string) => {
    await api.updateContentMeta(itemId, { creatorId: creatorId || null });
    onRefresh();
  };

  const handleLinkCronopost = async (cronoId: string, contentItemId: string) => {
    await api.linkCronopost(cronoId, contentItemId || null);
    onRefresh();
  };

  const openCreateCrono = () => {
    setCronoForm({ ...emptyCronoForm, monthKey });
    setCronoModal({ mode: 'create' });
  };

  const openEditCrono = (row: any) => {
    setCronoForm({
      monthKey: row.monthKey || monthKey,
      weekRange: row.weekRange || '',
      territory: row.territory || '',
      personajeRaw: row.personajeRaw || 'Marca',
      role: row.role || '',
      formatPlanned: row.formatPlanned || '',
      productSku: row.productSku || '',
      contentTopic: row.contentTopic || '',
      executionFocus: row.executionFocus || '',
      ctaSuggested: row.ctaSuggested || '',
      kpiPrincipal: row.kpiPrincipal || '',
      plannedDateLabel: row.plannedDateLabel || '',
      editorialStatus: row.editorialStatus || 'Planificado',
      manualResult: row.manualResult || ''
    });
    setCronoModal({ mode: 'edit', id: row.id });
  };

  const handleSaveCrono = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cronoModal) return;
    setSaving(true);
    try {
      if (cronoModal.mode === 'create') {
        await api.createCronopost(cronoForm);
      } else if (cronoModal.id) {
        await api.updateCronopost(cronoModal.id, cronoForm);
      }
      setCronoModal(null);
      onRefresh();
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCrono = async (row: any) => {
    if (!window.confirm(`¿Eliminar "${row.contentTopic}" del Cronopost?`)) return;
    await api.deleteCronopost(row.id);
    onRefresh();
  };

  const handleAddAd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adModalTarget) return;
    setSaving(true);
    try {
      await api.addAdInvestment({
        monthKey,
        contentItemId: adModalTarget.contentItemId,
        cronopostEntryId: adModalTarget.cronopostEntryId,
        platform: adForm.platform,
        amountUsd: Number(adForm.amountUsd),
        startDate: adForm.startDate || null,
        endDate: adForm.endDate || null,
        objective: adForm.objective || null,
        audienceNote: adForm.audienceNote || null,
        paidViews: adForm.paidViews ? Number(adForm.paidViews) : null,
        paidReach: adForm.paidReach ? Number(adForm.paidReach) : null,
        details: adForm.details || null
      });
      setAdModalTarget(null);
      setAdForm({
        platform: 'instagram',
        amountUsd: '',
        startDate: '',
        endDate: '',
        objective: 'Alcance / Promoción de publicación',
        audienceNote: '',
        paidViews: '',
        paidReach: '',
        details: ''
      });
      onRefresh();
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAd = async (adId: string) => {
    await api.deleteAdInvestment(adId);
    setAdModalTarget(null);
    onRefresh();
  };

  return (
    <div className="space-y-10">
      {/* CREADORES + PILARES (Slides 9 y 10) */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <section>
          <ReportSectionHeader
            eyebrow="FIDEOS SUMESA / CREADORES"
            title="Resultados por creador"
            subtitle={`Resultados orgánicos por publicación en ${currTitle}; incluyen audiencias de colaboraciones.`}
            showMiniGoldBar={false}
          />
          <div className="sumesa-card overflow-hidden border border-[#DEDEDE]">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#123D80] text-white">
                <tr>
                  <th className="px-4 py-3 font-bold">Contenido</th>
                  <th className="px-4 py-3 font-bold">Vistas</th>
                  <th className="px-4 py-3 font-bold">vs. {prevTitleShort}</th>
                  <th className="px-4 py-3 font-bold">Interacciones</th>
                  <th className="px-4 py-3 font-bold">Compartidos</th>
                  <th className="px-4 py-3 font-bold">Seguimientos</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DEDEDE]">
                {data.creatorRanking.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-[#53677E]">
                      Sin piezas exportadas para {currTitle}.
                    </td>
                  </tr>
                ) : (
                  data.creatorRanking.map((r: any) => (
                    <tr key={r.label} className="odd:bg-white even:bg-[#EFF4FA]">
                      <td className="px-4 py-2.5 font-bold text-[#092D63]">{r.label}</td>
                      <td className="px-4 py-2.5 tabular-nums">{formatIntEs(r.views)}</td>
                      <td className="px-4 py-2.5 tabular-nums text-xs font-semibold text-[#53677E]">
                        {!data.comparison?.hasPrevIgData
                          ? 'Sin base previa'
                          : r.viewsDeltaPct !== null
                            ? formatPctEs(r.viewsDeltaPct, 1, true)
                            : 'Nuevo en el mes'}
                      </td>
                      <td className="px-4 py-2.5 tabular-nums">{formatIntEs(r.interactions)}</td>
                      <td className="px-4 py-2.5 tabular-nums">{formatIntEs(r.shares)}</td>
                      <td className="px-4 py-2.5 tabular-nums">{formatIntEs(r.follows)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {totalFollows > 0 && (
            <InsightStrip
              text={`Los dos principales creadores concentraron ${formatDecimalEs((topTwoFollows / totalFollows) * 100, 1)}% de los seguimientos atribuidos (${formatIntEs(totalViews)} vistas totales).`}
            />
          )}
        </section>

        <section>
          <ReportSectionHeader
            eyebrow="FIDEOS SUMESA / PILARES"
            title="Qué aporta cada territorio"
            subtitle="Clasificación según Cronopost vinculado a piezas con datos."
            showMiniGoldBar={false}
          />
          <div className="sumesa-card overflow-hidden border border-[#DEDEDE]">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#123D80] text-white">
                <tr>
                  <th className="px-4 py-3 font-bold">Pilar / Territorio</th>
                  <th className="px-4 py-3 font-bold">Piezas</th>
                  <th className="px-4 py-3 font-bold">Vistas</th>
                  <th className="px-4 py-3 font-bold">vs. {prevTitleShort}</th>
                  <th className="px-4 py-3 font-bold">Interacciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DEDEDE]">
                {data.territoryRanking.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-[#53677E]">
                      Sin territorios asignados aún en {currTitle}.
                    </td>
                  </tr>
                ) : (
                  data.territoryRanking.map((t: any) => (
                    <tr key={t.territory} className="odd:bg-white even:bg-[#EFF4FA]">
                      <td className="px-4 py-2.5 font-bold text-[#092D63]">{t.territory}</td>
                      <td className="px-4 py-2.5 tabular-nums">{t.pieces}</td>
                      <td className="px-4 py-2.5 tabular-nums">{formatIntEs(t.views)}</td>
                      <td className="px-4 py-2.5 tabular-nums text-xs font-semibold text-[#53677E]">
                        {!data.comparison?.hasPrevIgData
                          ? 'Sin base previa'
                          : t.viewsDeltaPct !== null
                            ? formatPctEs(t.viewsDeltaPct, 1, true)
                            : 'Sin piezas previas'}
                      </td>
                      <td className="px-4 py-2.5 tabular-nums">{formatIntEs(t.interactions)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <InsightStrip text="Cada pieza debe evaluarse según su territorio y KPI objetivo (alcance, guardados, compartidos o comentarios)." />
        </section>
      </div>

      {/* CRONOPOST + INVERSIÓN EN PAUTA POST-GRID */}
      <section className="border-t border-slate-200 pt-8">
        <ReportSectionHeader
          eyebrow="FIDEOS SUMESA / CRONOPOST & PAUTA"
          title={`Grilla editorial (Cronopost) e inversión en pauta · ${currTitle}`}
          subtitle="Vincula cada fila del Cronopost con Meta, calcula el resultado frente al KPI principal y registra inversión en pauta cuando un post haya sido promocionado."
          rightSlot={
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  void downloadExportFile(
                    api.exportCsvUrl('cronopost', monthKey),
                    `sumesa_cronopost_${monthKey}.csv`
                  )
                }
                className="inline-flex items-center gap-1.5 rounded border border-[#123D80]/40 bg-white px-3 py-1.5 text-xs font-semibold text-[#123D80] hover:bg-[#EFF4FA]"
              >
                <Download className="h-3.5 w-3.5" /> CSV Cronopost
              </button>
              <button
                type="button"
                disabled={isMonthLocked}
                title={isMonthLocked ? 'Mes cerrado: reabre para agregar filas' : undefined}
                onClick={openCreateCrono}
                className="inline-flex items-center gap-1.5 rounded bg-[#123D80] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#092D63] disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" /> {isMonthLocked ? 'Cronopost bloqueado' : 'Agregar fila Cronopost'}
              </button>
              <select
                value={filterTerritory}
                onChange={(e) => setFilterTerritory(e.target.value)}
                className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
              >
                <option value="ALL">Todos los territorios</option>
                {territories.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <select
                value={filterSku}
                onChange={(e) => setFilterSku(e.target.value)}
                className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
              >
                <option value="ALL">Todos los productos / SKU</option>
                {skus.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          }
        />

        <div className="sumesa-card overflow-x-auto border border-[#DEDEDE]">
          <table className="w-full min-w-[980px] text-left text-xs">
            <thead className="bg-[#123D80] text-white">
              <tr>
                <th className="px-3 py-3 font-bold">Fecha / Semana</th>
                <th className="px-3 py-3 font-bold">Territorio & Rol</th>
                <th className="px-3 py-3 font-bold">Personaje</th>
                <th className="px-3 py-3 font-bold">Formato & SKU</th>
                <th className="px-3 py-3 font-bold">Contenido / Tema</th>
                <th className="px-3 py-3 font-bold">KPI Principal</th>
                <th className="px-3 py-3 font-bold">Resultado Real</th>
                <th className="px-3 py-3 font-bold">Pauta / Boost</th>
                <th className="px-3 py-3 font-bold">Vínculo Meta</th>
                <th className="px-3 py-3 font-bold text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DEDEDE]">
              {filteredCronopost.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-sm text-[#53677E]">
                    No hay filas del Cronopost cargadas para este mes. Usa "Agregar fila Cronopost" o importa el Excel/CSV en Meta API & Backfill.
                  </td>
                </tr>
              ) : (
                filteredCronopost.map((row: any) => {
                  const evalTone =
                    row.kpiEvaluation?.status === 'met'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : row.kpiEvaluation?.status === 'partial'
                        ? 'bg-[#FFF2C6] text-[#092D63] border-[#F4D87A]'
                        : row.kpiEvaluation?.status === 'missed'
                          ? 'bg-rose-50 text-rose-800 border-rose-200'
                          : 'bg-slate-50 text-slate-600 border-slate-200';

                  return (
                    <tr key={row.id} className="odd:bg-white even:bg-[#EFF4FA] align-top">
                      <td className="px-3 py-3 whitespace-nowrap">
                        <div className="font-bold text-[#092D63]">{row.plannedDateLabel || 'S/D'}</div>
                        <div className="text-[11px] text-[#53677E]">{row.weekRange || ''}</div>
                        <span className="mt-1 inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                          {row.editorialStatus || 'Sin estado'}
                        </span>
                      </td>
                      <td className="px-3 py-3 max-w-[170px]">
                        <div className="font-bold text-[#123D80]">{row.territory}</div>
                        <div className="text-[11px] text-[#53677E] mt-0.5">{row.role}</div>
                      </td>
                      <td className="px-3 py-3 font-semibold text-[#092D63]">
                        {row.creator?.displayName || row.personajeRaw}
                      </td>
                      <td className="px-3 py-3 max-w-[160px]">
                        <div className="font-semibold text-rose-700">{row.formatPlanned}</div>
                        <div className="text-[11px] text-slate-700 mt-0.5">{row.productSku}</div>
                      </td>
                      <td className="px-3 py-3 max-w-[210px]">
                        <div className="font-bold text-slate-900">{row.contentTopic}</div>
                        {row.ctaSuggested && (
                          <div className="mt-1 text-[11px] text-[#53677E]">CTA: {row.ctaSuggested}</div>
                        )}
                      </td>
                      <td className="px-3 py-3 max-w-[170px] bg-[#FFF8E1]/60 font-medium text-slate-800">
                        {row.kpiPrincipal || '—'}
                      </td>
                      <td className="px-3 py-3 max-w-[180px]">
                        <span className={`inline-block rounded border px-2 py-1 text-[11px] font-semibold ${evalTone}`}>
                          {row.kpiEvaluation?.summary}
                        </span>
                        {row.manualResult && (
                          <div className="mt-1 text-[11px] text-[#092D63]">
                            <strong>Nota:</strong> {row.manualResult}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        {row.totalBoostUsd > 0 ? (
                          <div className="space-y-1">
                            <span className="inline-flex items-center gap-1 rounded bg-[#FFF2C6] border border-[#F4D87A] px-2 py-0.5 font-bold text-[#092D63]">
                              <DollarSign className="h-3 w-3" /> {row.totalBoostUsd.toFixed(2)} USD
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setAdModalTarget({
                                  title: row.contentTopic,
                                  contentItemId: row.contentItemId ?? null,
                                  cronopostEntryId: row.id,
                                  platform: 'instagram',
                                  existingAds: row.adInvestments ?? []
                                })
                              }
                              className="block text-[11px] font-semibold text-[#123D80] underline"
                            >
                              Ver / agregar detalle
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={isMonthLocked}
                            onClick={() =>
                              setAdModalTarget({
                                title: row.contentTopic,
                                contentItemId: row.contentItemId ?? null,
                                cronopostEntryId: row.id,
                                platform: 'instagram',
                                existingAds: row.adInvestments ?? []
                              })
                            }
                            className="inline-flex items-center gap-1 rounded border border-[#123D80]/40 bg-white px-2 py-1 text-[11px] font-semibold text-[#123D80] hover:bg-[#EFF4FA] disabled:opacity-50"
                          >
                            <Plus className="h-3 w-3" /> Registrar pauta
                          </button>
                        )}
                      </td>
                      <td className="px-3 py-3 min-w-[170px]">
                        <div className="flex items-center gap-1">
                          <Link2 className="h-3.5 w-3.5 text-[#53677E] shrink-0" />
                          <select
                            disabled={isMonthLocked}
                            value={row.contentItemId || ''}
                            onChange={(e) => handleLinkCronopost(row.id, e.target.value)}
                            className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-[11px] disabled:bg-slate-100"
                          >
                            <option value="">Sin vincular</option>
                            {data.items.map((it: any) => (
                              <option key={it.id} value={it.id}>
                                [{it.platform.toUpperCase()}] {it.titleOrTopic || it.externalMediaId}
                              </option>
                            ))}
                          </select>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isMonthLocked}
                            onClick={() => openEditCrono(row)}
                            className="rounded p-1 text-[#123D80] hover:bg-blue-100 disabled:opacity-40"
                            title={isMonthLocked ? 'Mes cerrado' : 'Editar fila del Cronopost'}
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={isMonthLocked}
                            onClick={() => handleDeleteCrono(row)}
                            className="rounded p-1 text-rose-600 hover:bg-rose-50 disabled:opacity-40"
                            title={isMonthLocked ? 'Mes cerrado' : 'Eliminar fila del Cronopost'}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Piezas importadas con asignación rápida */}
      <section className="border-t border-slate-200 pt-8">
        <ReportSectionHeader
          eyebrow="FIDEOS SUMESA / PIEZAS EXTRAÍDAS"
          title="Detalle completo de publicaciones del mes"
          subtitle="Asigna creador o registra inversión en pauta directamente sobre cualquier publicación de Instagram o Facebook."
          showMiniGoldBar={false}
          rightSlot={
            <button
              type="button"
              onClick={() =>
                void downloadExportFile(
                  api.exportCsvUrl('content', monthKey),
                  `sumesa_piezas_creadores_${monthKey}.csv`
                )
              }
              className="inline-flex items-center gap-1.5 rounded border border-[#123D80] bg-white px-3 py-1.5 text-xs font-semibold text-[#123D80] hover:bg-[#EFF4FA]"
            >
              <Download className="h-3.5 w-3.5" /> CSV Piezas & Creadores
            </button>
          }
        />
        <div className="sumesa-card overflow-x-auto border border-[#DEDEDE]">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#123D80] text-white">
              <tr>
                <th className="px-3 py-3 font-bold">Red</th>
                <th className="px-3 py-3 font-bold">Fecha Meta</th>
                <th className="px-3 py-3 font-bold">Título / Pieza</th>
                <th className="px-3 py-3 font-bold">Creador</th>
                <th className="px-3 py-3 font-bold">Vistas</th>
                <th className="px-3 py-3 font-bold">Alcance</th>
                <th className="px-3 py-3 font-bold">Interacc.</th>
                <th className="px-3 py-3 font-bold">Distribución</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DEDEDE]">
              {data.items.map((it: any) => (
                <tr key={it.id} className="odd:bg-white even:bg-[#EFF4FA]">
                  <td className="px-3 py-2.5 uppercase font-bold text-[#123D80]">{it.platform}</td>
                  <td className="px-3 py-2.5 whitespace-nowrap tabular-nums">
                    {new Date(it.publishedAt).toLocaleDateString('es-EC')}
                  </td>
                  <td className="px-3 py-2.5 font-semibold text-[#092D63] max-w-[220px]">
                    {it.titleOrTopic}
                  </td>
                  <td className="px-3 py-2.5">
                    <select
                      disabled={isMonthLocked}
                      value={it.creatorId || ''}
                      onChange={(e) => handleAssignCreator(it.id, e.target.value)}
                      className="rounded border border-slate-300 bg-white px-2 py-1 text-xs disabled:bg-slate-100"
                    >
                      <option value="">Sin asignar</option>
                      {data.creators.map((c: any) => (
                        <option key={c.id} value={c.id}>
                          {c.displayName}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-3 py-2.5 tabular-nums">{formatIntEs(it.metrics?.views ?? it.metrics?.video3sViews)}</td>
                  <td className="px-3 py-2.5 tabular-nums">{formatIntEs(it.metrics?.reach)}</td>
                  <td className="px-3 py-2.5 tabular-nums">{formatIntEs(it.metrics?.interactions)}</td>
                  <td className="px-3 py-2.5">
                    <button
                      type="button"
                      disabled={isMonthLocked}
                      onClick={() =>
                        setAdModalTarget({
                          title: it.titleOrTopic,
                          contentItemId: it.id,
                          cronopostEntryId: it.cronopostEntryId ?? null,
                          platform: it.platform,
                          existingAds: it.adInvestments ?? []
                        })
                      }
                      className={`rounded px-2 py-1 text-[11px] font-semibold border disabled:opacity-50 ${
                        it.totalBoostUsd > 0
                          ? 'bg-[#FFF2C6] text-[#092D63] border-[#F4D87A]'
                          : 'bg-white text-[#53677E] border-slate-300 hover:border-[#123D80]'
                      }`}
                    >
                      {it.totalBoostUsd > 0 ? `Pauta $${it.totalBoostUsd.toFixed(2)}` : 'Orgánico (+ pauta)'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* MODAL PARA REGISTRAR INVERSIÓN DE PAUTA / BOOST POR POST */}
      {adModalTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded border border-[#DEDEDE] bg-white shadow-xl overflow-hidden">
            <div className="h-1.5 w-full bg-[#FFD02C]" />
            <div className="p-6">
              <div className="text-xs font-bold uppercase tracking-wider text-[#123D80]">
                REGISTRO DE PAUTA / INVERSIÓN EN PUBLICACIÓN
              </div>
              <h3 className="mt-1 text-lg font-bold text-[#092D63]">{adModalTarget.title}</h3>

              {adModalTarget.existingAds.length > 0 && (
                <div className="mt-4 space-y-2">
                  <div className="text-xs font-bold text-[#53677E]">Inversiones registradas:</div>
                  {adModalTarget.existingAds.map((ad: any) => (
                    <div
                      key={ad.id}
                      className="flex items-start justify-between rounded border border-[#F4D87A] bg-[#FFF8DC] px-3 py-2 text-xs"
                    >
                      <div>
                        <div className="font-bold text-[#092D63]">
                          ${Number(ad.amountUsd).toFixed(2)} {ad.currency} · {ad.platform.toUpperCase()}
                        </div>
                        <div className="text-[#53677E]">
                          {ad.objective || 'Sin objetivo'} {ad.audienceNote ? `· ${ad.audienceNote}` : ''}
                        </div>
                        {ad.details && <div className="mt-0.5 text-slate-700">{ad.details}</div>}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteAd(ad.id)}
                        className="text-rose-600 hover:text-rose-800 p-1"
                        title="Eliminar registro"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <form onSubmit={handleAddAd} className="mt-4 space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-xs font-semibold text-[#123D80]">
                    Plataforma pautada
                    <select
                      value={adForm.platform}
                      onChange={(e) => setAdForm({ ...adForm, platform: e.target.value })}
                      className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                    >
                      <option value="instagram">Instagram</option>
                      <option value="facebook">Facebook</option>
                      <option value="both">Ambas</option>
                    </select>
                  </label>
                  <label className="block text-xs font-semibold text-[#123D80]">
                    Monto invertido (USD) *
                    <input
                      type="number"
                      step="0.01"
                      required
                      value={adForm.amountUsd}
                      onChange={(e) => setAdForm({ ...adForm, amountUsd: e.target.value })}
                      className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                      placeholder="Ej. 25.00"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-xs font-semibold text-[#123D80]">
                    Fecha inicio
                    <input
                      type="date"
                      value={adForm.startDate}
                      onChange={(e) => setAdForm({ ...adForm, startDate: e.target.value })}
                      className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                    />
                  </label>
                  <label className="block text-xs font-semibold text-[#123D80]">
                    Fecha fin
                    <input
                      type="date"
                      value={adForm.endDate}
                      onChange={(e) => setAdForm({ ...adForm, endDate: e.target.value })}
                      className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-xs font-semibold text-[#123D80]">
                    Objetivo de pauta
                    <input
                      type="text"
                      value={adForm.objective}
                      onChange={(e) => setAdForm({ ...adForm, objective: e.target.value })}
                      className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                    />
                  </label>
                  <label className="block text-xs font-semibold text-[#123D80]">
                    Segmentación / Audiencia
                    <input
                      type="text"
                      value={adForm.audienceNote}
                      onChange={(e) => setAdForm({ ...adForm, audienceNote: e.target.value })}
                      className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                      placeholder="Ej. Ecuador 25-54 años"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-xs font-semibold text-[#123D80]">
                    Vistas atribuídas a pauta (opc.)
                    <input
                      type="number"
                      value={adForm.paidViews}
                      onChange={(e) => setAdForm({ ...adForm, paidViews: e.target.value })}
                      className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                    />
                  </label>
                  <label className="block text-xs font-semibold text-[#123D80]">
                    Alcance pagado (opc.)
                    <input
                      type="number"
                      value={adForm.paidReach}
                      onChange={(e) => setAdForm({ ...adForm, paidReach: e.target.value })}
                      className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                    />
                  </label>
                </div>

                <label className="block text-xs font-semibold text-[#123D80]">
                  Otros detalles / observaciones
                  <textarea
                    rows={2}
                    value={adForm.details}
                    onChange={(e) => setAdForm({ ...adForm, details: e.target.value })}
                    className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                    placeholder="Motivo del impulso, resultados o notas de campaña..."
                  />
                </label>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setAdModalTarget(null)}
                    className="rounded border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                  >
                    Cerrar
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="rounded bg-[#123D80] px-4 py-2 text-xs font-semibold text-white hover:bg-[#092D63]"
                  >
                    {saving ? 'Guardando...' : 'Guardar inversión'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* MODAL PARA AGREGAR / EDITAR FILA DEL CRONOPOST */}
      {cronoModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded border border-[#DEDEDE] bg-white shadow-xl">
            <div className="h-1.5 w-full bg-[#FFD02C]" />
            <div className="p-6">
              <div className="text-xs font-bold uppercase tracking-wider text-[#123D80]">
                CRONOPOST · DATOS EXTERNOS EDITABLES
              </div>
              <h3 className="mt-1 text-lg font-bold text-[#092D63]">
                {cronoModal.mode === 'create' ? 'Agregar nueva fila al Cronopost' : 'Editar fila del Cronopost'}
              </h3>

              <form onSubmit={handleSaveCrono} className="mt-4 space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <label className="block text-xs font-semibold text-[#123D80]">
                    Mes (YYYY-MM) *
                    <input
                      type="month"
                      required
                      value={cronoForm.monthKey}
                      onChange={(e) => setCronoForm({ ...cronoForm, monthKey: e.target.value })}
                      className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                    />
                  </label>
                  <label className="block text-xs font-semibold text-[#123D80]">
                    Semana
                    <input
                      type="text"
                      value={cronoForm.weekRange}
                      onChange={(e) => setCronoForm({ ...cronoForm, weekRange: e.target.value })}
                      className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                      placeholder="Ej. 23-29 nov"
                    />
                  </label>
                  <label className="block text-xs font-semibold text-[#123D80]">
                    Fecha publicación planeada
                    <input
                      type="text"
                      value={cronoForm.plannedDateLabel}
                      onChange={(e) => setCronoForm({ ...cronoForm, plannedDateLabel: e.target.value })}
                      className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                      placeholder="Ej. 27 nov"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <label className="block text-xs font-semibold text-[#123D80]">
                    Territorio / Pilar
                    <input
                      type="text"
                      value={cronoForm.territory}
                      onChange={(e) => setCronoForm({ ...cronoForm, territory: e.target.value })}
                      className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                      placeholder="Sumesa te resuelve"
                    />
                  </label>
                  <label className="block text-xs font-semibold text-[#123D80]">
                    Personaje / Creador *
                    <input
                      type="text"
                      required
                      value={cronoForm.personajeRaw}
                      onChange={(e) => setCronoForm({ ...cronoForm, personajeRaw: e.target.value })}
                      className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                      placeholder="Marca o nombre del creador"
                    />
                  </label>
                  <label className="block text-xs font-semibold text-[#123D80]">
                    Estado
                    <input
                      type="text"
                      value={cronoForm.editorialStatus}
                      onChange={(e) => setCronoForm({ ...cronoForm, editorialStatus: e.target.value })}
                      className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                      placeholder="Publicado / Realizado"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <label className="block text-xs font-semibold text-[#123D80]">
                    Rol
                    <input
                      type="text"
                      value={cronoForm.role}
                      onChange={(e) => setCronoForm({ ...cronoForm, role: e.target.value })}
                      className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                    />
                  </label>
                  <label className="block text-xs font-semibold text-[#123D80]">
                    Formato
                    <input
                      type="text"
                      value={cronoForm.formatPlanned}
                      onChange={(e) => setCronoForm({ ...cronoForm, formatPlanned: e.target.value })}
                      className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                      placeholder="Reel receta / Carrusel"
                    />
                  </label>
                  <label className="block text-xs font-semibold text-[#123D80]">
                    Producto / SKU
                    <input
                      type="text"
                      value={cronoForm.productSku}
                      onChange={(e) => setCronoForm({ ...cronoForm, productSku: e.target.value })}
                      className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                    />
                  </label>
                </div>

                <label className="block text-xs font-semibold text-[#123D80]">
                  Contenido / Tema *
                  <input
                    type="text"
                    required
                    value={cronoForm.contentTopic}
                    onChange={(e) => setCronoForm({ ...cronoForm, contentTopic: e.target.value })}
                    className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                  />
                </label>

                <label className="block text-xs font-semibold text-[#123D80]">
                  Ejecución / Enfoque (incluye Caption)
                  <textarea
                    rows={2}
                    value={cronoForm.executionFocus}
                    onChange={(e) => setCronoForm({ ...cronoForm, executionFocus: e.target.value })}
                    className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                  />
                </label>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block text-xs font-semibold text-[#123D80]">
                    CTA Sugerido
                    <input
                      type="text"
                      value={cronoForm.ctaSuggested}
                      onChange={(e) => setCronoForm({ ...cronoForm, ctaSuggested: e.target.value })}
                      className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                    />
                  </label>
                  <label className="block text-xs font-semibold text-[#123D80]">
                    KPI Principal
                    <input
                      type="text"
                      value={cronoForm.kpiPrincipal}
                      onChange={(e) => setCronoForm({ ...cronoForm, kpiPrincipal: e.target.value })}
                      className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                      placeholder="Visualizaciones ≥3.000; guardados ≥8;"
                    />
                  </label>
                </div>

                <label className="block text-xs font-semibold text-[#123D80]">
                  Resultado / Observación manual (opcional)
                  <input
                    type="text"
                    value={cronoForm.manualResult}
                    onChange={(e) => setCronoForm({ ...cronoForm, manualResult: e.target.value })}
                    className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                  />
                </label>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setCronoModal(null)}
                    className="rounded border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="rounded bg-[#123D80] px-4 py-2 text-xs font-semibold text-white hover:bg-[#092D63]"
                  >
                    {saving ? 'Guardando...' : cronoModal.mode === 'create' ? 'Crear fila' : 'Guardar cambios'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
