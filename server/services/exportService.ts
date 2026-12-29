import ExcelJS from 'exceljs';
import { prisma } from '../db';
import { getActiveBrandAndAccounts } from './accountResolver';
import { evaluatePieceKpi } from './cronopostImporter';
import { buildDailyBusinessSuiteCards, BusinessSuiteDailyCard } from './dailyCards';
import {
  calcEngagementOverReach,
  calcGoalCompliance,
  calcPctVariation,
  formatMonthShortEs,
  getMonthDateBounds,
  getPreviousMonthKey
} from './metricsEngine';

export type ExportCsvDataset =
  | 'monthly_summary'
  | 'ig_daily'
  | 'fb_daily'
  | 'content'
  | 'cronopost'
  | 'audience'
  | 'annual_grid';

type CellPrimitive = string | number | null | undefined;

interface SheetTableSpec {
  name: string;
  title: string;
  subtitle?: string;
  headers: string[];
  rows: Array<{
    cells: CellPrimitive[];
    formats?: Array<'int' | 'dec2' | 'pct' | 'usd' | 'text'>;
    isHighlight?: boolean;
  }>;
}

const EXPORT_ANNUAL_GRID_DEFS = [
  { platform: 'instagram', scope: 'posts_aggregated', metricKey: 'views', label: 'IG · Visualizaciones (piezas)' },
  { platform: 'instagram', scope: 'posts_aggregated', metricKey: 'reach', label: 'IG · Alcance sumado (piezas)' },
  { platform: 'instagram', scope: 'posts_aggregated', metricKey: 'interactions', label: 'IG · Interacciones (piezas)' },
  { platform: 'instagram', scope: 'posts_aggregated', metricKey: 'follows', label: 'IG · Seguimientos atribuidos' },
  { platform: 'instagram', scope: 'account_panel', metricKey: 'views', label: 'IG · Visualizaciones (Panel global)' },
  { platform: 'instagram', scope: 'account_panel', metricKey: 'panel_viewers', label: 'IG · Alcance único panel (≤30d)' },
  { platform: 'instagram', scope: 'account_panel', metricKey: 'followers_close', label: 'IG · Seguidores al cierre' },
  { platform: 'instagram', scope: 'account_panel', metricKey: 'net_growth', label: 'IG · Crecimiento neto' },
  { platform: 'facebook', scope: 'page_overview', metricKey: 'views', label: 'FB · Visualizaciones de página' },
  { platform: 'facebook', scope: 'page_overview', metricKey: 'daily_viewers_sum', label: 'FB · Espectadores diarios (suma)' },
  { platform: 'facebook', scope: 'page_overview', metricKey: 'profile_visits', label: 'FB · Visitas a la página' },
  { platform: 'facebook', scope: 'page_overview', metricKey: 'interactions', label: 'FB · Interacciones de página' },
  { platform: 'facebook', scope: 'page_overview', metricKey: 'link_clicks', label: 'FB · Clics en el enlace' },
  { platform: 'facebook', scope: 'page_overview', metricKey: 'follows', label: 'FB · Seguimientos registrados' },
  { platform: 'facebook', scope: 'video_3s_daily', metricKey: 'video_3s_views', label: 'FB · Reproducciones 3 s' }
] as const;

