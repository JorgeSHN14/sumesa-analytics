import test from 'node:test';
import assert from 'node:assert/strict';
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
