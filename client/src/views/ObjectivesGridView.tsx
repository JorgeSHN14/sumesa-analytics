import React, { useState } from 'react';
import { Download, Edit3, FileSpreadsheet, Lock, Plus } from 'lucide-react';
import { ReportSectionHeader } from '../components/ReportSectionHeader';
import { InsightStrip } from '../components/InsightStrip';
import { MonthClosureCard } from '../components/MonthClosureCard';
import { api } from '../api/client';
import { downloadExportFile } from '../utils/download';
import { formatDecimalEs, formatIntEs, formatMonthTitleEs, formatPctEs } from '../utils/formatters';

interface ObjectivesGridViewProps {
  data: any;
  monthKey: string;
  onSelectMonth: (monthKey: string) => void;
  onRefresh: () => void;
}

export const ObjectivesGridView: React.FC<ObjectivesGridViewProps> = ({
  data,
  monthKey,
  onSelectMonth,
  onRefresh
}) => {
  const [editingGoal, setEditingGoal] = useState(false);
  const [goalForm, setGoalForm] = useState({
    metricKey: 'views',
    label: 'Visualizaciones',
    targetBase: '',
    targetGrowth: '',
    unit: 'count'
  });

  if (!data) return null;

  const currTitle = formatMonthTitleEs(monthKey);
  const isLocked = Boolean(data.closureDetail?.isLocked);

  const handleSaveGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.saveGoal({
      monthKey,
      platform: 'instagram',
      metricKey: goalForm.metricKey,
      label: goalForm.label,
      targetBase: Number(goalForm.targetBase),
      targetGrowth: goalForm.targetGrowth ? Number(goalForm.targetGrowth) : null,
      unit: goalForm.unit
    });
    setEditingGoal(false);
    onRefresh();
  };

  const quickOpenGoal = (g: any) => {
    setGoalForm({
      metricKey: g.metricKey,
      label: g.label,
      targetBase: String(g.targetBase),
      targetGrowth: g.targetGrowth !== null && g.targetGrowth !== undefined ? String(g.targetGrowth) : '',
      unit: g.unit
    });
    setEditingGoal(true);
  };

  return (
    <div className="space-y-10">
      <MonthClosureCard
        monthKey={monthKey}
        closureDetail={data.closureDetail}
        onUpdated={onRefresh}
      />

      {/* TABLA EXACTA DE CUMPLIMIENTO DE METAS (Captura del usuario + Slide 4) */}
      <section>
        <ReportSectionHeader
          eyebrow="FIDEOS SUMESA / OBJETIVOS"
          title={`Cumplimiento de metas de ${currTitle.split(' ')[0].toLowerCase()}`}
          subtitle="Objetivos definidos antes de publicar; resultados calculados automáticamente desde la base normalizada."
          showMiniGoldBar={false}
          rightSlot={
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  void downloadExportFile(
                    api.exportExcelUrl(monthKey, data.year),
                    `Fideos_Sumesa_Analitica_${monthKey}.xlsx`
                  )
                }
                className="inline-flex items-center gap-1.5 rounded border border-[#123D80]/40 bg-[#EFF4FA] px-3 py-1.5 text-xs font-semibold text-[#092D63] hover:bg-[#E5ECF6]"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-[#123D80]" /> Excel mes (.xlsx)
              </button>
              <button
                type="button"
                disabled={isLocked}
                title={isLocked ? 'Mes cerrado: reabre para configurar metas' : undefined}
                onClick={() => setEditingGoal((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded border border-[#123D80] px-3 py-1.5 text-xs font-semibold text-[#123D80] hover:bg-[#EFF4FA] disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" /> {isLocked ? 'Metas bloqueadas' : 'Configurar / editar meta'}
              </button>
            </div>
          }
        />

        {editingGoal && (
          <form onSubmit={handleSaveGoal} className="mb-6 rounded border border-[#123D80]/30 bg-[#EFF4FA] p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
              <label className="block text-xs font-semibold text-[#123D80]">
                KPI
                <select
                  value={goalForm.metricKey}
                  onChange={(e) => {
                    const presets: Record<string, [string, string]> = {
                      posts_count: ['Publicaciones con datos', 'count'],
                      views: ['Visualizaciones', 'count'],
                      reach: ['Alcance sumado', 'count'],
                      interactions: ['Interacciones', 'count'],
                      follows: ['Seguimientos', 'count'],
                      engagement_rate: ['Engagement / alcance', 'percent']
                    };
                    const [lbl, unit] = presets[e.target.value] || [e.target.value, 'count'];
                    setGoalForm({ ...goalForm, metricKey: e.target.value, label: lbl, unit });
                  }}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                >
                  <option value="posts_count">Publicaciones con datos</option>
                  <option value="views">Visualizaciones</option>
                  <option value="reach">Alcance sumado</option>
                  <option value="interactions">Interacciones</option>
                  <option value="follows">Seguimientos</option>
                  <option value="engagement_rate">Engagement / alcance (%)</option>
                </select>
              </label>
              <label className="block text-xs font-semibold text-[#123D80]">
                Etiqueta visible
                <input
                  type="text"
                  required
                  value={goalForm.label}
                  onChange={(e) => setGoalForm({ ...goalForm, label: e.target.value })}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                />
              </label>
              <label className="block text-xs font-semibold text-[#123D80]">
                Meta base
                <input
                  type="number"
                  step="any"
                  required
                  value={goalForm.targetBase}
                  onChange={(e) => setGoalForm({ ...goalForm, targetBase: e.target.value })}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                />
              </label>
              <label className="block text-xs font-semibold text-[#123D80]">
                Meta crecimiento (opc.)
                <input
                  type="number"
                  step="any"
                  value={goalForm.targetGrowth}
                  onChange={(e) => setGoalForm({ ...goalForm, targetGrowth: e.target.value })}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                />
              </label>
              <div className="flex items-end gap-2">
                <button
                  type="submit"
                  className="w-full rounded bg-[#123D80] px-4 py-2 text-xs font-semibold text-white hover:bg-[#092D63]"
                >
                  Guardar meta
                </button>
              </div>
            </div>
          </form>
        )}

        <div className="sumesa-card overflow-hidden border border-[#DEDEDE]">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#123D80] text-white">
              <tr>
                <th className="px-5 py-3.5 font-bold">Indicador</th>
                <th className="px-5 py-3.5 font-bold">Meta</th>
                <th className="px-5 py-3.5 font-bold">Real</th>
                <th className="px-5 py-3.5 font-bold">Cumplimiento</th>
                <th className="px-5 py-3.5 font-bold text-right">Editar</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DEDEDE]">
              {data.goalsTable.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-6 text-center text-[#53677E]">
                    No hay metas configuradas para {currTitle}. Usa "Configurar / editar meta" para añadirlas.
                  </td>
                </tr>
              ) : (
                data.goalsTable.map((g: any) => (
                  <tr key={g.id} className="odd:bg-white even:bg-[#EFF4FA]">
                    <td className="px-5 py-3.5 font-bold text-[#092D63]">{g.label}</td>
                    <td className="px-5 py-3.5 tabular-nums">
                      {g.unit === 'percent' ? `${formatDecimalEs(g.targetBase, 0)}%` : formatIntEs(g.targetBase)}
                      {g.targetGrowth ? (
                        <span className="ml-2 text-xs text-[#53677E]">
                          (crec. {formatIntEs(g.targetGrowth)})
                        </span>
                      ) : null}
                    </td>
                    <td className="px-5 py-3.5 tabular-nums font-semibold">
                      {g.unit === 'percent' ? formatPctEs(g.actual, 2) : formatIntEs(g.actual)}
                    </td>
                    <td className="px-5 py-3.5 tabular-nums font-bold text-[#092D63]">
                      {g.compliancePct !== null ? formatPctEs(g.compliancePct, 1) : 'S/D'}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <button
                        type="button"
                        disabled={isLocked}
                        title={isLocked ? 'Mes cerrado: reabre para editar' : undefined}
                        onClick={() => quickOpenGoal(g)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#123D80] hover:underline disabled:opacity-40"
                      >
                        <Edit3 className="h-3.5 w-3.5" /> Editar
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <InsightStrip
          text="Metas configurables mes a mes: los valores reales y porcentajes de cumplimiento se actualizan automáticamente tras cada sincronización o carga CSV."
          sourceFooter={`Fuente: Meta Business Suite / API | Instagram, ${currTitle.toLowerCase()}`}
          pageNumber="04"
        />
      </section>

      {/* GRID ANUAL MES A MES (Ene - Dic) */}
      <section className="border-t border-slate-200 pt-8">
        <ReportSectionHeader
          eyebrow="FIDEOS SUMESA / GRID ANUAL"
          title={`Grid mensual de indicadores · ${data.year}`}
          subtitle="Explora la evolución mes por mes (haz clic en cualquier columna mensual para ver el detalle de ese mes). Celdas sin datos se mantienen en S/D."
          showMiniGoldBar={false}
          rightSlot={
            <button
              type="button"
              onClick={() =>
                void downloadExportFile(
                  api.exportCsvUrl('annual_grid', monthKey, data.year),
                  `sumesa_grid_anual_${data.year}.csv`
                )
              }
              className="inline-flex items-center gap-1.5 rounded border border-[#123D80] bg-white px-3 py-1.5 text-xs font-semibold text-[#123D80] hover:bg-[#EFF4FA]"
            >
              <Download className="h-3.5 w-3.5" /> CSV Grid Anual ({data.year})
            </button>
          }
        />

        <div className="sumesa-card overflow-x-auto border border-[#DEDEDE]">
          <table className="w-full min-w-[960px] text-left text-xs">
            <thead className="bg-[#123D80] text-white">
              <tr>
                <th className="px-4 py-3 font-bold sticky left-0 bg-[#123D80]">KPI / Ámbito</th>
                {['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'].map((m, i) => {
                  const mKey = `${data.year}-${String(i + 1).padStart(2, '0')}`;
                  const active = mKey === monthKey;
                  const closed = Boolean(data.closuresByMonth?.[mKey]?.isLocked);
                  return (
                    <th key={m} className="px-2.5 py-3 text-right font-bold">
                      <button
                        type="button"
                        onClick={() => onSelectMonth(mKey)}
                        title={closed ? 'Mes cerrado en expediente' : 'Mes abierto'}
                        className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 ${
                          active ? 'bg-[#FFD02C] text-[#092D63]' : 'hover:underline'
                        }`}
                      >
                        {closed && <Lock className="h-2.5 w-2.5" />}
                        {m}
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DEDEDE]">
              {data.annualGrid.map((row: any) => (
                <tr key={row.id} className="odd:bg-white even:bg-[#EFF4FA]">
                  <td className="px-4 py-2.5 font-bold text-[#092D63] whitespace-nowrap sticky left-0 bg-inherit">
                    {row.label}
                  </td>
                  {row.cells.map((cell: any) => {
                    const active = cell.monthKey === monthKey;
                    const isMissing = cell.value === null || cell.dataStatus === 'no_data';
                    return (
                      <td
                        key={cell.monthKey}
                        onClick={() => onSelectMonth(cell.monthKey)}
                        className={`cursor-pointer px-2.5 py-2.5 text-right tabular-nums ${
                          active ? 'bg-[#FFF2C6] font-bold text-[#092D63]' : ''
                        } ${isMissing ? 'text-[#53677E]' : 'text-slate-900'}`}
                        title={`Fuente: ${cell.sourceSystem || 'S/D'}`}
                      >
                        {isMissing ? 'S/D' : formatIntEs(cell.value)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
