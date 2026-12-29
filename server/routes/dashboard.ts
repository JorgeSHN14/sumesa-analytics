import { FastifyInstance } from 'fastify';
import { prisma } from '../db';
import {
  calcEngagementOverReach,
  calcGoalCompliance,
  calcMedian,
  calcPctVariation,
  calcPpVariation,
  classifyBenchmark,
  formatMonthShortEs,
  getPreviousMonthKey
} from '../services/metricsEngine';
import { evaluatePieceKpi } from '../services/cronopostImporter';
import { getActiveBrandAndAccounts } from '../services/accountResolver';
import { getOperationalContext } from '../services/timeUtils';
import { buildDailyBusinessSuiteCards } from '../services/dailyCards';
import { getMonthClosureDetail, listYearClosures } from '../services/closureService';

function buildContinuousMonths(startYm: string, endYm: string): string[] {
  const list: string[] = [];
  let y = Number(startYm.slice(0, 4));
  let m = Number(startYm.slice(5, 7));
  while (`${y}-${String(m).padStart(2, '0')}` <= endYm) {
    list.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return list;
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

export async function dashboardRoutes(fastify: FastifyInstance) {
  fastify.get<{ Querystring: { month?: string } }>('/api/dashboard/overview', async (req) => {
    const monthKey = req.query.month || '2026-11';
    const prevMonthKey = getPreviousMonthKey(monthKey);
    const { brand, igAccount, fbAccount } = await getActiveBrandAndAccounts();
    const { operationalMonthKey } = getOperationalContext(new Date());

    const [allMonthsRows, dailyMonthsRows, pendingConflictsCount] = await Promise.all([
      prisma.monthlyAccountMetric.findMany({
        select: { monthKey: true },
        distinct: ['monthKey'],
        orderBy: { monthKey: 'desc' }
      }),
      prisma.dailyAccountMetric.findMany({
        select: { monthKey: true },
        distinct: ['monthKey'],
        orderBy: { monthKey: 'desc' }
      }),
      prisma.metricConflict.count({ where: { status: 'pending' } })
    ]);
    const maxMonth = [operationalMonthKey, '2026-12', monthKey, ...allMonthsRows.map((m) => m.monthKey)]
      .sort()
      .reverse()[0];
    const continuous = buildContinuousMonths('2026-01', maxMonth);
    const availableMonths = Array.from(
      new Set([...continuous, ...allMonthsRows.map((m) => m.monthKey), ...dailyMonthsRows.map((m) => m.monthKey), monthKey])
    )
      .sort()
      .reverse();

    const [igCurrRows, igPrevRows, fbCurrRows, fbPrevRows, igPieces, discrepancies, currClosureRow] = await Promise.all([
      igAccount ? prisma.monthlyAccountMetric.findMany({ where: { socialAccountId: igAccount.id, monthKey } }) : Promise.resolve([]),
      igAccount ? prisma.monthlyAccountMetric.findMany({ where: { socialAccountId: igAccount.id, monthKey: prevMonthKey } }) : Promise.resolve([]),
      fbAccount ? prisma.monthlyAccountMetric.findMany({ where: { socialAccountId: fbAccount.id, monthKey } }) : Promise.resolve([]),
      fbAccount ? prisma.monthlyAccountMetric.findMany({ where: { socialAccountId: fbAccount.id, monthKey: prevMonthKey } }) : Promise.resolve([]),
      igAccount
        ? prisma.contentItem.findMany({
            where: { socialAccountId: igAccount.id, monthKey },
            include: {
              creator: true,
              snapshots: { where: { monthKey } }
            }
          })
        : Promise.resolve([]),
      prisma.dataDiscrepancy.findMany({
        where: { brandId: brand.id, monthKey },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.monthlyClosure.findUnique({
        where: { brandId_monthKey: { brandId: brand.id, monthKey } }
      })
    ]);

    const igCurr = toMetricMap(igCurrRows);
    const igPrev = toMetricMap(igPrevRows);
    const fbCurr = toMetricMap(fbCurrRows);
    const fbPrev = toMetricMap(fbPrevRows);

    const getVal = (m: ReturnType<typeof toMetricMap>, scope: string, key: string) => m.get(`${scope}:${key}`)?.value ?? null;
    const getSrc = (m: ReturnType<typeof toMetricMap>, scope: string, key: string) => m.get(`${scope}:${key}`)?.sourceSystem ?? null;

    const views = getVal(igCurr, 'posts_aggregated', 'views');
    const viewsPrev = getVal(igPrev, 'posts_aggregated', 'views');
    const reach = getVal(igCurr, 'posts_aggregated', 'reach');
    const reachPrev = getVal(igPrev, 'posts_aggregated', 'reach');
    const interactions = getVal(igCurr, 'posts_aggregated', 'interactions');
    const interactionsPrev = getVal(igPrev, 'posts_aggregated', 'interactions');
    const followsPost = getVal(igCurr, 'posts_aggregated', 'follows');
    const followsPostPrev = getVal(igPrev, 'posts_aggregated', 'follows');
    const followsPanel = getVal(igCurr, 'account_panel', 'follows');
    const followsPanelPrev = getVal(igPrev, 'account_panel', 'follows');
    const isFollowsAccountFallback = followsPost === null && followsPanel !== null;
    const follows = isFollowsAccountFallback ? followsPanel : followsPost;
    const followsPrev = isFollowsAccountFallback ? followsPanelPrev : followsPostPrev;
    const followsSource = isFollowsAccountFallback
      ? getSrc(igCurr, 'account_panel', 'follows')
      : getSrc(igCurr, 'posts_aggregated', 'follows');
    const followsScopeLabel = isFollowsAccountFallback ? 'Nivel cuenta (API)' : null;
    const postsCount = getVal(igCurr, 'posts_aggregated', 'posts_count') ?? (igPieces.length > 0 ? igPieces.length : null);

    const engagementRate = calcEngagementOverReach(interactions, reach);

    // Concentración de creadores externos en IG
    let totalPieceViews = 0;
    let creatorViews = 0;
    let creatorPiecesCount = 0;
    const byCreator = new Map<string, number>();

    for (const p of igPieces) {
      const snap = p.snapshots[0];
      const pv = snap?.views ?? 0;
      totalPieceViews += pv;
      if (p.creator && !p.creator.isInternal) {
        creatorViews += pv;
        creatorPiecesCount++;
        const name = p.creator.displayName;
        byCreator.set(name, (byCreator.get(name) ?? 0) + pv);
      }
    }

    const topCreator = Array.from(byCreator.entries()).sort((a, b) => b[1] - a[1])[0] ?? null;

    return {
      brandName: brand.name,
      monthKey,
      prevMonthKey,
      availableMonths,
      pendingConflictsCount,
      closure: {
        isLocked: Boolean(currClosureRow?.isLocked),
        lockedAt: currClosureRow?.lockedAt ? currClosureRow.lockedAt.toISOString() : null,
        notes: currClosureRow?.notes ?? null
      },
      instagram: {
        postsCount,
        views: { value: views, deltaPct: calcPctVariation(views, viewsPrev), source: getSrc(igCurr, 'posts_aggregated', 'views') },
        reach: { value: reach, deltaPct: calcPctVariation(reach, reachPrev), source: getSrc(igCurr, 'posts_aggregated', 'reach') },
        interactions: { value: interactions, deltaPct: calcPctVariation(interactions, interactionsPrev), source: getSrc(igCurr, 'posts_aggregated', 'interactions') },
        follows: {
          value: follows,
          deltaPct: calcPctVariation(follows, followsPrev),
          source: followsSource,
          isAccountFallback: isFollowsAccountFallback,
          scopeLabel: followsScopeLabel
        },
        engagementRate
      },
      creatorsHighlight: {
        creatorSharePct: totalPieceViews > 0 ? (creatorViews / totalPieceViews) * 100 : null,
        creatorPiecesCount,
        topCreatorName: topCreator ? topCreator[0] : null,
        topCreatorSharePct: topCreator && totalPieceViews > 0 ? (topCreator[1] / totalPieceViews) * 100 : null
      },
      facebook: {
        views: { value: getVal(fbCurr, 'page_overview', 'views'), deltaPct: calcPctVariation(getVal(fbCurr, 'page_overview', 'views'), getVal(fbPrev, 'page_overview', 'views')), source: getSrc(fbCurr, 'page_overview', 'views') },
        profileVisits: { value: getVal(fbCurr, 'page_overview', 'profile_visits'), deltaPct: calcPctVariation(getVal(fbCurr, 'page_overview', 'profile_visits'), getVal(fbPrev, 'page_overview', 'profile_visits')) },
        interactions: { value: getVal(fbCurr, 'page_overview', 'interactions'), deltaPct: calcPctVariation(getVal(fbCurr, 'page_overview', 'interactions'), getVal(fbPrev, 'page_overview', 'interactions')) }
      },
      discrepancies
    };
  });

  fastify.get<{ Querystring: { month?: string; audienceDate?: string } }>('/api/dashboard/instagram', async (req) => {
    const monthKey = req.query.month || '2026-11';
    const audienceDateParam = req.query.audienceDate?.trim() || null;
    const prevMonthKey = getPreviousMonthKey(monthKey);
    const year = monthKey.split('-')[0];
    const { igAccount } = await getActiveBrandAndAccounts();
    if (!igAccount) throw new Error('Cuenta Instagram no encontrada.');

    const [
      currRows,
      prevRows,
      yearRows,
      baselineRows,
      allPrePieces,
      currPieces,
      audienceRows,
      dailyDatesRaw,
      igDailyRows
    ] = await Promise.all([
      prisma.monthlyAccountMetric.findMany({ where: { socialAccountId: igAccount.id, monthKey } }),
      prisma.monthlyAccountMetric.findMany({ where: { socialAccountId: igAccount.id, monthKey: prevMonthKey } }),
      prisma.monthlyAccountMetric.findMany({
        where: {
          socialAccountId: igAccount.id,
          sourceScope: 'posts_aggregated',
          metricKey: 'views',
          monthKey: { startsWith: `${year}-` }
        },
        orderBy: { monthKey: 'asc' }
      }),
      prisma.monthlyAccountMetric.findMany({
        where: { socialAccountId: igAccount.id, sourceScope: 'historical_median_baseline' }
      }),
      prisma.contentMetricSnapshot.findMany({
        where: {
          contentItem: { socialAccountId: igAccount.id },
          monthKey: { lt: monthKey }
        }
      }),
      prisma.contentItem.findMany({
        where: { socialAccountId: igAccount.id, monthKey },
        include: { snapshots: { where: { monthKey } } }
      }),
      prisma.audienceDemographic.findMany({
        where: { socialAccountId: igAccount.id, monthKey }
      }),
      prisma.dailyAudienceSnapshot.findMany({
        where: { socialAccountId: igAccount.id, monthKey },
        select: { capturedDate: true },
        distinct: ['capturedDate'],
        orderBy: { capturedDate: 'desc' }
      }),
      prisma.dailyAccountMetric.findMany({
        where: {
          socialAccountId: igAccount.id,
          monthKey
        },
        orderBy: { metricDate: 'asc' }
      })
    ]);
    const dailyFollowersRows = igDailyRows.filter(
      (r) => r.sourceScope === 'account_panel' && r.metricKey === 'followers_close'
    );

    const availableAudienceDates = dailyDatesRaw.map((d) => d.capturedDate);
    const activeAudienceDate =
      audienceDateParam && availableAudienceDates.includes(audienceDateParam)
        ? audienceDateParam
        : null;
    const dailySnapshotRows = activeAudienceDate
      ? await prisma.dailyAudienceSnapshot.findMany({
          where: { socialAccountId: igAccount.id, capturedDate: activeAudienceDate }
        })
      : [];
    const effectiveDemoRows =
      activeAudienceDate && dailySnapshotRows.length > 0
        ? [
            ...dailySnapshotRows.map((d) => ({
              ...d,
              monthKey: d.monthKey,
              highlightNote: null as string | null
            })),
            ...audienceRows.filter((a) => a.dimension === 'language' || a.dimension === 'active_hours')
          ]
        : audienceRows;

    const curr = toMetricMap(currRows);
    const prev = toMetricMap(prevRows);
    const get = (m: ReturnType<typeof toMetricMap>, scope: string, key: string) => m.get(`${scope}:${key}`)?.value ?? null;

    const panelViews = get(curr, 'account_panel', 'views');
    const panelViewsPrev = get(prev, 'account_panel', 'views');
    const followersClose = get(curr, 'account_panel', 'followers_close');
    const followersPrev = get(prev, 'account_panel', 'followers_close');
    const netGrowth = get(curr, 'account_panel', 'net_growth');
    const followsPanel = get(curr, 'account_panel', 'follows');
    const unfollowsPanel = get(curr, 'account_panel', 'unfollows');
    const profileVisits = get(curr, 'account_panel', 'profile_visits');
    const bioLinkTaps = get(curr, 'account_panel', 'bio_link_taps');
    const viewsFollowers = get(curr, 'account_panel', 'views_followers');
    const viewsNonFollowers = get(curr, 'account_panel', 'views_non_followers');

    // Serie mensual 12 meses
    const yearMap = new Map(yearRows.map((r) => [r.monthKey, r]));
    const monthlySeries = Array.from({ length: 12 }, (_, idx) => {
      const mKey = `${year}-${String(idx + 1).padStart(2, '0')}`;
      const found = yearMap.get(mKey);
      return {
        monthKey: mKey,
        label: formatMonthShortEs(mKey),
        views: found?.metricValue ?? null,
        dataStatus: found?.dataStatus ?? 'no_data',
        sourceSystem: found?.sourceSystem ?? null
      };
    });

    // Comparativo mes anterior vs mes actual (publicaciones exportadas)
    const postsPrev = get(prev, 'posts_aggregated', 'posts_count');
    const postsCurr = get(curr, 'posts_aggregated', 'posts_count') ?? (currPieces.length > 0 ? currPieces.length : null);
    const viewsPrev = get(prev, 'posts_aggregated', 'views');
    const viewsCurr = get(curr, 'posts_aggregated', 'views');
    const reachPrev = get(prev, 'posts_aggregated', 'reach');
    const reachCurr = get(curr, 'posts_aggregated', 'reach');
    const intPrev = get(prev, 'posts_aggregated', 'interactions');
    const intCurr = get(curr, 'posts_aggregated', 'interactions');
    const folPrev = get(prev, 'posts_aggregated', 'follows');
    const folCurr = get(curr, 'posts_aggregated', 'follows');
    const engPrev = calcEngagementOverReach(intPrev, reachPrev);
    const engCurr = calcEngagementOverReach(intCurr, reachCurr);

    const comparisonTable = [
      { key: 'posts_count', label: 'Publicaciones', prev: postsPrev, curr: postsCurr, unit: 'count', variation: calcPctVariation(postsCurr, postsPrev) },
      { key: 'views', label: 'Visualizaciones', prev: viewsPrev, curr: viewsCurr, unit: 'count', variation: calcPctVariation(viewsCurr, viewsPrev) },
      { key: 'reach', label: 'Alcance sumado', prev: reachPrev, curr: reachCurr, unit: 'count', variation: calcPctVariation(reachCurr, reachPrev) },
      { key: 'interactions', label: 'Interacciones', prev: intPrev, curr: intCurr, unit: 'count', variation: calcPctVariation(intCurr, intPrev) },
      { key: 'follows', label: 'Seguimientos', prev: folPrev, curr: folCurr, unit: 'count', variation: calcPctVariation(folCurr, folPrev) },
      { key: 'engagement', label: 'Engagement', prev: engPrev, curr: engCurr, unit: 'pp', variation: calcPpVariation(engCurr, engPrev) }
    ];

    // Referentes históricos (medianas reales de piezas previas si existen, o baseline seedeado)
    const baselineMap = new Map(baselineRows.map((b) => [b.metricKey, b.metricValue]));
    const medianViews = allPrePieces.length >= 3 ? calcMedian(allPrePieces.map((s) => s.views ?? NaN)) : baselineMap.get('views') ?? null;
    const medianReach = allPrePieces.length >= 3 ? calcMedian(allPrePieces.map((s) => s.reach ?? NaN)) : baselineMap.get('reach') ?? null;
    const medianInt = allPrePieces.length >= 3 ? calcMedian(allPrePieces.map((s) => s.interactions ?? NaN)) : baselineMap.get('interactions') ?? null;
    const medianFol = allPrePieces.length >= 3 ? calcMedian(allPrePieces.map((s) => s.followsAttributed ?? NaN)) : baselineMap.get('follows') ?? null;

    const avgViews = postsCurr && viewsCurr !== null ? viewsCurr / postsCurr : null;
    const avgReach = postsCurr && reachCurr !== null ? reachCurr / postsCurr : null;
    const avgInt = postsCurr && intCurr !== null ? intCurr / postsCurr : null;
    const avgFol = postsCurr && folCurr !== null ? folCurr / postsCurr : null;

    const benchmarksTable = [
      { key: 'views', label: 'Visualizaciones', historicalMedian: medianViews, currentAvg: avgViews, reading: classifyBenchmark(avgViews, medianViews) },
      { key: 'reach', label: 'Alcance', historicalMedian: medianReach, currentAvg: avgReach, reading: classifyBenchmark(avgReach, medianReach) },
      { key: 'interactions', label: 'Interacciones', historicalMedian: medianInt, currentAvg: avgInt, reading: classifyBenchmark(avgInt, medianInt) },
      { key: 'follows', label: 'Seguimientos', historicalMedian: medianFol, currentAvg: avgFol, reading: classifyBenchmark(avgFol, medianFol) }
    ];

    return {
      monthKey,
      prevMonthKey,
      accountPanel: {
        views: panelViews,
        viewsDeltaPct: calcPctVariation(panelViews, panelViewsPrev),
        followersClose,
        followersDeltaPct: calcPctVariation(followersClose, followersPrev),
        netGrowth,
        follows: followsPanel,
        unfollows: unfollowsPanel,
        profileVisits,
        bioLinkTaps,
        viewsFollowers,
        viewsNonFollowers,
        reelsViewsApprox: get(curr, 'account_panel', 'reels_views_approx'),
        postsViews: get(curr, 'account_panel', 'posts_views'),
        storiesViews: get(curr, 'account_panel', 'stories_views'),
        reelsInteractionsApprox: get(curr, 'account_panel', 'reels_interactions_approx'),
        panelViewers: get(curr, 'account_panel', 'panel_viewers'),
        panelViewersSource: curr.get('account_panel:panel_viewers')?.sourceSystem ?? null
      },
      dailyBusinessSuite: buildDailyBusinessSuiteCards('instagram', monthKey, igDailyRows, curr, prev),
      monthlySeries,
      comparisonTable,
      viewsPerPost: {
        prev: postsPrev && viewsPrev !== null ? viewsPrev / postsPrev : null,
        curr: avgViews,
        deltaPct: calcPctVariation(
          postsCurr && viewsCurr !== null ? viewsCurr / postsCurr : null,
          postsPrev && viewsPrev !== null ? viewsPrev / postsPrev : null
        )
      },
      benchmarksTable,
      audience: (() => {
        const ageOrder = ['13-17', '18-24', '25-34', '35-44', '45-54', '55-64', '65+'];
        const countryLabels: Record<string, string> = {
          EC: 'Ecuador',
          US: 'Estados Unidos',
          ES: 'España',
          VE: 'Venezuela',
          CO: 'Colombia',
          PE: 'Perú',
          CL: 'Chile',
          MX: 'México',
          AR: 'Argentina',
          CA: 'Canadá',
          IT: 'Italia'
        };
        const sortByPct = <T extends { percentage: number | null }>(rows: T[]) =>
          [...rows].sort((a, b) => (b.percentage ?? -1) - (a.percentage ?? -1));

        const gender = sortByPct(
          effectiveDemoRows
            .filter((a) => a.dimension === 'gender')
            .map((a) => ({
              ...a,
              segmentKey: a.segmentKey === 'U' ? 'No especificado' : a.segmentKey
            }))
        );
        const country = sortByPct(
          effectiveDemoRows
            .filter((a) => a.dimension === 'country')
            .map((a) => ({
              ...a,
              segmentKey: countryLabels[a.segmentKey] ?? a.segmentKey
            }))
        );
        const city = sortByPct(effectiveDemoRows.filter((a) => a.dimension === 'city'));
        const language = sortByPct(effectiveDemoRows.filter((a) => a.dimension === 'language'));
        const age = [...effectiveDemoRows.filter((a) => a.dimension === 'age')].sort((a, b) => {
          const ia = ageOrder.indexOf(a.segmentKey);
          const ib = ageOrder.indexOf(b.segmentKey);
          if (ia !== -1 && ib !== -1) return ia - ib;
          if (ia !== -1) return -1;
          if (ib !== -1) return 1;
          return a.segmentKey.localeCompare(b.segmentKey);
        });
        const activeHours = effectiveDemoRows.filter((a) => a.dimension === 'active_hours');

        const wRow = gender.find((g) => g.segmentKey.toLowerCase().includes('mujer'));
        const mRow = gender.find((g) => g.segmentKey.toLowerCase().includes('hombre'));
        const uRow = gender.find((g) => g.segmentKey.toLowerCase().includes('no especificado'));
        const wBase = wRow?.countValue ?? wRow?.percentage ?? null;
        const mBase = mRow?.countValue ?? mRow?.percentage ?? null;
        const declaredTotal = wBase !== null && mBase !== null ? wBase + mBase : 0;
        const genderDeclaredShare =
          declaredTotal > 0 && wBase !== null && mBase !== null && uRow
            ? {
                womenPct: Number(((wBase / declaredTotal) * 100).toFixed(1)),
                menPct: Number(((mBase / declaredTotal) * 100).toFixed(1)),
                unknownPct: uRow.percentage ?? null
              }
            : null;

        return {
          gender,
          country,
          city,
          language,
          age,
          activeHours,
          genderDeclaredShare
        };
      })(),
      audienceMeta: {
        availableDates: availableAudienceDates,
        activeDate: activeAudienceDate,
        latestCapturedDate: availableAudienceDates[0] || null
      },
      dailyFollowersSeries: dailyFollowersRows.map((r) => ({
        date: r.metricDate,
        value: r.metricValue
      }))
    };
  });

  fastify.get<{ Querystring: { month?: string } }>('/api/dashboard/facebook', async (req) => {
    const monthKey = req.query.month || '2026-11';
    const prevMonthKey = getPreviousMonthKey(monthKey);
    const year = monthKey.split('-')[0];
    const { fbAccount } = await getActiveBrandAndAccounts();
    if (!fbAccount) throw new Error('Cuenta Facebook no encontrada.');

    const [currRows, prevRows, yearRows, videos, fbDailyRows] = await Promise.all([
      prisma.monthlyAccountMetric.findMany({ where: { socialAccountId: fbAccount.id, monthKey } }),
      prisma.monthlyAccountMetric.findMany({ where: { socialAccountId: fbAccount.id, monthKey: prevMonthKey } }),
      prisma.monthlyAccountMetric.findMany({
        where: {
          socialAccountId: fbAccount.id,
          sourceScope: 'video_3s_daily',
          metricKey: 'video_3s_views',
          monthKey: { startsWith: `${year}-` }
        },
        orderBy: { monthKey: 'asc' }
      }),
      prisma.contentItem.findMany({
        where: { socialAccountId: fbAccount.id, monthKey },
        include: { snapshots: { where: { monthKey } }, adInvestments: true },
        orderBy: { publishedAt: 'desc' }
      }),
      prisma.dailyAccountMetric.findMany({
        where: { socialAccountId: fbAccount.id, monthKey },
        orderBy: { metricDate: 'asc' }
      })
    ]);

    const curr = toMetricMap(currRows);
    const prev = toMetricMap(prevRows);
    const get = (m: ReturnType<typeof toMetricMap>, scope: string, key: string) => m.get(`${scope}:${key}`)?.value ?? null;

    const yearMap = new Map(yearRows.map((r) => [r.monthKey, r]));
    const video3sSeries = Array.from({ length: 12 }, (_, idx) => {
      const mKey = `${year}-${String(idx + 1).padStart(2, '0')}`;
      const found = yearMap.get(mKey);
      return {
        monthKey: mKey,
        label: formatMonthShortEs(mKey),
        views: found?.metricValue ?? null,
        dataStatus: found?.dataStatus ?? 'no_data'
      };
    });

    const v3sCurr = get(curr, 'video_3s_daily', 'video_3s_views');
    const v3sPrev = get(prev, 'video_3s_daily', 'video_3s_views');

    const sumVidField = (fn: (s: (typeof videos)[number]['snapshots'][number] | undefined) => number | null | undefined) => {
      const vals = videos.map((v) => fn(v.snapshots[0])).filter((x): x is number => typeof x === 'number');
      return vals.length > 0 ? vals.reduce((a, b) => a + b, 0) : null;
    };

    const videoInteractionsSum = sumVidField((s) => s?.interactions);
    const videoReactionsSum = sumVidField((s) => s?.likes);
    const videoCommentsSum = sumVidField((s) => s?.comments);
    const videoSharesSum = sumVidField((s) => s?.shares);

    return {
      monthKey,
      prevMonthKey,
      video3sSeries,
      video3sDeltaPct: calcPctVariation(v3sCurr, v3sPrev),
      organicActivity: {
        video3sViews: v3sCurr,
        interactions: get(curr, 'page_overview', 'video_3s_interactions') ?? videoInteractionsSum,
        reactions: get(curr, 'page_overview', 'video_3s_reactions') ?? videoReactionsSum,
        comments: get(curr, 'page_overview', 'video_3s_comments') ?? videoCommentsSum,
        shares: get(curr, 'page_overview', 'video_3s_shares') ?? videoSharesSum,
        followersClose: get(curr, 'page_overview', 'followers_close'),
        videos: videos.map((v) => ({
          id: v.id,
          title: v.titleOrTopic || v.caption || v.externalMediaId,
          publishedAt: v.publishedAt,
          video3sViews: v.snapshots[0]?.video3sViews ?? v.snapshots[0]?.views ?? null,
          interactions: v.snapshots[0]?.interactions ?? null,
          distribution: v.distribution,
          adInvestmentUsd: v.adInvestments.reduce((s, a) => s + a.amountUsd, 0)
        }))
      },
      pageOverview: {
        views: get(curr, 'page_overview', 'views'),
        viewsDeltaPct: calcPctVariation(get(curr, 'page_overview', 'views'), get(prev, 'page_overview', 'views')),
        interactions: get(curr, 'page_overview', 'interactions'),
        interactionsDeltaPct: calcPctVariation(get(curr, 'page_overview', 'interactions'), get(prev, 'page_overview', 'interactions')),
        profileVisits: get(curr, 'page_overview', 'profile_visits'),
        profileVisitsDeltaPct: calcPctVariation(get(curr, 'page_overview', 'profile_visits'), get(prev, 'page_overview', 'profile_visits')),
        follows: get(curr, 'page_overview', 'follows'),
        followsDeltaPct: calcPctVariation(get(curr, 'page_overview', 'follows'), get(prev, 'page_overview', 'follows')),
        followersClose: get(curr, 'page_overview', 'followers_close'),
        dailyViewersSum: get(curr, 'page_overview', 'daily_viewers_sum'),
        dailyViewersSumDeltaPct: calcPctVariation(
          get(curr, 'page_overview', 'daily_viewers_sum'),
          get(prev, 'page_overview', 'daily_viewers_sum')
        ),
        linkClicks: get(curr, 'page_overview', 'link_clicks'),
        linkClicksDeltaPct: calcPctVariation(
          get(curr, 'page_overview', 'link_clicks'),
          get(prev, 'page_overview', 'link_clicks')
        ),
        hasUnfollowsData: get(curr, 'page_overview', 'unfollows') !== null
      },
      dailyBusinessSuite: buildDailyBusinessSuiteCards('facebook', monthKey, fbDailyRows, curr, prev)
    };
  });

  fastify.get<{ Querystring: { month?: string } }>('/api/dashboard/content', async (req) => {
    const monthKey = req.query.month || '2026-11';
    const prevMonthKey = getPreviousMonthKey(monthKey);
    const { brand } = await getActiveBrandAndAccounts();

    const [items, prevItems, cronopost, prevCronopostCount, creators] = await Promise.all([
      prisma.contentItem.findMany({
        where: { monthKey, socialAccount: { isActive: true } },
        include: {
          socialAccount: true,
          creator: true,
          snapshots: { where: { monthKey } },
          adInvestments: true,
          cronopostEntry: true
        },
        orderBy: { publishedAt: 'desc' }
      }),
      prisma.contentItem.findMany({
        where: { monthKey: prevMonthKey, socialAccount: { isActive: true } },
        include: {
          socialAccount: true,
          creator: true,
          snapshots: { where: { monthKey: prevMonthKey } }
        }
      }),
      prisma.cronopostEntry.findMany({
        where: { brandId: brand.id, monthKey },
        include: {
          creator: true,
          contentItem: {
            include: { snapshots: { where: { monthKey } }, adInvestments: true }
          },
          adInvestments: true
        },
        orderBy: { createdAt: 'asc' }
      }),
      prisma.cronopostEntry.count({
        where: { brandId: brand.id, monthKey: prevMonthKey }
      }),
      prisma.creator.findMany({
        where: { brandId: brand.id },
        orderBy: { displayName: 'asc' }
      })
    ]);

    // Agregados del mes anterior por creador y territorio (para conciencia comparativa MoM)
    const prevIgItems = prevItems.filter((i) => i.socialAccount.platform === 'instagram');
    const prevViewsByCreator = new Map<string, number>();
    const prevViewsByTerritory = new Map<string, { views: number; pieces: number }>();
    let prevTotalViews = 0;

    for (const item of prevIgItems) {
      const pv = item.snapshots[0]?.views ?? 0;
      prevTotalViews += pv;
      const creatorKey = item.creator?.isInternal ? 'Marca' : item.creator?.displayName || 'Sin asignar';
      prevViewsByCreator.set(creatorKey, (prevViewsByCreator.get(creatorKey) ?? 0) + pv);
      const terr = item.territory || 'Sin territorio asignado';
      const curT = prevViewsByTerritory.get(terr) ?? { views: 0, pieces: 0 };
      curT.views += pv;
      curT.pieces += 1;
      prevViewsByTerritory.set(terr, curT);
    }

    // Ranking de creadores para Instagram
    const igItems = items.filter((i) => i.socialAccount.platform === 'instagram');
    const creatorAgg = new Map<
      string,
      { label: string; creatorLookup: string; isInternal: boolean; pieces: number; views: number; interactions: number; shares: number; follows: number }
    >();

    for (const item of igItems) {
      const snap = item.snapshots[0];
      const cName = item.creator?.displayName || 'Sin asignar';
      const isInternal = item.creator?.isInternal ?? false;
      const groupKey = isInternal ? 'Marca' : item.titleOrTopic || cName;
      const cur = creatorAgg.get(groupKey) ?? {
        label: groupKey,
        creatorLookup: isInternal ? 'Marca' : cName,
        isInternal,
        pieces: 0,
        views: 0,
        interactions: 0,
        shares: 0,
        follows: 0
      };
      cur.pieces += 1;
      cur.views += snap?.views ?? 0;
      cur.interactions += snap?.interactions ?? 0;
      cur.shares += snap?.shares ?? 0;
      cur.follows += snap?.followsAttributed ?? 0;
      creatorAgg.set(groupKey, cur);
    }

    const hasPrevIgData = prevIgItems.length > 0;
    const creatorRanking = Array.from(creatorAgg.values())
      .map((r) => {
        const prevViews = hasPrevIgData ? (prevViewsByCreator.get(r.creatorLookup) ?? null) : null;
        return {
          ...r,
          label: r.isInternal && r.pieces > 1 ? `Marca · ${r.pieces} piezas` : r.label,
          prevViews,
          viewsDeltaPct: calcPctVariation(r.views, prevViews)
        };
      })
      .sort((a, b) => b.views - a.views);

    // Ranking por Territorio / Pilar (Instagram)
    const territoryAgg = new Map<string, { territory: string; pieces: number; views: number; interactions: number }>();
    for (const item of igItems) {
      const snap = item.snapshots[0];
      const terr = item.territory || 'Sin territorio asignado';
      const cur = territoryAgg.get(terr) ?? { territory: terr, pieces: 0, views: 0, interactions: 0 };
      cur.pieces += 1;
      cur.views += snap?.views ?? 0;
      cur.interactions += snap?.interactions ?? 0;
      territoryAgg.set(terr, cur);
    }
    const territoryRanking = Array.from(territoryAgg.values())
      .map((t) => {
        const prevT = hasPrevIgData ? (prevViewsByTerritory.get(t.territory) ?? null) : null;
        return {
          ...t,
          prevPieces: prevT?.pieces ?? null,
          prevViews: prevT?.views ?? null,
          viewsDeltaPct: calcPctVariation(t.views, prevT?.views ?? null)
        };
      })
      .sort((a, b) => b.views - a.views);

    const enrichedCronopost = cronopost.map((row) => {
      const snap = row.contentItem?.snapshots[0] ?? null;
      const kpiEval = evaluatePieceKpi(row.kpiPrincipal, snap);
      const allAds = [...row.adInvestments, ...(row.contentItem?.adInvestments ?? [])];
      const uniqueAds = Array.from(new Map(allAds.map((a) => [a.id, a])).values());
      const totalBoostUsd = uniqueAds.reduce((s, a) => s + a.amountUsd, 0);

      return {
        ...row,
        metrics: snap,
        kpiEvaluation: kpiEval,
        adInvestments: uniqueAds,
        totalBoostUsd
      };
    });

    const enrichedItems = items.map((item) => {
      const snap = item.snapshots[0] ?? null;
      const totalBoostUsd = item.adInvestments.reduce((s, a) => s + a.amountUsd, 0);
      return {
        id: item.id,
        platform: item.socialAccount.platform,
        externalMediaId: item.externalMediaId,
        publishedAt: item.publishedAt,
        contentType: item.contentType,
        titleOrTopic: item.titleOrTopic,
        caption: item.caption,
        permalink: item.permalink,
        isCollab: item.isCollab,
        distribution: totalBoostUsd > 0 ? 'boosted' : item.distribution,
        creatorId: item.creatorId,
        creatorName: item.creator?.displayName ?? null,
        territory: item.territory,
        productSku: item.productSku,
        role: item.role,
        metrics: snap,
        adInvestments: item.adInvestments,
        totalBoostUsd,
        cronopostEntryId: item.cronopostEntry?.id ?? null
      };
    });

    const currTotalViews = igItems.reduce((s, i) => s + (i.snapshots[0]?.views ?? 0), 0);

    return {
      monthKey,
      prevMonthKey,
      comparison: {
        hasPrevIgData,
        hasPrevCronopost: prevCronopostCount > 0,
        prevCronopostCount,
        currCronopostCount: cronopost.length,
        prevPiecesCount: prevIgItems.length,
        currPiecesCount: igItems.length,
        prevTotalViews: hasPrevIgData ? prevTotalViews : null,
        currTotalViews,
        totalViewsDeltaPct: hasPrevIgData ? calcPctVariation(currTotalViews, prevTotalViews) : null
      },
      creatorRanking,
      territoryRanking,
      items: enrichedItems,
      cronopost: enrichedCronopost,
      creators
    };
  });

  fastify.get<{ Querystring: { month?: string; year?: string } }>('/api/dashboard/grid', async (req) => {
    const monthKey = req.query.month || '2026-11';
    const year = req.query.year || monthKey.split('-')[0] || '2026';
    const { brand, igAccount, fbAccount } = await getActiveBrandAndAccounts();

    const [goals, currIgRows, allYearMetrics, nextMonthGoals, closureDetail, yearClosures] = await Promise.all([
      prisma.monthlyGoal.findMany({
        where: { brandId: brand.id, monthKey },
        orderBy: { createdAt: 'asc' }
      }),
      igAccount ? prisma.monthlyAccountMetric.findMany({ where: { socialAccountId: igAccount.id, monthKey } }) : Promise.resolve([]),
      prisma.monthlyAccountMetric.findMany({
        where: { monthKey: { startsWith: `${year}-` } }
      }),
      prisma.monthlyGoal.findMany({
        where: {
          brandId: brand.id,
          monthKey: monthKey === `${year}-12` ? `${Number(year) + 1}-01` : `${year}-${String(Number(monthKey.split('-')[1]) + 1).padStart(2, '0')}`
        }
      }),
      getMonthClosureDetail(monthKey),
      listYearClosures(year, brand.id)
    ]);

    const igMap = toMetricMap(currIgRows);
    const getIgVal = (scope: string, key: string) => igMap.get(`${scope}:${key}`)?.value ?? null;
    const reachVal = getIgVal('posts_aggregated', 'reach');
    const intVal = getIgVal('posts_aggregated', 'interactions');

    const actualLookup: Record<string, number | null> = {
      posts_count: getIgVal('posts_aggregated', 'posts_count'),
      views: getIgVal('posts_aggregated', 'views'),
      reach: reachVal,
      interactions: intVal,
      follows: getIgVal('posts_aggregated', 'follows'),
      engagement_rate: calcEngagementOverReach(intVal, reachVal)
    };

    const goalsTable = goals.map((g) => {
      const actual = actualLookup[g.metricKey] ?? null;
      return {
        ...g,
        actual,
        compliancePct: calcGoalCompliance(actual, g.targetBase)
      };
    });

    // Grid anual Mes a Mes (filas KPI × columnas Ene..Dic)
    const gridRowsDef = [
      { id: 'ig_views_posts', platform: 'instagram', scope: 'posts_aggregated', metricKey: 'views', label: 'IG · Visualizaciones (piezas)' },
      { id: 'ig_reach_posts', platform: 'instagram', scope: 'posts_aggregated', metricKey: 'reach', label: 'IG · Alcance sumado (piezas)' },
      { id: 'ig_int_posts', platform: 'instagram', scope: 'posts_aggregated', metricKey: 'interactions', label: 'IG · Interacciones (piezas)' },
      { id: 'ig_follows_posts', platform: 'instagram', scope: 'posts_aggregated', metricKey: 'follows', label: 'IG · Seguimientos atribuidos' },
      { id: 'ig_panel_views', platform: 'instagram', scope: 'account_panel', metricKey: 'views', label: 'IG · Visualizaciones (Panel global)' },
      { id: 'ig_panel_followers', platform: 'instagram', scope: 'account_panel', metricKey: 'followers_close', label: 'IG · Seguidores al cierre' },
      { id: 'ig_panel_net', platform: 'instagram', scope: 'account_panel', metricKey: 'net_growth', label: 'IG · Crecimiento neto' },
      { id: 'fb_page_views', platform: 'facebook', scope: 'page_overview', metricKey: 'views', label: 'FB · Visualizaciones de página' },
      { id: 'fb_page_visits', platform: 'facebook', scope: 'page_overview', metricKey: 'profile_visits', label: 'FB · Visitas a la página' },
      { id: 'fb_page_int', platform: 'facebook', scope: 'page_overview', metricKey: 'interactions', label: 'FB · Interacciones de página' },
      { id: 'fb_3s_views', platform: 'facebook', scope: 'video_3s_daily', metricKey: 'video_3s_views', label: 'FB · Reproducciones 3 s' }
    ];

    const months = Array.from({ length: 12 }, (_, idx) => `${year}-${String(idx + 1).padStart(2, '0')}`);
    const annualGrid = gridRowsDef.map((def) => {
      const accId = def.platform === 'instagram' ? igAccount?.id : fbAccount?.id;
      const cells = months.map((mKey) => {
        const found = allYearMetrics.find(
          (r) => r.socialAccountId === accId && r.monthKey === mKey && r.sourceScope === def.scope && r.metricKey === def.metricKey
        );
        return {
          monthKey: mKey,
          label: formatMonthShortEs(mKey),
          value: found?.metricValue ?? null,
          dataStatus: found?.dataStatus ?? 'no_data',
          sourceSystem: found?.sourceSystem ?? null
        };
      });
      return { ...def, cells };
    });

    const closuresByMonth: Record<string, { isLocked: boolean; lockedAt: string | null; notes: string | null }> = {};
    for (const c of yearClosures) {
      closuresByMonth[c.monthKey] = {
        isLocked: c.isLocked,
        lockedAt: c.lockedAt ? c.lockedAt.toISOString() : null,
        notes: c.notes ?? null
      };
    }

    return {
      monthKey,
      year,
      goalsTable,
      nextMonthGoals,
      annualGrid,
      closureDetail,
      closuresByMonth
    };
  });

  fastify.get<{ Querystring: { year?: string } }>('/api/dashboard/coverage', async (req) => {
    const year = req.query.year || '2026';
    const { brand, igAccount, fbAccount } = await getActiveBrandAndAccounts();
    const activeIds = [igAccount?.id, fbAccount?.id].filter(Boolean) as string[];

    const [metrics, extractions, discrepancies, yearClosures] = await Promise.all([
      prisma.monthlyAccountMetric.findMany({
        where: { monthKey: { startsWith: `${year}-` }, socialAccountId: { in: activeIds } }
      }),
      prisma.rawExtraction.findMany({ orderBy: { extractedAt: 'desc' }, take: 25 }),
      prisma.dataDiscrepancy.findMany({ where: { brandId: brand.id }, orderBy: { monthKey: 'desc' } }),
      listYearClosures(year, brand.id)
    ]);

    const closureMap = new Map(yearClosures.map((c) => [c.monthKey, c]));
    const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
    const coverageMatrix = months.map((mKey) => {
      const igRows = metrics.filter((m) => m.monthKey === mKey && m.platform === 'instagram');
      const fbRows = metrics.filter((m) => m.monthKey === mKey && m.platform === 'facebook');
      const cRow = closureMap.get(mKey);

      const summarize = (rows: typeof metrics) => {
        if (rows.length === 0 || rows.every((r) => r.dataStatus === 'no_data')) {
          return { status: 'no_data', kpisCount: 0, sources: [] as string[] };
        }
        const sources = Array.from(new Set(rows.map((r) => r.sourceSystem)));
        const hasPartial = rows.some((r) => r.dataStatus === 'partial' || r.dataStatus === 'discrepancy');
        return { status: hasPartial ? 'partial' : 'covered', kpisCount: rows.length, sources };
      };

      return {
        monthKey: mKey,
        label: formatMonthShortEs(mKey),
        closure: {
          isLocked: Boolean(cRow?.isLocked),
          lockedAt: cRow?.lockedAt ? cRow.lockedAt.toISOString() : null,
          notes: cRow?.notes ?? null
        },
        instagram: summarize(igRows),
        facebook: summarize(fbRows)
      };
    });

    return {
      year,
      coverageMatrix,
      recentExtractions: extractions.map((e) => ({
        id: e.id,
        sourceType: e.sourceType,
        endpointOrFile: e.endpointOrFile,
        periodStart: e.periodStart,
        periodEnd: e.periodEnd,
        status: e.status,
        extractedAt: e.extractedAt,
        checksumShort: e.checksumSha256.slice(0, 10)
      })),
      discrepancies
    };
  });
}