const SUMMARY_METRIC_DEFS: Array<{
  platform: 'instagram' | 'facebook';
  platformLabel: string;
  scope: string;
  scopeLabel: string;
  metricKey: string;
  label: string;
}> = [
  { platform: 'instagram', platformLabel: 'Instagram', scope: 'posts_aggregated', scopeLabel: 'Publicaciones del mes', metricKey: 'posts_count', label: 'Publicaciones con datos' },
  { platform: 'instagram', platformLabel: 'Instagram', scope: 'posts_aggregated', scopeLabel: 'Publicaciones del mes', metricKey: 'views', label: 'Visualizaciones (piezas)' },
  { platform: 'instagram', platformLabel: 'Instagram', scope: 'posts_aggregated', scopeLabel: 'Publicaciones del mes', metricKey: 'reach', label: 'Alcance sumado (piezas, no único)' },
  { platform: 'instagram', platformLabel: 'Instagram', scope: 'posts_aggregated', scopeLabel: 'Publicaciones del mes', metricKey: 'interactions', label: 'Interacciones (piezas)' },
  { platform: 'instagram', platformLabel: 'Instagram', scope: 'posts_aggregated', scopeLabel: 'Publicaciones del mes', metricKey: 'follows', label: 'Seguimientos atribuidos (piezas)' },
  { platform: 'instagram', platformLabel: 'Instagram', scope: 'account_panel', scopeLabel: 'Panel global de cuenta', metricKey: 'views', label: 'Visualizaciones globales' },
  { platform: 'instagram', platformLabel: 'Instagram', scope: 'account_panel', scopeLabel: 'Panel global de cuenta', metricKey: 'panel_viewers', label: 'Alcance único de cuenta (≤30 días)' },
  { platform: 'instagram', platformLabel: 'Instagram', scope: 'account_panel', scopeLabel: 'Panel global de cuenta', metricKey: 'interactions', label: 'Interacciones globales' },
  { platform: 'instagram', platformLabel: 'Instagram', scope: 'account_panel', scopeLabel: 'Panel global de cuenta', metricKey: 'profile_visits', label: 'Visitas al perfil' },
  { platform: 'instagram', platformLabel: 'Instagram', scope: 'account_panel', scopeLabel: 'Panel global de cuenta', metricKey: 'bio_link_taps', label: 'Clics en enlace de bio' },
  { platform: 'instagram', platformLabel: 'Instagram', scope: 'account_panel', scopeLabel: 'Panel global de cuenta', metricKey: 'followers_close', label: 'Seguidores al cierre' },
  { platform: 'instagram', platformLabel: 'Instagram', scope: 'account_panel', scopeLabel: 'Panel global de cuenta', metricKey: 'follows', label: 'Altas de seguidores (follows)' },
  { platform: 'instagram', platformLabel: 'Instagram', scope: 'account_panel', scopeLabel: 'Panel global de cuenta', metricKey: 'unfollows', label: 'Bajas de seguidores (unfollows)' },
  { platform: 'instagram', platformLabel: 'Instagram', scope: 'account_panel', scopeLabel: 'Panel global de cuenta', metricKey: 'net_growth', label: 'Crecimiento neto' },
  { platform: 'facebook', platformLabel: 'Facebook', scope: 'page_overview', scopeLabel: 'Actividad global de página', metricKey: 'views', label: 'Visualizaciones de página' },
  { platform: 'facebook', platformLabel: 'Facebook', scope: 'page_overview', scopeLabel: 'Actividad global de página', metricKey: 'daily_viewers_sum', label: 'Espectadores diarios (suma de días, no único)' },
  { platform: 'facebook', platformLabel: 'Facebook', scope: 'page_overview', scopeLabel: 'Actividad global de página', metricKey: 'interactions', label: 'Interacciones de página' },
  { platform: 'facebook', platformLabel: 'Facebook', scope: 'page_overview', scopeLabel: 'Actividad global de página', metricKey: 'link_clicks', label: 'Clics en contacto / CTA' },
  { platform: 'facebook', platformLabel: 'Facebook', scope: 'page_overview', scopeLabel: 'Actividad global de página', metricKey: 'profile_visits', label: 'Visitas a la página' },
  { platform: 'facebook', platformLabel: 'Facebook', scope: 'page_overview', scopeLabel: 'Actividad global de página', metricKey: 'follows', label: 'Seguimientos registrados (altas)' },
  { platform: 'facebook', platformLabel: 'Facebook', scope: 'page_overview', scopeLabel: 'Actividad global de página', metricKey: 'unfollows', label: 'Bajas registradas (unfollows)' },
  { platform: 'facebook', platformLabel: 'Facebook', scope: 'page_overview', scopeLabel: 'Actividad global de página', metricKey: 'net_growth', label: 'Crecimiento neto' },
  { platform: 'facebook', platformLabel: 'Facebook', scope: 'page_overview', scopeLabel: 'Actividad global de página', metricKey: 'followers_close', label: 'Seguidores al cierre' },
  { platform: 'facebook', platformLabel: 'Facebook', scope: 'video_3s_daily', scopeLabel: 'Videos 3 segundos', metricKey: 'video_3s_views', label: 'Reproducciones de 3 segundos' }
];

