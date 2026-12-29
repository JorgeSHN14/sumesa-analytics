import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDailyBusinessSuiteCards, MonthlyMetricMapLike } from '../services/dailyCards';
import {
  calcEngagementOverReach,
  calcGoalCompliance,
  calcMedian,
  calcNetFollowerGrowth,
  calcPctVariation,
  calcPpVariation,
  classifyBenchmark,
  getMonthDateBounds,
  getPreviousMonthKey
} from '../services/metricsEngine';

test('calcPctVariation maneja cero y nulos sin dividir por cero', () => {
  assert.equal(calcPctVariation(121398, 20196)?.toFixed(1), '501.1');
  assert.equal(calcPctVariation(100, 0), null);
  assert.equal(calcPctVariation(null, 100), null);
});

test('calcEngagementOverReach y calcPpVariation coinciden con reporte nov', () => {
  const octEng = calcEngagementOverReach(1148, 14956);
  const novEng = calcEngagementOverReach(7010, 85322);
  assert.ok(octEng !== null && novEng !== null);
  assert.equal(octEng.toFixed(2), '7.68');
  assert.equal(novEng.toFixed(2), '8.22');
  const pp = calcPpVariation(Number(novEng.toFixed(2)), Number(octEng.toFixed(2)));
  assert.equal(pp?.toFixed(2), '0.54');
});

test('calcNetFollowerGrowth exige altas y bajas presentes', () => {
  assert.equal(calcNetFollowerGrowth(117, 56), 61);
  assert.equal(calcNetFollowerGrowth(66, null), null);
});

test('calcGoalCompliance y classifyBenchmark calculan lecturas correctamente', () => {
  assert.equal(calcGoalCompliance(121398, 35000)?.toFixed(1), '346.9');
  assert.equal(calcMedian([10, 50, 30]), 30);
  assert.equal(classifyBenchmark(17343, 1764), 'Alto');
  assert.equal(classifyBenchmark(100, 100), 'Normal');
  assert.equal(classifyBenchmark(50, 100), 'Bajo');
  assert.equal(classifyBenchmark(null, 100), 'S/D');
});

test('getPreviousMonthKey y getMonthDateBounds manejan enero y bisiestos', () => {
  assert.equal(getPreviousMonthKey('2026-01'), '2025-12');
  assert.equal(getPreviousMonthKey('2026-11'), '2026-10');
  assert.deepEqual(getMonthDateBounds('2026-11'), { startDate: '2026-11-01', endDate: '2026-11-30' });
  assert.deepEqual(getMonthDateBounds('2026-02'), { startDate: '2026-02-01', endDate: '2026-02-28' });
});

test('buildDailyBusinessSuiteCards segmenta las 6 tarjetas diarias y respeta métricas no aditivas', () => {
  const currMonthly: MonthlyMetricMapLike = new Map([
    ['account_panel:views', { value: 3000, dataStatus: 'real', sourceSystem: 'meta_api', notes: null }],
    ['account_panel:panel_viewers', { value: 650, dataStatus: 'real', sourceSystem: 'meta_api', notes: null }],
    ['account_panel:follows', { value: 125, dataStatus: 'real', sourceSystem: 'meta_api', notes: null }],
    ['account_panel:unfollows', { value: 59, dataStatus: 'real', sourceSystem: 'meta_api', notes: null }]
  ]);
  const prevMonthly: MonthlyMetricMapLike = new Map([
    ['account_panel:views', { value: 2000, dataStatus: 'real', sourceSystem: 'meta_api', notes: null }],
    ['account_panel:follows', { value: 100, dataStatus: 'real', sourceSystem: 'meta_api', notes: null }]
  ]);
  const dailyRows = [
    { metricDate: '2026-11-01', sourceScope: 'account_panel', metricKey: 'views', metricValue: 400 },
    { metricDate: '2026-11-06', sourceScope: 'account_panel', metricKey: 'views', metricValue: 1600 },
    { metricDate: '2026-11-01', sourceScope: 'account_panel', metricKey: 'daily_reach', metricValue: 300 },
    { metricDate: '2026-11-06', sourceScope: 'account_panel', metricKey: 'daily_reach', metricValue: 500 },
    { metricDate: '2026-11-06', sourceScope: 'account_panel', metricKey: 'follows', metricValue: 10 },
    { metricDate: '2026-11-06', sourceScope: 'account_panel', metricKey: 'unfollows', metricValue: 3 }
  ];

  const igCards = buildDailyBusinessSuiteCards('instagram', '2026-11', dailyRows, currMonthly, prevMonthly);
  assert.equal(igCards.length, 6);

  const viewsCard = igCards.find((c) => c.key === 'views')!;
  assert.equal(viewsCard.totalDaysInMonth, 30);
  assert.equal(viewsCard.daysWithData, 2);
  assert.equal(viewsCard.dailySum, 2000);
  assert.equal(viewsCard.summaryValue, 3000);
  assert.equal(viewsCard.summaryDeltaPct?.toFixed(1), '50.0');
  assert.deepEqual(viewsCard.peakDay, { date: '2026-11-06', day: 6, value: 1600 });
  assert.equal(viewsCard.series[1].value, null); // día 2 queda null (S/D)

  const reachCard = igCards.find((c) => c.key === 'reach')!;
  assert.equal(reachCard.isNonAdditive, true);
  assert.equal(reachCard.dailySum, 800);
  assert.equal(reachCard.summaryValue, 650); // usa panel_viewers único, NO suma diaria 800

  const followsCard = igCards.find((c) => c.key === 'follows')!;
  assert.equal(followsCard.unfollowsSum, 59);
  assert.equal(followsCard.netGrowthSum, 66);
  assert.equal(followsCard.series[5].netGrowth, 7);

  // Facebook sin daily_viewers_sum mensual no inventa summaryValue sumando días (no aditivo)
  const fbCards = buildDailyBusinessSuiteCards(
    'facebook',
    '2026-11',
    [{ metricDate: '2026-11-06', sourceScope: 'page_overview', metricKey: 'daily_viewers_sum', metricValue: 450 }],
    new Map(),
    new Map()
  );
  assert.equal(fbCards.length, 6);
  const fbViewers = fbCards.find((c) => c.key === 'viewers')!;
  assert.equal(fbViewers.isNonAdditive, true);
  assert.equal(fbViewers.dailySum, 450);
  assert.equal(fbViewers.summaryValue, null);
});
