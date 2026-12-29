import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chunkDateRange,
  chunkIgAccountRanges,
  sanitizeMetaPayload,
  shiftMetaEndTimeToEcuadorDate
} from '../services/metaClient';
import {
  buildCronopostFingerprint,
  deriveShortCreatorAlias,
  evaluatePieceKpi,
  parseMonthKeyFromCell,
  parsePlannedDate
} from '../services/cronopostImporter';

test('chunkDateRange divide rangos mayores a 85 días respetando el límite de 90 días de Meta', () => {
  const chunks = chunkDateRange('2026-01-01', '2026-06-30', 85);
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].start, '2026-01-01');
  assert.equal(chunks[chunks.length - 1].end, '2026-06-30');
});

test('evaluatePieceKpi evalúa reglas del Cronopost contra resultados reales', () => {
  const resMet = evaluatePieceKpi('Visualizaciones ≥3.000; compartidos ≥15;', {
    views: 25516,
    shares: 230
  });
  assert.equal(resMet.status, 'met');

  const resPartial = evaluatePieceKpi('Comentarios ≥15; Interacciones ≥65', {
    comments: 19,
    interactions: 54
  });
  assert.equal(resPartial.status, 'partial');
});

test('deriveShortCreatorAlias y parsePlannedDate normalizan datos del Cronopost', () => {
  assert.equal(deriveShortCreatorAlias('Juan Daniel Barriga'), 'Juan Daniel');
  assert.equal(deriveShortCreatorAlias('Carlos Villacis'), 'Carlos');
  assert.equal(deriveShortCreatorAlias('Marca'), 'Marca');
  const d = parsePlannedDate('27 nov', '2026-11');
  assert.ok(d.date instanceof Date);
  assert.equal(d.label, '27 nov');
  assert.equal(d.explicitMonthKey, '2026-11');
});

test('parseMonthKeyFromCell evita mezclar meses y soporta formatos mixtos', () => {
  assert.equal(parseMonthKeyFromCell('OCT', 2026).monthKey, '2026-10');
  assert.equal(parseMonthKeyFromCell('Diciembre', 2026).monthKey, '2026-12');
  assert.equal(parseMonthKeyFromCell('ene 2027', 2026).monthKey, '2027-01');
  assert.equal(parseMonthKeyFromCell('', 2026, null).monthKey, null);
  assert.equal(parseMonthKeyFromCell('', 2026, '2026-10').monthKey, '2026-10');
});

test('buildCronopostFingerprint distingue dos piezas del mismo creador/tema en distinta fecha del mismo mes', () => {
  const fp1 = buildCronopostFingerprint({
    monthKey: '2026-11',
    personajeRaw: 'Marca',
    contentTopic: 'Receta rápida',
    plannedDateLabel: '5 nov',
    productSku: 'Spaghetti'
  });
  const fp2 = buildCronopostFingerprint({
    monthKey: '2026-11',
    personajeRaw: 'Marca',
    contentTopic: 'Receta rápida',
    plannedDateLabel: '22 nov',
    productSku: 'Spaghetti'
  });
  const fpDup = buildCronopostFingerprint({
    monthKey: '2026-11',
    personajeRaw: 'Marca',
    contentTopic: 'Receta rápida',
    plannedDateLabel: '5 nov',
    productSku: 'Spaghetti'
  });
  assert.notEqual(fp1, fp2);
  assert.equal(fp1, fpDup);
});

test('chunkIgAccountRanges divide meses de 31 días sin exceder 30 días y alinea meses <=30 días', () => {
  const chunks = chunkIgAccountRanges('2026-10-01', '2026-11-30');
  // Octubre (31 días) -> 2 chunks ([01..28], [29..31]); Noviembre (30 días) -> 1 chunk ([01..30])
  assert.equal(chunks.length, 3);
  assert.deepEqual(chunks[0], { monthKey: '2026-10', start: '2026-10-01', end: '2026-10-28', isFullMonthSingleCall: false });
  assert.deepEqual(chunks[1], { monthKey: '2026-10', start: '2026-10-29', end: '2026-10-31', isFullMonthSingleCall: false });
  assert.deepEqual(chunks[2], { monthKey: '2026-11', start: '2026-11-01', end: '2026-11-30', isFullMonthSingleCall: true });
});

test('shiftMetaEndTimeToEcuadorDate asigna el cierre exclusivo al día real medido y sanitiza tokens', () => {
  assert.equal(shiftMetaEndTimeToEcuadorDate('2026-12-01T08:00:00+0000'), '2026-11-30');
  assert.equal(shiftMetaEndTimeToEcuadorDate('2026-09-14T07:00:00+0000'), '2026-09-13');
  const scrubbed = sanitizeMetaPayload({ paging: { next: 'https://graph.facebook.com/v22.0/x?access_token=EAAB12345&limit=25' } });
  assert.ok(!scrubbed.includes('EAAB12345'));
  assert.ok(scrubbed.includes('access_token=[REDACTED]'));
});