function sanitizeFormulaText(text: string): string {
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

function escapeCsvValue(val: CellPrimitive): string {
  if (val === null || val === undefined) return 'S/D';
  if (typeof val === 'number') {
    return Number.isFinite(val) ? String(val) : 'S/D';
  }
  const safe = sanitizeFormulaText(String(val));
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function serializeToCsv(headers: string[], rows: CellPrimitive[][]): string {
  const lines = [headers.map((h) => escapeCsvValue(h)).join(',')];
  for (const row of rows) {
    lines.push(row.map((cell) => escapeCsvValue(cell)).join(','));
  }
  // BOM UTF-8 para compatibilidad directa con Excel en español (Windows)
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

function toMetricMap(
  rows: Array<{ sourceScope: string; metricKey: string; metricValue: number | null; dataStatus: string; sourceSystem: string; notes: string | null }>
) {
  const map = new Map<string, { value: number | null; dataStatus: string; sourceSystem: string; notes: string | null }>();
  for (const r of rows) {
    map.set(`${r.sourceScope}:${r.metricKey}`, {
      value: r.metricValue,
      dataStatus: r.dataStatus,
      sourceSystem: r.sourceSystem,
      notes: r.notes
    });
  }
  return map;
}

async function loadExportBundle(monthKey: string, yearParam?: string) {
  const year = yearParam || monthKey.slice(0, 4);
  const prevMonthKey = getPreviousMonthKey(monthKey);
  const { brand, igAccount, fbAccount } = await getActiveBrandAndAccounts();
  const activeAccountIds = [igAccount?.id, fbAccount?.id].filter(Boolean) as string[];

  const [
    igCurrRows,
    igPrevRows,
    fbCurrRows,
    fbPrevRows,
    igDailyRows,
    fbDailyRows,
    items,
    cronopostRows,
    goals,
    audienceRows,
    dailyAudienceRows,
    allYearMetrics,
    closures,
    currClosure
  ] = await Promise.all([
    igAccount ? prisma.monthlyAccountMetric.findMany({ where: { socialAccountId: igAccount.id, monthKey } }) : Promise.resolve([]),
    igAccount ? prisma.monthlyAccountMetric.findMany({ where: { socialAccountId: igAccount.id, monthKey: prevMonthKey } }) : Promise.resolve([]),
    fbAccount ? prisma.monthlyAccountMetric.findMany({ where: { socialAccountId: fbAccount.id, monthKey } }) : Promise.resolve([]),
    fbAccount ? prisma.monthlyAccountMetric.findMany({ where: { socialAccountId: fbAccount.id, monthKey: prevMonthKey } }) : Promise.resolve([]),
    igAccount ? prisma.dailyAccountMetric.findMany({ where: { socialAccountId: igAccount.id, monthKey }, orderBy: { metricDate: 'asc' } }) : Promise.resolve([]),
    fbAccount ? prisma.dailyAccountMetric.findMany({ where: { socialAccountId: fbAccount.id, monthKey }, orderBy: { metricDate: 'asc' } }) : Promise.resolve([]),
    prisma.contentItem.findMany({
      where: { monthKey, socialAccount: { isActive: true } },
      include: { socialAccount: true, creator: true, snapshots: { where: { monthKey } }, adInvestments: true },
      orderBy: { publishedAt: 'desc' }
    }),
    prisma.cronopostEntry.findMany({
      where: { brandId: brand.id, monthKey },
      include: {
        creator: true,
        contentItem: { include: { snapshots: { where: { monthKey } }, adInvestments: true } },
        adInvestments: true
      },
      orderBy: { createdAt: 'asc' }
    }),
    prisma.monthlyGoal.findMany({ where: { brandId: brand.id, monthKey }, orderBy: { createdAt: 'asc' } }),
    igAccount
      ? prisma.audienceDemographic.findMany({
          where: { socialAccountId: igAccount.id, monthKey },
          orderBy: [{ dimension: 'asc' }, { percentage: 'desc' }]
        })
      : Promise.resolve([]),
    igAccount
      ? prisma.dailyAudienceSnapshot.findMany({
          where: { socialAccountId: igAccount.id, monthKey },
          orderBy: [{ capturedDate: 'desc' }, { dimension: 'asc' }, { percentage: 'desc' }]
        })
      : Promise.resolve([]),
    prisma.monthlyAccountMetric.findMany({
      where: { monthKey: { startsWith: `${year}-` }, socialAccountId: { in: activeAccountIds } }
    }),
    prisma.monthlyClosure.findMany({
      where: { brandId: brand.id, monthKey: { startsWith: `${year}-` } }
    }),
    prisma.monthlyClosure.findUnique({ where: { brandId_monthKey: { brandId: brand.id, monthKey } } })
  ]);

  const igCurr = toMetricMap(igCurrRows);
  const igPrev = toMetricMap(igPrevRows);
  const fbCurr = toMetricMap(fbCurrRows);
  const fbPrev = toMetricMap(fbPrevRows);

  return {
    brand,
    monthKey,
    prevMonthKey,
    year,
    igAccount,
    fbAccount,
    igCurr,
    igPrev,
    fbCurr,
    fbPrev,
    igDailyRows,
    fbDailyRows,
    igDailyCards: buildDailyBusinessSuiteCards('instagram', monthKey, igDailyRows, igCurr, igPrev),
    fbDailyCards: buildDailyBusinessSuiteCards('facebook', monthKey, fbDailyRows, fbCurr, fbPrev),
    items,
    cronopostRows,
    goals,
    audienceRows,
    dailyAudienceRows,
    allYearMetrics,
    closures,
    currClosure
  };
}

function buildDailySheetSpec(
  platform: 'instagram' | 'facebook',
  monthKey: string,
  cards: BusinessSuiteDailyCard[],
  dailyRows: Array<{ metricDate: string; sourceScope: string; metricKey: string; metricValue: number | null }>
): SheetTableSpec {
  const { startDate, endDate } = getMonthDateBounds(monthKey);
  const byKey = (key: string) => cards.find((c) => c.key === key);

  const extraDailyMap = new Map<string, number | null>();
  for (const r of dailyRows) {
    extraDailyMap.set(`${r.metricDate}:${r.metricKey}`, r.metricValue);
  }

  const dates = cards[0]?.series.map((s) => s.date) ?? [];
  const viewKey = platform === 'instagram' ? 'reach' : 'viewers';

  const viewsCard = byKey('views');
  const reachOrViewersCard = byKey(viewKey);
  const intCard = byKey('interactions');
  const linkCard = byKey('link_clicks');
  const visitsCard = byKey('profile_visits');
  const followsCard = byKey('follows');

  const headers =
    platform === 'instagram'
      ? [
          'Fecha',
          'Visualizaciones',
          'Alcance diario (no aditivo)',
          'Interacciones',
          'Clics en enlace',
          'Visitas al perfil',
          'Seguidores altas',
          'Bajas',
          'Crecimiento neto',
          'Seguidores snapshot cierre'
        ]
      : [
          'Fecha',
          'Visualizaciones',
          'Espectadores diarios (no aditivo)',
          'Interacciones',
          'Clics en enlace',
          'Visitas a página',
          'Seguidores altas',
          'Bajas',
          'Crecimiento neto',
          'Reproducciones 3 s',
          'Seguidores snapshot cierre'
        ];

  const rows: SheetTableSpec['rows'] = dates.map((dateStr, idx) => {
    const folPt = followsCard?.series[idx];
    const baseCells: CellPrimitive[] = [
      dateStr,
      viewsCard?.series[idx]?.value ?? null,
      reachOrViewersCard?.series[idx]?.value ?? null,
      intCard?.series[idx]?.value ?? null,
      linkCard?.series[idx]?.value ?? null,
      visitsCard?.series[idx]?.value ?? null,
      folPt?.value ?? null,
      folPt?.unfollows ?? null,
      folPt?.netGrowth ?? null
    ];

    if (platform === 'instagram') {
      baseCells.push(extraDailyMap.get(`${dateStr}:followers_close`) ?? null);
      return {
        cells: baseCells,
        formats: ['text', 'int', 'int', 'int', 'int', 'int', 'int', 'int', 'int', 'int']
      };
    }

    baseCells.push(extraDailyMap.get(`${dateStr}:video_3s_views`) ?? null);
    baseCells.push(extraDailyMap.get(`${dateStr}:followers_close`) ?? null);
    return {
      cells: baseCells,
      formats: ['text', 'int', 'int', 'int', 'int', 'int', 'int', 'int', 'int', 'int', 'int']
    };
  });

  // Fila resumen controlada (respeta no-aditividad en Alcance / Espectadores)
  const reachOrViewerNote =
    platform === 'instagram'
      ? `Único ≤30d: ${reachOrViewersCard?.summaryValue ?? 'S/D'} (no sumar días)`
      : `Suma diaria ref.: ${reachOrViewersCard?.dailySum ?? 'S/D'} (no único)`;

  const summaryCells: CellPrimitive[] = [
    'RESUMEN / TOTAL',
    viewsCard?.dailySum ?? null,
    reachOrViewerNote,
    intCard?.dailySum ?? null,
    linkCard?.dailySum ?? null,
    visitsCard?.dailySum ?? null,
    followsCard?.dailySum ?? null,
    followsCard?.unfollowsSum ?? null,
    followsCard?.netGrowthSum ?? null
  ];
  if (platform === 'instagram') {
    summaryCells.push(null);
  } else {
    const v3sSum = dailyRows
      .filter((r) => r.metricKey === 'video_3s_views' && r.metricValue !== null)
      .reduce((s, r) => s + (r.metricValue ?? 0), 0);
    summaryCells.push(dailyRows.some((r) => r.metricKey === 'video_3s_views') ? v3sSum : null);
    summaryCells.push(null);
  }
  rows.push({
    cells: summaryCells,
    formats: summaryCells.map((c) => (typeof c === 'number' ? 'int' : 'text')),
    isHighlight: true
  });

  return {
    name: platform === 'instagram' ? 'IG_Diario_Suite' : 'FB_Diario_Suite',
    title: `${platform === 'instagram' ? 'Instagram' : 'Facebook'} · Tarjetas Diarias Meta Business Suite (${startDate} a ${endDate})`,
    subtitle: 'Valores ausentes se mantienen como S/D. Alcance/Espectadores diarios no equivalen a personas únicas mensuales.',
    headers,
    rows
  };
}

function buildMonthlySummarySpec(bundle: Awaited<ReturnType<typeof loadExportBundle>>): SheetTableSpec {
  const rows: SheetTableSpec['rows'] = [];

  for (const def of SUMMARY_METRIC_DEFS) {
    const currMap = def.platform === 'instagram' ? bundle.igCurr : bundle.fbCurr;
    const prevMap = def.platform === 'instagram' ? bundle.igPrev : bundle.fbPrev;
    const currItem = currMap.get(`${def.scope}:${def.metricKey}`);
    const prevItem = prevMap.get(`${def.scope}:${def.metricKey}`);
    const val = currItem?.value ?? null;
    const prevVal = prevItem?.value ?? null;
    const deltaPct = calcPctVariation(val, prevVal);

    rows.push({
      cells: [
        def.platformLabel,
        def.scopeLabel,
        def.label,
        val,
        prevVal,
        deltaPct !== null ? deltaPct / 100 : null,
        currItem?.sourceSystem ?? 'S/D',
        currItem?.dataStatus ?? 'no_data'
      ],
      formats: ['text', 'text', 'text', 'int', 'int', 'pct', 'text', 'text']
    });
  }

  // Metas del mes
  const reachVal = bundle.igCurr.get('posts_aggregated:reach')?.value ?? null;
  const intVal = bundle.igCurr.get('posts_aggregated:interactions')?.value ?? null;
  const actualLookup: Record<string, number | null> = {
    posts_count: bundle.igCurr.get('posts_aggregated:posts_count')?.value ?? null,
    views: bundle.igCurr.get('posts_aggregated:views')?.value ?? null,
    reach: reachVal,
    interactions: intVal,
    follows: bundle.igCurr.get('posts_aggregated:follows')?.value ?? null,
    engagement_rate: calcEngagementOverReach(intVal, reachVal)
  };

  for (const g of bundle.goals) {
    const actual = actualLookup[g.metricKey] ?? null;
    const compliance = calcGoalCompliance(actual, g.targetBase);
    const isPct = g.unit === 'percent';
    rows.push({
      cells: [
        'Metas IG',
        'Objetivo mensual',
        g.label,
        actual !== null ? (isPct ? actual / 100 : actual) : null,
        isPct ? g.targetBase / 100 : g.targetBase,
        compliance !== null ? compliance / 100 : null,
        'manual',
        g.targetGrowth ? `Crecimiento: ${g.targetGrowth}` : 'Meta base'
      ],
      formats: ['text', 'text', 'text', isPct ? 'pct' : 'int', isPct ? 'pct' : 'int', 'pct', 'text', 'text'],
      isHighlight: true
    });
  }

  const closureState = bundle.currClosure?.isLocked
    ? `Cerrado (${bundle.currClosure.lockedAt?.toISOString().slice(0, 10) || ''})`
    : 'Abierto';

  return {
    name: 'Resumen_Mensual',
    title: `Fideos Sumesa · Resumen Digital ${bundle.monthKey} vs. ${bundle.prevMonthKey}`,
    subtitle: `Estado de cierre del mes: ${closureState}${bundle.currClosure?.notes ? ` — ${bundle.currClosure.notes}` : ''}`,
    headers: ['Plataforma', 'Ámbito', 'Indicador', 'Mes Actual', 'Mes Anterior / Meta', 'Variación / Cumplimiento %', 'Fuente', 'Estado'],
    rows
  };
}

function buildContentSpec(bundle: Awaited<ReturnType<typeof loadExportBundle>>): SheetTableSpec {
  const rows: SheetTableSpec['rows'] = bundle.items.map((item) => {
    const snap = item.snapshots[0] ?? null;
    const boostUsd = item.adInvestments.reduce((s, a) => s + a.amountUsd, 0);
    return {
      cells: [
        item.socialAccount.platform === 'instagram' ? 'Instagram' : 'Facebook',
        item.publishedAt.toISOString().slice(0, 10),
        item.contentType,
        item.titleOrTopic || item.caption?.split('\n')[0] || item.externalMediaId,
        item.creator?.displayName ?? 'Sin asignar',
        item.territory ?? 'S/D',
        item.productSku ?? 'S/D',
        boostUsd > 0 ? 'Con pauta / boost' : item.distribution,
        boostUsd > 0 ? boostUsd : 0,
        snap?.views ?? null,
        snap?.reach ?? null,
        snap?.video3sViews ?? null,
        snap?.interactions ?? null,
        snap?.likes ?? null,
        snap?.comments ?? null,
        snap?.shares ?? null,
        snap?.saves ?? null,
        snap?.followsAttributed ?? null,
        snap?.sourceSystem ?? 'S/D',
        item.permalink ?? 'S/D'
      ],
      formats: [
        'text', 'text', 'text', 'text', 'text', 'text', 'text', 'text', 'usd',
        'int', 'int', 'int', 'int', 'int', 'int', 'int', 'int', 'int', 'text', 'text'
      ]
    };
  });

  return {
    name: 'Piezas_y_Creadores',
    title: `Publicaciones, Reels y Videos · ${bundle.monthKey}`,
    subtitle: 'Detalle por publicación sin mezclar con alcance único mensual de cuenta.',
    headers: [
      'Plataforma', 'Fecha', 'Tipo', 'Título / Tema', 'Creador', 'Territorio / Pilar',
      'Producto / SKU', 'Distribución', 'Pauta USD', 'Vistas', 'Alcance', 'Repro 3 s',
      'Interacciones', 'Me gusta', 'Comentarios', 'Compartidos', 'Guardados', 'Seguimientos',
      'Fuente', 'Enlace'
    ],
    rows
  };
}

function buildCronopostSpec(bundle: Awaited<ReturnType<typeof loadExportBundle>>): SheetTableSpec {
  const rows: SheetTableSpec['rows'] = bundle.cronopostRows.map((row) => {
    const snap = row.contentItem?.snapshots[0] ?? null;
    const kpiEval = evaluatePieceKpi(row.kpiPrincipal, snap);
    const allAds = [...row.adInvestments, ...(row.contentItem?.adInvestments ?? [])];
    const uniqueAds = Array.from(new Map(allAds.map((a) => [a.id, a])).values());
    const boostUsd = uniqueAds.reduce((s, a) => s + a.amountUsd, 0);

    return {
      cells: [
        row.monthKey,
        row.weekRange ?? 'S/D',
        row.territory ?? 'S/D',
        row.personajeRaw,
        row.role ?? 'S/D',
        row.formatPlanned ?? 'S/D',
        row.productSku ?? 'S/D',
        row.contentTopic,
        row.plannedDateLabel ?? 'S/D',
        row.editorialStatus ?? 'S/D',
        row.kpiPrincipal ?? 'S/D',
        row.manualResult || (snap ? `${kpiEval.summary} (${kpiEval.status})` : 'S/D'),
        row.matchStatus,
        boostUsd
      ],
      formats: ['text', 'text', 'text', 'text', 'text', 'text', 'text', 'text', 'text', 'text', 'text', 'text', 'text', 'usd']
    };
  });

  return {
    name: 'Cronopost_KPI',
    title: `Cronopost Editorial y Resultados · ${bundle.monthKey}`,
    subtitle: 'Grilla del mes vinculada a publicaciones reales y evaluación automática de KPI principal.',
    headers: [
      'Mes', 'Semana', 'Territorio', 'Personaje', 'Rol', 'Formato', 'Producto / SKU',
      'Tema', 'Fecha planeada', 'Estado', 'KPI Principal', 'Resultado', 'Vínculo Meta', 'Pauta USD'
    ],
    rows
  };
}

function buildAudienceSpec(bundle: Awaited<ReturnType<typeof loadExportBundle>>): SheetTableSpec {
  const rows: SheetTableSpec['rows'] = bundle.audienceRows.map((a) => ({
    cells: [
      'Cierre mensual',
      bundle.monthKey,
      a.dimension,
      a.segmentKey,
      a.percentage !== null ? a.percentage / 100 : null,
      a.countValue ?? null,
      a.denominatorTotal ?? null,
      a.highlightNote ?? '—',
      a.sourceSystem
    ],
    formats: ['text', 'text', 'text', 'text', 'pct', 'int', 'int', 'text', 'text']
  }));

  for (const s of bundle.dailyAudienceRows) {
    rows.push({
      cells: [
        'Snapshot diario',
        s.capturedDate,
        s.dimension,
        s.segmentKey,
        s.percentage !== null ? s.percentage / 100 : null,
        s.countValue ?? null,
        s.denominatorTotal ?? null,
        'Captura diaria Meta API (últimos 30d)',
        s.sourceSystem
      ],
      formats: ['text', 'text', 'text', 'text', 'pct', 'int', 'int', 'text', 'text']
    });
  }

  return {
    name: 'Audiencia_IG',
    title: `Demografía de Seguidores Instagram · ${bundle.monthKey}`,
    subtitle: 'Los porcentajes no deben convertirse a conteos absolutos sin denominador comparable del corte.',
    headers: ['Tipo corte', 'Fecha / Mes', 'Dimensión', 'Segmento', 'Porcentaje', 'Recuento', 'Denominador', 'Nota', 'Fuente'],
    rows
  };
}

function buildAnnualGridSpec(bundle: Awaited<ReturnType<typeof loadExportBundle>>): SheetTableSpec {
  const months = Array.from({ length: 12 }, (_, idx) => `${bundle.year}-${String(idx + 1).padStart(2, '0')}`);
  const closureMap = new Map(bundle.closures.map((c) => [c.monthKey, c]));

  const rows: SheetTableSpec['rows'] = EXPORT_ANNUAL_GRID_DEFS.map((def) => {
    const accId = def.platform === 'instagram' ? bundle.igAccount?.id : bundle.fbAccount?.id;
    const cells: CellPrimitive[] = [def.label];
    const formats: Array<'int' | 'text'> = ['text'];
    for (const mKey of months) {
      const found = bundle.allYearMetrics.find(
        (r) => r.socialAccountId === accId && r.monthKey === mKey && r.sourceScope === def.scope && r.metricKey === def.metricKey
      );
      cells.push(found?.metricValue ?? null);
      formats.push('int');
    }
    return { cells, formats };
  });

  // Fila de estado de cierre mensual
  rows.push({
    cells: [
      'Estado de Cierre Mensual',
      ...months.map((mKey) => (closureMap.get(mKey)?.isLocked ? 'Cerrado' : 'Abierto'))
    ],
    formats: ['text', ...months.map(() => 'text' as const)],
    isHighlight: true
  });

  return {
    name: 'Grid_Anual_Cobertura',
    title: `Grid Anual de Indicadores · ${bundle.year}`,
    subtitle: 'Comparativo Ene–Dic por plataforma y ámbito. Celdas sin cobertura permanecen en S/D.',
    headers: ['KPI / Ámbito', ...months.map((m) => `${formatMonthShortEs(m)} (${m})`)],
    rows
  };
}

export async function generateCsvExport(params: {
  dataset: ExportCsvDataset;
  monthKey: string;
  year?: string;
}): Promise<{ filename: string; content: string }> {
  const bundle = await loadExportBundle(params.monthKey, params.year);
  let spec: SheetTableSpec;
  let filename: string;

  switch (params.dataset) {
    case 'monthly_summary':
      spec = buildMonthlySummarySpec(bundle);
      filename = `sumesa_resumen_${bundle.monthKey}.csv`;
      break;
    case 'ig_daily':
      spec = buildDailySheetSpec('instagram', bundle.monthKey, bundle.igDailyCards, bundle.igDailyRows);
      filename = `sumesa_ig_diario_${bundle.monthKey}.csv`;
      break;
    case 'fb_daily':
      spec = buildDailySheetSpec('facebook', bundle.monthKey, bundle.fbDailyCards, bundle.fbDailyRows);
      filename = `sumesa_fb_diario_${bundle.monthKey}.csv`;
      break;
    case 'content':
      spec = buildContentSpec(bundle);
      filename = `sumesa_piezas_creadores_${bundle.monthKey}.csv`;
      break;
    case 'cronopost':
      spec = buildCronopostSpec(bundle);
      filename = `sumesa_cronopost_${bundle.monthKey}.csv`;
      break;
    case 'audience':
      spec = buildAudienceSpec(bundle);
      filename = `sumesa_audiencia_ig_${bundle.monthKey}.csv`;
      break;
    case 'annual_grid':
      spec = buildAnnualGridSpec(bundle);
      filename = `sumesa_grid_anual_${bundle.year}.csv`;
      break;
    default:
      throw new Error(`Dataset CSV no soportado: ${params.dataset}`);
  }

  // Para CSV, convertir porcentajes almacenados como proporción (0..1) a porcentaje legible (0..100) con 2 decimales
  const csvRows = spec.rows.map((r) =>
    r.cells.map((c, idx) => {
      if (c === null || c === undefined) return 'S/D';
      if (r.formats?.[idx] === 'pct' && typeof c === 'number') {
        return Number((c * 100).toFixed(2));
      }
      return c;
    })
  );

  return {
    filename,
    content: serializeToCsv(spec.headers, csvRows)
  };
}

export async function generateExcelWorkbook(params: {
  monthKey: string;
  year?: string;
}): Promise<{ filename: string; buffer: Buffer }> {
  const bundle = await loadExportBundle(params.monthKey, params.year);
  const specs: SheetTableSpec[] = [
    buildMonthlySummarySpec(bundle),
    buildDailySheetSpec('instagram', bundle.monthKey, bundle.igDailyCards, bundle.igDailyRows),
    buildDailySheetSpec('facebook', bundle.monthKey, bundle.fbDailyCards, bundle.fbDailyRows),
    buildContentSpec(bundle),
    buildCronopostSpec(bundle),
    buildAudienceSpec(bundle),
    buildAnnualGridSpec(bundle)
  ];

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Fideos Sumesa Analytics';
  wb.created = new Date();

  for (const spec of specs) {
    const ws = wb.addWorksheet(spec.name, {
      views: [{ state: 'frozen', ySplit: 3 }]
    });

    const totalCols = Math.max(1, spec.headers.length);
    const titleRow = ws.addRow([spec.title]);
    titleRow.height = 24;
    ws.mergeCells(1, 1, 1, totalCols);
    titleRow.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF092D63' } };
    titleRow.getCell(1).font = { bold: true, size: 12, color: { argb: 'FFFFD02C' } };
    titleRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'left' };

    const subRow = ws.addRow([spec.subtitle || '']);
    subRow.height = 18;
    ws.mergeCells(2, 1, 2, totalCols);
    subRow.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF4FA' } };
    subRow.getCell(1).font = { italic: true, size: 9, color: { argb: 'FF53677E' } };
    subRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'left' };

    const hdrRow = ws.addRow(spec.headers);
    hdrRow.height = 22;
    hdrRow.eachCell((cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF123D80' } };
      cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
      cell.alignment = { vertical: 'middle', horizontal: 'left' };
      cell.border = {
        bottom: { style: 'medium', color: { argb: 'FFFFD02C' } }
      };
    });

    spec.rows.forEach((r, rowIdx) => {
      const normalizedCells = r.cells.map((c) => {
        if (c === null || c === undefined) return 'S/D';
        if (typeof c === 'string') return sanitizeFormulaText(c);
        return c;
      });
      const excelRow = ws.addRow(normalizedCells);
      excelRow.eachCell((cell, colNum) => {
        const fmt = r.formats?.[colNum - 1];
        if (typeof cell.value === 'number') {
          if (fmt === 'pct') cell.numFmt = '0.00%';
          else if (fmt === 'usd') cell.numFmt = '$#,##0.00';
          else if (fmt === 'int') cell.numFmt = '#,##0';
          else if (fmt === 'dec2') cell.numFmt = '#,##0.00';
          cell.alignment = { horizontal: 'right', vertical: 'middle' };
        } else {
          cell.alignment = {
            horizontal: cell.value === 'S/D' ? 'center' : 'left',
            vertical: 'middle'
          };
        }

        if (r.isHighlight) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF2C6' } };
          cell.font = { bold: true, size: 10, color: { argb: 'FF092D63' } };
        } else if (rowIdx % 2 === 1) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF4FA' } };
        }
        cell.border = {
          bottom: { style: 'thin', color: { argb: 'FFDEDEDE' } }
        };
      });
    });

    // Ajuste automático limpio de ancho de columnas
    for (let colIdx = 1; colIdx <= totalCols; colIdx++) {
      let maxLen = spec.headers[colIdx - 1]?.length ?? 12;
      for (const r of spec.rows) {
        const raw = r.cells[colIdx - 1];
        const s = raw === null || raw === undefined ? 'S/D' : String(raw);
        maxLen = Math.max(maxLen, Math.min(46, s.length));
      }
      ws.getColumn(colIdx).width = Math.max(12, Math.min(48, maxLen + 3));
    }
  }

  const rawBuf = await wb.xlsx.writeBuffer();
  return {
    filename: `Fideos_Sumesa_Analitica_${bundle.monthKey}.xlsx`,
    buffer: Buffer.from(rawBuf)
  };
}
