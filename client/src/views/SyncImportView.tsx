import React, { useState } from 'react';
import { CheckCircle2, CloudDownload, FileSpreadsheet, KeyRound, RefreshCw, ShieldAlert, Upload } from 'lucide-react';
import { ReportSectionHeader } from '../components/ReportSectionHeader';
import { api } from '../api/client';
import { sourceBadgeLabel } from '../utils/formatters';

interface SyncImportViewProps {
  metaStatus: any;
  coverageData: any;
  monthKey: string;
  onRefreshAll: () => void;
}

export const SyncImportView: React.FC<SyncImportViewProps> = ({
  metaStatus,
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
  const [syncMode, setSyncMode] = useState<'month' | 'range'>('month');
  const [syncMonth, setSyncMonth] = useState(monthKey);
  const [rangeStart, setRangeStart] = useState(`${monthKey}-01`);
  const [rangeEnd, setRangeEnd] = useState(`${monthKey}-30`);
  const [platforms, setPlatforms] = useState<{ instagram: boolean; facebook: boolean }>({
    instagram: true,
    facebook: true
  });

  const [apiFeedback, setApiFeedback] = useState<{ type: 'ok' | 'err'; message: string; detail?: any } | null>(null);
  const [busyApi, setBusyApi] = useState(false);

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
      setApiFeedback({ type: 'ok', message: 'Configuración guardada localmente en .env (token oculto en interfaz).' });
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
        syncMode === 'month'
          ? { monthKey: syncMonth, platforms: selectedPlatforms }
          : { startDate: rangeStart, endDate: rangeEnd, platforms: selectedPlatforms }
      );
      setApiFeedback({
        type: 'ok',
        message: `Extracción completada (${res.period.startDate} al ${res.period.endDate}): ${res.metricsSynced} métricas y ${res.itemsSynced} publicaciones sincronizadas.`,
        detail: res
      });
      onRefreshAll();
    } catch (err) {
      setApiFeedback({ type: 'err', message: (err as Error).message });
    } finally {
      setBusyApi(false);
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
                Credenciales locales (.env)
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
                <input type="radio" checked={syncMode === 'month'} onChange={() => setSyncMode('month')} />
                Mes completo
              </label>
              <label className="flex items-center gap-1.5">
                <input type="radio" checked={syncMode === 'range'} onChange={() => setSyncMode('range')} />
                Rango personalizado (auto-divide bloques ≤90 días)
              </label>
            </div>

            {syncMode === 'month' ? (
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
              disabled={busyApi}
              onClick={handleExtractMeta}
              className="inline-flex items-center gap-2 rounded bg-[#FFD02C] px-4 py-2 text-xs font-bold text-[#092D63] hover:brightness-95"
            >
              {busyApi ? <RefreshCw className="h-4 w-4 animate-spin" /> : <CloudDownload className="h-4 w-4" />}
              Extraer datos de Meta API ahora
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
