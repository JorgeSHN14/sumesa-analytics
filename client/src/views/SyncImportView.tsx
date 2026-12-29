import React, { useEffect, useState } from 'react';
import { CheckCircle2, CloudDownload, Download, FileSpreadsheet, KeyRound, Lock, RefreshCw, ShieldAlert, Upload } from 'lucide-react';
import { ReportSectionHeader } from '../components/ReportSectionHeader';
import { SyncSchedulerPanel } from '../components/SyncSchedulerPanel';
import { MetricConflictPanel } from '../components/MetricConflictPanel';
import { api } from '../api/client';
import { downloadExportFile } from '../utils/download';
import { formatMonthTitleEs, sourceBadgeLabel } from '../utils/formatters';

interface SyncImportViewProps {
  metaStatus: any;
  schedulerStatus?: any;
  coverageData: any;
  monthKey: string;
  onRefreshAll: () => void;
}

export const SyncImportView: React.FC<SyncImportViewProps> = ({
  metaStatus,
  schedulerStatus,
  coverageData,
  monthKey,
  onRefreshAll
}) => {
  const [configForm, setConfigForm] = useState({
    graphVersion: metaStatus?.graphVersion || 'v22.0',
    pageId: metaStatus?.pageId || '',
    igAccountId: metaStatus?.igAccountId || '',
    accessToken: ''
  });
  const [syncMode, setSyncMode] = useState<'snapshots_only' | 'month' | 'range'>('snapshots_only');
  const [syncMonth, setSyncMonth] = useState(monthKey);
  const [rangeStart, setRangeStart] = useState(`${monthKey}-01`);
  const [rangeEnd, setRangeEnd] = useState(`${monthKey}-30`);
  const [platforms, setPlatforms] = useState<{ instagram: boolean; facebook: boolean }>({
    instagram: true,
    facebook: true
  });

  const [apiFeedback, setApiFeedback] = useState<{ type: 'ok' | 'err'; message: string; detail?: any } | null>(null);
  const [busyApi, setBusyApi] = useState(false);
  const [conflicts, setConflicts] = useState<any[]>([]);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);

  const loadConflicts = async () => {
    try {
      const res = await api.getConflicts('all');
      setConflicts(res.conflicts || []);
    } catch {
      // Ignorar si aún no responde
    }
  };

  useEffect(() => {
    loadConflicts();
  }, [schedulerStatus?.pendingConflictsCount, schedulerStatus?.latestRunForOpDate?.id]);

  // Sondeo mientras haya una corrida en ejecución en segundo plano (evita timeouts HTTP en Railway/Render)
  useEffect(() => {
    const currentRunningId = activeRunId || schedulerStatus?.activeRun?.id || null;
    if (!currentRunningId) return;

    const timer = setInterval(async () => {
      try {
        const res = await api.getRunLogs(currentRunningId);
        if (res.run && res.run.status !== 'running') {
          setActiveRunId(null);
          setBusyApi(false);
          setApiFeedback({
            type: res.run.status === 'failed' ? 'err' : 'ok',
            message: res.run.summaryMessage || `Extracción finalizada con estado ${res.run.status}.`
          });
          await loadConflicts();
          onRefreshAll();
        }
      } catch {
        // Seguir reintentando sondeo
      }
    }, 2500);

    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRunId, schedulerStatus?.activeRun?.id]);

  // CSV Importer state
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [csvPlatform, setCsvPlatform] = useState<'auto' | 'instagram' | 'facebook'>('auto');
  const [csvPreview, setCsvPreview] = useState<any>(null);
  const [allowDup, setAllowDup] = useState(false);
  const [csvMsg, setCsvMsg] = useState<string | null>(null);
  const [busyCsv, setBusyCsv] = useState(false);

  // Cronopost Importer state
  const [cronoFile, setCronoFile] = useState<File | null>(null);
  const [cronoDefaultYear, setCronoDefaultYear] = useState('2026');
  const [cronoDefaultMonth, setCronoDefaultMonth] = useState('');
  const [cronoPreview, setCronoPreview] = useState<any>(null);
  const [cronoMsg, setCronoMsg] = useState<string | null>(null);
  const [busyCrono, setBusyCrono] = useState(false);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyApi(true);
    setApiFeedback(null);
    try {
      await api.saveMetaConfig(configForm);
      setConfigForm((prev) => ({ ...prev, accessToken: '' }));
      setApiFeedback({ type: 'ok', message: 'Credenciales Meta guardadas en la base de datos (y ocultas en interfaz).' });
      onRefreshAll();
    } catch (err) {
      setApiFeedback({ type: 'err', message: (err as Error).message });
    } finally {
      setBusyApi(false);
    }
  };

  const handleTestMeta = async () => {
    setBusyApi(true);
    setApiFeedback(null);
    try {
      const res = await api.testMetaConnection();
      setApiFeedback({
        type: 'ok',
        message: `Conexión exitosa (${res.graphVersion}). Páginas encontradas: ${res.pagesFound.length}.`,
        detail: res
      });
      onRefreshAll();
    } catch (err) {
      setApiFeedback({ type: 'err', message: (err as Error).message });
    } finally {
      setBusyApi(false);
    }
  };

  const handleExtractMeta = async () => {
    setBusyApi(true);
    setApiFeedback(null);
    try {
      const selectedPlatforms: Array<'instagram' | 'facebook'> = [];
      if (platforms.instagram) selectedPlatforms.push('instagram');
      if (platforms.facebook) selectedPlatforms.push('facebook');

      const res = await api.extractFromMeta(
        syncMode === 'snapshots_only'
          ? { mode: 'snapshots_only', platforms: selectedPlatforms }
          : syncMode === 'month'
            ? { mode: 'custom_range', monthKey: syncMonth, platforms: selectedPlatforms }
            : { mode: 'custom_range', startDate: rangeStart, endDate: rangeEnd, platforms: selectedPlatforms }
      );
      if (res.run?.id) {
        setActiveRunId(res.run.id);
        setApiFeedback({
          type: 'ok',
          message: `Extracción iniciada en segundo plano para fecha operativa ${res.run.operationalDate} (${res.run.periodStart} al ${res.run.periodEnd}).`
        });
      } else {
        setBusyApi(false);
        onRefreshAll();
      }
    } catch (err) {
      setBusyApi(false);
      setApiFeedback({ type: 'err', message: (err as Error).message });
    }
  };

  const handleCsvAction = async (mode: 'preview' | 'commit') => {
    if (!csvFile) return;
    setBusyCsv(true);
    setCsvMsg(null);
    try {
      const fd = new FormData();
      fd.append('file', csvFile);
      fd.append('platform', csvPlatform);
      fd.append('mode', mode);
      fd.append('allowDuplicate', String(allowDup));
      const res = await api.uploadCsv(fd);
      if (mode === 'preview') {
        setCsvPreview(res);
      } else {
        setCsvPreview(null);
        setCsvFile(null);
        setCsvMsg(`CSV importado correctamente: ${res.itemsUpserted} piezas y ${res.metricsUpserted} métricas mensuales (meses: ${res.monthsAffected.join(', ')}).`);
        onRefreshAll();
      }
    } catch (err) {
      setCsvMsg(`Error: ${(err as Error).message}`);
    } finally {
      setBusyCsv(false);
    }
  };

  const handleCronoAction = async (mode: 'preview' | 'commit') => {
    if (!cronoFile) return;
    setBusyCrono(true);
    setCronoMsg(null);
    try {
      const fd = new FormData();
      fd.append('file', cronoFile);
      fd.append('mode', mode);
      fd.append('defaultYear', cronoDefaultYear || '2026');
      if (cronoDefaultMonth) fd.append('defaultMonthKey', cronoDefaultMonth);
      const res = await api.uploadCronopost(fd);
      if (mode === 'preview') {
        setCronoPreview(res);
      } else {
        setCronoPreview(null);
        setCronoFile(null);
        const monthsTxt = res.monthBreakdown ? Object.entries(res.monthBreakdown).map(([k, v]) => `${k}: ${v}`).join(', ') : '';
        setCronoMsg(
          `Cronopost procesado (${monthsTxt}): ${res.created} filas nuevas, ${res.updated} actualizadas y ${res.autoMatched} vinculadas automáticamente.`
        );
        onRefreshAll();
      }
    } catch (err) {
      setCronoMsg(`Error: ${(err as Error).message}`);
    } finally {
      setBusyCrono(false);
    }
  };

  return (
    <div className="space-y-10">
      <MetricConflictPanel
        conflicts={conflicts}
        onResolved={async () => {
          await loadConflicts();
          onRefreshAll();
        }}
      />

      {/* BLOQUE 1: CONEXIÓN META GRAPH API + EXTRACCIÓN */}
      <section className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        <div className="lg:col-span-6 space-y-5">
          <ReportSectionHeader
            eyebrow="FIDEOS SUMESA / META GRAPH API"
            title="Configuración y extracción en vivo"
            subtitle="Conecta tu app de Meta for Developers y extrae datos mes a mes o en un rango a demanda."
            showMiniGoldBar={false}
          />

          <form onSubmit={handleSaveConfig} className="sumesa-card border border-[#DEDEDE] bg-[#EFF4FA] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-[#092D63]">
                <KeyRound className="h-4 w-4 text-[#123D80]" />
                Credenciales Meta (guardadas en base de datos)
              </div>
              <span
                className={`rounded px-2 py-0.5 text-[11px] font-bold ${
                  metaStatus?.hasToken ? 'bg-emerald-100 text-emerald-800' : 'bg-[#FFF2C6] text-[#092D63]'
                }`}
              >
                {metaStatus?.hasToken ? `Token configurado (${metaStatus.tokenHint})` : 'Token pendiente'}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="block text-xs font-semibold text-[#123D80]">
                Versión Graph API
                <input
                  type="text"
                  value={configForm.graphVersion}
                  onChange={(e) => setConfigForm({ ...configForm, graphVersion: e.target.value })}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                />
              </label>
              <label className="block text-xs font-semibold text-[#123D80]">
                Facebook Page ID
                <input
                  type="text"
                  value={configForm.pageId}
                  onChange={(e) => setConfigForm({ ...configForm, pageId: e.target.value })}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                  placeholder="Ej. 1029384756"
                />
              </label>
              <label className="block text-xs font-semibold text-[#123D80]">
                IG Business ID
                <input
                  type="text"
                  value={configForm.igAccountId}
                  onChange={(e) => setConfigForm({ ...configForm, igAccountId: e.target.value })}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                  placeholder="Ej. 1784140..."
                />
              </label>
            </div>

            <label className="block text-xs font-semibold text-[#123D80]">
              Access Token (Usuario del Sistema o Long-Lived Token)
              <input
                type="password"
                value={configForm.accessToken}
                onChange={(e) => setConfigForm({ ...configForm, accessToken: e.target.value })}
                className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                placeholder={metaStatus?.hasToken ? 'Dejar vacío para conservar el actual' : 'Pega aquí el token generado en Meta Business'}
              />
            </label>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="submit"
                disabled={busyApi}
                className="rounded bg-[#123D80] px-4 py-2 text-xs font-semibold text-white hover:bg-[#092D63]"
              >
                Guardar configuración
              </button>
              <button
                type="button"
                disabled={busyApi}
                onClick={handleTestMeta}
                className="inline-flex items-center gap-1.5 rounded border border-[#123D80] bg-white px-3 py-2 text-xs font-semibold text-[#123D80] hover:bg-slate-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" /> Probar conexión y descubrir IDs
              </button>
            </div>
          </form>

          {/* EXTRACCIÓN MES A MES O A DEMANDA */}
          <div className="sumesa-card border border-[#DEDEDE] bg-white p-5 space-y-4">
            <div className="text-sm font-bold text-[#092D63]">Extracción mes a mes o a demanda</div>
            <div className="flex flex-wrap gap-4 text-xs font-semibold text-[#123D80]">
              <label className="flex items-center gap-1.5">
                <input type="radio" checked={syncMode === 'snapshots_only'} onChange={() => setSyncMode('snapshots_only')} />
                Snapshots de hoy ({schedulerStatus?.operationalDate || 'día vigente'}) — Demografía + Ciudades + Seguidores
              </label>
              <label className="flex items-center gap-1.5">
                <input type="radio" checked={syncMode === 'month'} onChange={() => setSyncMode('month')} />
                Mes completo (todas las métricas y piezas)
              </label>
              <label className="flex items-center gap-1.5">
                <input type="radio" checked={syncMode === 'range'} onChange={() => setSyncMode('range')} />
                Rango personalizado (auto-divide ≤90 días)
              </label>
            </div>

            {syncMode === 'snapshots_only' ? (
              <div className="rounded bg-[#EFF4FA] px-3 py-2 text-xs text-[#092D63]">
                Captura rápida solo de datos sin histórico por fechas (edad, género, países, ciudades y seguidores al cierre) bajo la fecha operativa{' '}
                <strong>{schedulerStatus?.operationalDate || 'vigente'}</strong>
                {schedulerStatus?.isBeforeCutoff ? ' (hasta 02:00 AM se guarda en el día previo).' : '.'}
              </div>
            ) : syncMode === 'month' ? (
              <input
                type="month"
                value={syncMonth}
                onChange={(e) => setSyncMonth(e.target.value)}
                className="rounded border border-slate-300 px-3 py-1.5 text-sm"
              />
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <input type="date" value={rangeStart} onChange={(e) => setRangeStart(e.target.value)} className="rounded border border-slate-300 px-2.5 py-1.5 text-sm" />
                <input type="date" value={rangeEnd} onChange={(e) => setRangeEnd(e.target.value)} className="rounded border border-slate-300 px-2.5 py-1.5 text-sm" />
              </div>
            )}

            <div className="flex items-center gap-4 text-xs">
              <label className="flex items-center gap-1.5 font-semibold text-[#092D63]">
                <input
                  type="checkbox"
                  checked={platforms.instagram}
                  onChange={(e) => setPlatforms({ ...platforms, instagram: e.target.checked })}
                />
                Instagram Insights
              </label>
              <label className="flex items-center gap-1.5 font-semibold text-[#092D63]">
                <input
                  type="checkbox"
                  checked={platforms.facebook}
                  onChange={(e) => setPlatforms({ ...platforms, facebook: e.target.checked })}
                />
                Facebook Page Insights
              </label>
            </div>

            <button
              type="button"
              disabled={busyApi || Boolean(schedulerStatus?.activeRun)}
              onClick={handleExtractMeta}
              className="inline-flex items-center gap-2 rounded bg-[#FFD02C] px-4 py-2 text-xs font-bold text-[#092D63] hover:brightness-95 disabled:opacity-60"
            >
              {busyApi || schedulerStatus?.activeRun ? <RefreshCw className="h-4 w-4 animate-spin" /> : <CloudDownload className="h-4 w-4" />}
              {busyApi || schedulerStatus?.activeRun ? 'Extrayendo en segundo plano...' : 'Extraer datos de Meta API ahora'}
            </button>

            {apiFeedback && (
              <div
                className={`rounded border p-3 text-xs ${
                  apiFeedback.type === 'ok'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-rose-200 bg-rose-50 text-rose-900'
                }`}
              >
                <div className="font-bold">{apiFeedback.message}</div>
                {apiFeedback.detail?.pagesFound && (
                  <pre className="mt-2 max-h-40 overflow-auto rounded bg-white/80 p-2 text-[11px]">
                    {JSON.stringify(apiFeedback.detail.pagesFound, null, 2)}
                  </pre>
                )}
                {apiFeedback.detail?.warnings?.length > 0 && (
                  <ul className="mt-2 list-disc pl-4 space-y-0.5">
                    {apiFeedback.detail.warnings.map((w: string, idx: number) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </div>

        {/* GUÍA PASO A PASO PARA OBTENER LA API */}
        <div className="lg:col-span-6">
          <div className="sumesa-card border border-[#DEDEDE] bg-white p-6">
            <div className="mb-2 h-1 w-12 bg-[#FFD02C]" />
            <div className="text-xs font-bold uppercase tracking-wider text-[#123D80]">
              GUÍA RÁPIDA · META FOR DEVELOPERS
            </div>
            <h3 className="mt-1 text-xl font-bold text-[#092D63]">Paso a paso para sacar la API de Meta</h3>
            <ol className="mt-4 space-y-3 text-xs leading-relaxed text-slate-700 list-decimal pl-4">
              <li>
                <strong>Activos vinculados:</strong> En Meta Business Suite confirma tener <em>Control Total</em> sobre la Página de Facebook de Fideos Sumesa y verifica que el Instagram profesional esté vinculado a esa Página.
              </li>
              <li>
                <strong>Crear App en Meta for Developers:</strong> Entra a <code>developers.facebook.com</code> → <em>Mis apps → Crear app</em> → tipo <strong>Negocios (Business)</strong> y vincúlala al Portafolio Comercial de Sumesa.
              </li>
              <li>
                <strong>Añadir productos y permisos:</strong> Agrega <em>Facebook Login for Business</em> e <em>Instagram</em>. Permisos clave: <code>pages_show_list</code>, <code>pages_read_engagement</code>, <code>read_insights</code>, <code>instagram_basic</code>, <code>instagram_manage_insights</code>.
              </li>
              <li>
                <strong>Generar Token de Usuario del Sistema:</strong> En <em>Configuración del negocio → Usuarios del sistema</em>, crea un usuario, asígnale la Página, la cuenta IG y tu App, y genera el token con los permisos anteriores.
              </li>
              <li>
                <strong>Descubrir IDs automáticamente:</strong> Pega el token aquí a la izquierda y pulsa <em>Probar conexión y descubrir IDs</em> para ver tu <code>Page ID</code> e <code>IG Business ID</code>.
              </li>
            </ol>
            <div className="mt-4 rounded border border-[#F4D87A] bg-[#FFF2C6] p-3 text-xs text-[#092D63]">
              <strong>Nota sobre históricos y Collabs:</strong> Meta API no siempre devuelve demografía o bajas históricas de meses pasados ni insights de reels publicados originalmente por creadores externos; por eso debes cargar primero los CSV históricos y el Cronopost abajo.
            </div>
          </div>
        </div>
      </section>

      <SyncSchedulerPanel
        metaStatus={metaStatus}
        schedulerStatus={schedulerStatus}
        onRefreshAll={onRefreshAll}
      />

      {/* BLOQUE 2: CARGA PREVIA (CSV + CRONOPOST) */}
      <section className="border-t border-slate-200 pt-8 grid grid-cols-1 gap-8 lg:grid-cols-2">
        <div className="sumesa-card border border-[#DEDEDE] bg-white p-6 space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-[#092D63]">
            <Upload className="h-4 w-4 text-[#123D80]" />
            Importar CSV históricos / Meta Business Suite (Backfill)
          </div>
          <p className="text-xs text-[#53677E]">
            Detecta automáticamente codificación UTF-8/UTF-16, fechas, archivos duplicados por SHA-256 y distingue series diarias de exportaciones por publicación.
          </p>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => {
                setCsvFile(e.target.files?.[0] || null);
                setCsvPreview(null);
              }}
              className="text-xs"
            />
            <select
              value={csvPlatform}
              onChange={(e) => setCsvPlatform(e.target.value as any)}
              className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
            >
              <option value="auto">Detectar plataforma automáticamente</option>
              <option value="instagram">Forzar Instagram</option>
              <option value="facebook">Forzar Facebook</option>
            </select>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input type="checkbox" checked={allowDup} onChange={(e) => setAllowDup(e.target.checked)} />
            Permitir reprocesar si el archivo ya fue importado antes
          </label>

          <div className="flex gap-2">
            <button
              type="button"
              disabled={!csvFile || busyCsv}
              onClick={() => handleCsvAction('preview')}
              className="rounded border border-[#123D80] px-3 py-1.5 text-xs font-semibold text-[#123D80] disabled:opacity-40"
            >
              Previsualizar CSV
            </button>
            <button
              type="button"
              disabled={!csvFile || busyCsv}
              onClick={() => handleCsvAction('commit')}
              className="rounded bg-[#123D80] px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
            >
              Importar a Base de Datos
            </button>
          </div>

          {csvPreview && (
            <div className="rounded border border-[#DEDEDE] bg-[#EFF4FA] p-3 text-xs space-y-1.5">
              <div>
                <strong>Plataforma:</strong> {csvPreview.detectedPlatform} · <strong>Tipo:</strong> {csvPreview.detectedKind} ·{' '}
                <strong>Filas:</strong> {csvPreview.rowCount}
              </div>
              <div>
                <strong>Rango detectado:</strong> {csvPreview.dateRange.start || 'S/D'} → {csvPreview.dateRange.end || 'S/D'}
              </div>
              {csvPreview.warnings?.map((w: string, i: number) => (
                <div key={i} className="text-amber-800 font-semibold">⚠ {w}</div>
              ))}
            </div>
          )}

          {csvMsg && <div className="rounded bg-slate-100 p-2.5 text-xs font-semibold text-[#092D63]">{csvMsg}</div>}
        </div>

        <div className="sumesa-card border border-[#DEDEDE] bg-white p-6 space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-[#092D63]">
            <FileSpreadsheet className="h-4 w-4 text-[#123D80]" />
            Importar Cronopost (Acumulable · Excel .xlsx o CSV)
          </div>
          <p className="text-xs text-[#53677E]">
            Soporta Excel de un mes o acumulado multi-hoja/multi-mes: identifica cada mes por su columna <code>MES</code> (sin mezclar meses), detecta duplicados dentro del mismo mes distinguiendo por fecha de publicación y actualiza registros existentes sin duplicarlos.
          </p>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <input
              type="file"
              accept=".xlsx,.csv"
              onChange={(e) => {
                setCronoFile(e.target.files?.[0] || null);
                setCronoPreview(null);
              }}
              className="text-xs sm:col-span-1"
            />
            <label className="block text-[11px] font-semibold text-[#123D80]">
              Año por defecto
              <input
                type="number"
                value={cronoDefaultYear}
                onChange={(e) => setCronoDefaultYear(e.target.value)}
                className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 text-xs text-slate-900"
              />
            </label>
            <label className="block text-[11px] font-semibold text-[#123D80]">
              Mes respaldo (si celda MES viene vacía)
              <input
                type="month"
                value={cronoDefaultMonth}
                onChange={(e) => setCronoDefaultMonth(e.target.value)}
                className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 text-xs text-slate-900"
              />
            </label>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              disabled={!cronoFile || busyCrono}
              onClick={() => handleCronoAction('preview')}
              className="rounded border border-[#123D80] px-3 py-1.5 text-xs font-semibold text-[#123D80] disabled:opacity-40"
            >
              Previsualizar Cronopost
            </button>
            <button
              type="button"
              disabled={!cronoFile || busyCrono}
              onClick={() => handleCronoAction('commit')}
              className="rounded bg-[#123D80] px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
            >
              Importar y Vincular
            </button>
          </div>

          {cronoPreview && (
            <div className="rounded border border-[#DEDEDE] bg-[#EFF4FA] p-3 text-xs space-y-1.5">
              <div>
                <strong>Filas válidas únicas:</strong> {cronoPreview.rowCount} ·{' '}
                <strong>Nuevas:</strong> {cronoPreview.willCreate} ·{' '}
                <strong>A actualizar:</strong> {cronoPreview.willUpdate}
              </div>
              {cronoPreview.monthBreakdown && (
                <div>
                  <strong>Meses detectados:</strong>{' '}
                  {Object.entries(cronoPreview.monthBreakdown)
                    .map(([m, c]) => `${m} (${c})`)
                    .join(' · ')}
                </div>
              )}
              {cronoPreview.warnings?.map((w: string, i: number) => (
                <div key={i} className="text-amber-800 font-semibold">⚠ {w}</div>
              ))}
              {cronoPreview.sample?.slice(0, 3).map((s: any, idx: number) => (
                <div key={idx} className="text-[11px] text-slate-700">
                  • [{s.monthKey}] {s.personajeRaw} — {s.territory} — {s.contentTopic} ({s.plannedDateLabel || 'sin fecha'})
                </div>
              ))}
            </div>
          )}

          {cronoMsg && <div className="rounded bg-slate-100 p-2.5 text-xs font-semibold text-[#092D63]">{cronoMsg}</div>}
        </div>
      </section>

      {/* CENTRO DE EXPORTACIÓN (EXCEL + CSV INDIVIDUALES v3) */}
      <section className="border-t border-slate-200 pt-8 space-y-4">
        <ReportSectionHeader
          eyebrow="FIDEOS SUMESA / EXPORTACIÓN DE DATOS"
          title={`Centro de descargas (Excel y CSV) · ${formatMonthTitleEs(monthKey)}`}
          subtitle="Exporta el libro Excel completo del mes (7 hojas estilizadas) o cualquiera de los CSV individuales compatibles con Meta Business Suite."
          showMiniGoldBar={false}
          rightSlot={
            <button
              type="button"
              onClick={() =>
                void downloadExportFile(
                  api.exportExcelUrl(monthKey, coverageData?.year || monthKey.slice(0, 4)),
                  `Fideos_Sumesa_Analitica_${monthKey}.xlsx`
                )
              }
              className="inline-flex items-center gap-2 rounded bg-[#092D63] px-4 py-2 text-xs font-bold text-[#FFD02C] hover:bg-[#123D80]"
            >
              <FileSpreadsheet className="h-4 w-4" />
              Descargar Libro Excel completo (.xlsx)
            </button>
          }
        />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { dataset: 'monthly_summary', label: 'Resumen Mensual (.csv)', desc: 'IG Cuenta + IG Piezas + FB + Metas' },
            { dataset: 'ig_daily', label: 'IG Diario 6 Cards (.csv)', desc: 'Visualizaciones, Alcance, Interacciones, Clics, Visitas, Seguidores' },
            { dataset: 'fb_daily', label: 'FB Diario 6 Cards (.csv)', desc: 'Visualizaciones, Espectadores, Interacciones, Clics, Visitas, Seguidores' },
            { dataset: 'content', label: 'Piezas & Creadores (.csv)', desc: 'Posts, Reels, Videos, Territorios y Pauta' },
            { dataset: 'cronopost', label: 'Cronopost + KPI (.csv)', desc: 'Grilla editorial vinculada y resultados' },
            { dataset: 'audience', label: 'Audiencia IG (.csv)', desc: 'Edades, Género, Ubicación y Snapshots' },
            { dataset: 'annual_grid', label: 'Grid Anual Ene–Dic (.csv)', desc: 'Matriz completa del año y Cierre de mes' }
          ].map((item) => (
            <button
              key={item.dataset}
              type="button"
              onClick={() =>
                void downloadExportFile(
                  api.exportCsvUrl(item.dataset as any, monthKey, coverageData?.year || monthKey.slice(0, 4)),
                  `sumesa_${item.dataset}_${item.dataset === 'annual_grid' ? coverageData?.year || monthKey.slice(0, 4) : monthKey}.csv`
                )
              }
              className="sumesa-card flex flex-col justify-between border border-[#DEDEDE] bg-[#EFF4FA]/70 px-4 py-3 text-left hover:bg-[#EFF4FA] transition-colors"
            >
              <div className="flex items-center justify-between gap-2 text-xs font-bold text-[#092D63]">
                <span>{item.label}</span>
                <Download className="h-3.5 w-3.5 text-[#123D80] shrink-0" />
              </div>
              <div className="mt-1 text-[11px] text-[#53677E]">{item.desc}</div>
            </button>
          ))}
        </div>
      </section>

      {/* BLOQUE 3: MATRIZ DE COBERTURA Y AUDITORÍA (Slide 17) */}
      {coverageData && (
        <section className="border-t border-slate-200 pt-8 space-y-6">
          <ReportSectionHeader
            eyebrow="FIDEOS SUMESA / METODOLOGÍA Y AUDITORÍA"
            title={`Matriz de cobertura ${coverageData.year} y calidad de datos`}
            subtitle="Trazabilidad por plataforma, mes, origen de datos y discrepancias registradas."
            showMiniGoldBar={false}
            rightSlot={
              <button
                type="button"
                onClick={async () => {
                  if (!window.confirm('¿Eliminar únicamente los datos iniciales de referencia del PDF (report_pdf_reference)? Usa esto cuando ya hayas cargado tus CSVs reales o sincronizado Meta API.')) return;
                  const res = await api.cleanupPdfReference();
                  setCsvMsg(`Referencia PDF limpiada: ${res.removedMetrics} métricas y ${res.removedSnapshots} snapshots de referencia eliminados.`);
                  onRefreshAll();
                }}
                className="rounded border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100"
              >
                Limpiar datos de referencia PDF
              </button>
            }
          />

          <div className="sumesa-card overflow-x-auto border border-[#DEDEDE]">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#123D80] text-white">
                <tr>
                  <th className="px-4 py-3 font-bold">Mes</th>
                  <th className="px-4 py-3 font-bold">Cierre mes</th>
                  <th className="px-4 py-3 font-bold">Instagram · Cobertura</th>
                  <th className="px-4 py-3 font-bold">Instagram · Fuentes</th>
                  <th className="px-4 py-3 font-bold">Facebook · Cobertura</th>
                  <th className="px-4 py-3 font-bold">Facebook · Fuentes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DEDEDE]">
                {coverageData.coverageMatrix.map((row: any) => (
                  <tr key={row.monthKey} className="odd:bg-white even:bg-[#EFF4FA]">
                    <td className="px-4 py-2.5 font-bold text-[#092D63]">
                      {row.label} ({row.monthKey})
                    </td>
                    <td className="px-4 py-2.5">
                      {row.closure?.isLocked ? (
                        <span className="inline-flex items-center gap-1 rounded bg-[#092D63] px-2 py-0.5 text-[10px] font-bold text-[#FFD02C]">
                          <Lock className="h-2.5 w-2.5" /> Cerrado
                        </span>
                      ) : (
                        <span className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-[#53677E]">
                          Abierto
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`rounded px-2 py-0.5 font-semibold ${
                          row.instagram.status === 'covered'
                            ? 'bg-emerald-50 text-emerald-800'
                            : row.instagram.status === 'partial'
                              ? 'bg-[#FFF2C6] text-[#092D63]'
                              : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {row.instagram.status === 'no_data' ? 'S/D' : `${row.instagram.kpisCount} KPIs (${row.instagram.status})`}
                      </span>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        {row.instagram.sources.length === 0 ? (
                          <span className="text-slate-400">S/D</span>
                        ) : (
                          row.instagram.sources.map((s: string) => {
                            const b = sourceBadgeLabel(s);
                            return (
                              <span key={s} className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${b.tone}`}>
                                {b.text}
                              </span>
                            );
                          })
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`rounded px-2 py-0.5 font-semibold ${
                          row.facebook.status === 'covered'
                            ? 'bg-emerald-50 text-emerald-800'
                            : row.facebook.status === 'partial'
                              ? 'bg-[#FFF2C6] text-[#092D63]'
                              : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {row.facebook.status === 'no_data' ? 'S/D' : `${row.facebook.kpisCount} KPIs (${row.facebook.status})`}
                      </span>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        {row.facebook.sources.length === 0 ? (
                          <span className="text-slate-400">S/D</span>
                        ) : (
                          row.facebook.sources.map((s: string) => {
                            const b = sourceBadgeLabel(s);
                            return (
                              <span key={s} className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${b.tone}`}>
                                {b.text}
                              </span>
                            );
                          })
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="sumesa-card border border-[#DEDEDE] bg-white p-5">
              <div className="flex items-center gap-2 text-sm font-bold text-[#092D63] mb-3">
                <ShieldAlert className="h-4 w-4 text-[#123D80]" />
                Discrepancias y reglas de lectura registradas
              </div>
              <div className="space-y-2">
                {coverageData.discrepancies.map((d: any) => (
                  <div key={d.id} className="rounded border border-[#F4D87A] bg-[#FFF8DC] p-3 text-xs text-[#092D63]">
                    <div className="font-bold">
                      [{d.monthKey} · {d.platform.toUpperCase()}] {d.title}
                    </div>
                    <div className="mt-1 text-slate-700">{d.description}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="sumesa-card border border-[#DEDEDE] bg-white p-5">
              <div className="text-sm font-bold text-[#092D63] mb-3">Historial reciente de extracciones / cargas</div>
              <div className="space-y-2 max-h-64 overflow-auto">
                {coverageData.recentExtractions.map((ex: any) => (
                  <div key={ex.id} className="flex items-center justify-between border-b border-slate-100 pb-2 text-xs">
                    <div>
                      <div className="font-bold text-[#123D80]">{ex.endpointOrFile}</div>
                      <div className="text-[11px] text-[#53677E]">
                        {ex.sourceType} · {ex.periodStart || '—'} → {ex.periodEnd || '—'} · sha:{ex.checksumShort}
                      </div>
                    </div>
                    <span className="rounded bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                      {ex.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
