import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3, CalendarDays, Database, FileSpreadsheet, LayoutDashboard, Lock, Share2, Target, Unlock } from 'lucide-react';
import { api } from './api/client';
import { downloadExportFile } from './utils/download';
import { OverviewView } from './views/OverviewView';
import { InstagramView } from './views/InstagramView';
import { ContentView } from './views/ContentView';
import { FacebookView } from './views/FacebookView';
import { ObjectivesGridView } from './views/ObjectivesGridView';
import { SyncImportView } from './views/SyncImportView';
import { formatMonthTitleEs } from './utils/formatters';

type TabKey = 'overview' | 'instagram' | 'content' | 'facebook' | 'objectives' | 'sync';

export function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [monthKey, setMonthKey] = useState<string>('2026-11');
  const [loading, setLoading] = useState<boolean>(true);
  const [exportingExcel, setExportingExcel] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [overview, setOverview] = useState<any>(null);
  const [instagram, setInstagram] = useState<any>(null);
  const [facebook, setFacebook] = useState<any>(null);
  const [content, setContent] = useState<any>(null);
  const [grid, setGrid] = useState<any>(null);
  const [coverage, setCoverage] = useState<any>(null);
  const [metaStatus, setMetaStatus] = useState<any>(null);
  const [schedulerStatus, setSchedulerStatus] = useState<any>(null);

  const year = monthKey.split('-')[0] || '2026';

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ov, ig, fb, ct, gr, cov, ms, sched] = await Promise.all([
        api.getOverview(monthKey),
        api.getInstagram(monthKey),
        api.getFacebook(monthKey),
        api.getContent(monthKey),
        api.getGrid(monthKey, year),
        api.getCoverage(year),
        api.getMetaStatus(),
        api.getSchedulerStatus()
      ]);
      setOverview(ov);
      setInstagram(ig);
      setFacebook(fb);
      setContent(ct);
      setGrid(gr);
      setCoverage(cov);
      setMetaStatus(ms);
      setSchedulerStatus(sched);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [monthKey, year]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const tabs: Array<{ id: TabKey; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Resumen', icon: <LayoutDashboard className="h-4 w-4" /> },
    { id: 'instagram', label: 'Instagram', icon: <BarChart3 className="h-4 w-4" /> },
    { id: 'content', label: 'Creadores, Cronopost & Pauta', icon: <Share2 className="h-4 w-4" /> },
    { id: 'facebook', label: 'Facebook', icon: <Database className="h-4 w-4" /> },
    { id: 'objectives', label: 'Objetivos & Grid Mensual', icon: <Target className="h-4 w-4" /> },
    { id: 'sync', label: 'Meta API & Backfill', icon: <CalendarDays className="h-4 w-4" /> }
  ];

  const monthOptions: string[] =
    overview?.availableMonths && overview.availableMonths.length > 0
      ? overview.availableMonths
      : [
          '2026-12', '2026-11', '2026-10', '2026-09', '2026-08', '2026-07',
          '2026-06', '2026-05', '2026-04', '2026-03', '2026-02', '2026-01'
        ];
  const pendingConflicts = schedulerStatus?.pendingConflictsCount ?? overview?.pendingConflictsCount ?? 0;
  const isMonthLocked = Boolean(overview?.closure?.isLocked);

  const handleExportMonthExcel = async () => {
    setExportingExcel(true);
    setError(null);
    try {
      await downloadExportFile(
        api.exportExcelUrl(monthKey, year),
        `Fideos_Sumesa_Analitica_${monthKey}.xlsx`
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setExportingExcel(false);
    }
  };

  return (
    <div className="min-h-screen bg-white flex flex-col">
      {/* Franja superior amarilla corporativa (exacta a PDF y captura) */}
      <div className="h-1.5 w-full bg-[#FFD02C]" />

      {/* Header principal */}
      <header className="border-b border-[#DEDEDE] bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded bg-[#092D63] font-bold text-[#FFD02C] text-sm tracking-tight">
              FS
            </div>
            <div>
              <div className="text-[11px] font-bold uppercase tracking-widest text-[#123D80]">
                FIDEOS SUMESA · ANALÍTICA DIGITAL
              </div>
              <h1 className="text-lg font-bold text-[#092D63]">
                Facebook + Instagram · Panel Estadístico
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 rounded border border-[#DEDEDE] bg-[#F8F8F8] px-3 py-1.5">
              <span className="text-xs font-bold text-[#123D80]">Mes:</span>
              <select
                value={monthKey}
                onChange={(e) => setMonthKey(e.target.value)}
                className="bg-transparent text-sm font-bold text-[#092D63] focus:outline-none"
              >
                {monthOptions.map((m) => (
                  <option key={m} value={m}>
                    {formatMonthTitleEs(m)}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => setActiveTab('objectives')}
              title="Gestionar cierre mensual en Objetivos & Grid Mensual"
              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-bold transition-colors ${
                isMonthLocked
                  ? 'border-[#092D63] bg-[#092D63] text-[#FFD02C]'
                  : 'border-slate-300 bg-white text-[#53677E] hover:bg-slate-50'
              }`}
            >
              {isMonthLocked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
              {isMonthLocked ? 'Mes cerrado' : 'Mes abierto'}
            </button>

            <button
              type="button"
              disabled={exportingExcel}
              onClick={handleExportMonthExcel}
              className="inline-flex items-center gap-1.5 rounded border border-[#123D80] bg-[#EFF4FA] px-3 py-1.5 text-xs font-bold text-[#092D63] hover:bg-[#E5ECF6] disabled:opacity-60"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#123D80]" />
              {exportingExcel ? 'Generando .xlsx...' : 'Exportar Excel (.xlsx)'}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('sync')}
              className={`rounded border px-3 py-1.5 text-xs font-bold transition-colors ${
                metaStatus?.hasToken
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                  : 'border-[#F4D87A] bg-[#FFF2C6] text-[#092D63]'
              }`}
            >
              {metaStatus?.hasToken ? 'Meta API: Configurada' : 'Meta API: Pendiente de token'}
              {pendingConflicts > 0 ? ` · ${pendingConflicts} conflicto(s)` : ''}
            </button>
          </div>
        </div>

        {/* Navegación por pestañas */}
        <nav className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 sm:px-6">
          {tabs.map((tab) => {
            const active = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 whitespace-nowrap border-b-2 px-4 py-2.5 text-xs sm:text-sm font-bold transition-colors ${
                  active
                    ? 'border-[#FFD02C] bg-[#EFF4FA] text-[#092D63]'
                    : 'border-transparent text-[#53677E] hover:text-[#092D63] hover:bg-slate-50'
                }`}
              >
                {tab.icon}
                {tab.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Contenido principal */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6">
        {error && (
          <div className="mb-6 rounded border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-800">
            Error cargando datos: {error}
          </div>
        )}

        {isMonthLocked && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-2 rounded border border-[#F4D87A] bg-[#FFF8E1] px-4 py-2.5 text-xs text-[#092D63]">
            <div className="flex items-center gap-2 font-semibold">
              <Lock className="h-4 w-4 shrink-0" />
              <span>
                <strong>{formatMonthTitleEs(monthKey)} está cerrado:</strong> sus métricas, importaciones y anotaciones editoriales están protegidas contra modificaciones.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('objectives')}
              className="font-bold text-[#123D80] underline"
            >
              Ver o reabrir expediente
            </button>
          </div>
        )}

        {loading && !overview ? (
          <div className="py-20 text-center text-sm font-semibold text-[#53677E]">
            Cargando métricas desde base local...
          </div>
        ) : (
          <>
            {activeTab === 'overview' && <OverviewView data={overview} monthKey={monthKey} />}
            {activeTab === 'instagram' && (
              <InstagramView
                data={instagram}
                monthKey={monthKey}
                isMonthLocked={isMonthLocked}
                onSelectMonth={(m) => setMonthKey(m)}
                onRefresh={loadData}
              />
            )}
            {activeTab === 'content' && (
              <ContentView data={content} monthKey={monthKey} isMonthLocked={isMonthLocked} onRefresh={loadData} />
            )}
            {activeTab === 'facebook' && (
              <FacebookView data={facebook} monthKey={monthKey} onSelectMonth={(m) => setMonthKey(m)} />
            )}
            {activeTab === 'objectives' && (
              <ObjectivesGridView
                data={grid}
                monthKey={monthKey}
                onSelectMonth={(m) => setMonthKey(m)}
                onRefresh={loadData}
              />
            )}
            {activeTab === 'sync' && (
              <SyncImportView
                metaStatus={metaStatus}
                schedulerStatus={schedulerStatus}
                coverageData={coverage}
                monthKey={monthKey}
                onRefreshAll={loadData}
              />
            )}
          </>
        )}
      </main>

      <footer className="border-t border-[#DEDEDE] bg-[#F8F8F8] py-4 text-xs text-[#53677E]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 sm:px-6">
          <span>Fideos Sumesa · Analítica Meta (Fase 1: Interfaz de Estadísticas & Conector API)</span>
          <span>Base local SQLite preparada para PostgreSQL en servidor, Roles/RBAC y Reportes PPTX/PDF</span>
        </div>
      </footer>
    </div>
  );
}

export default App;
