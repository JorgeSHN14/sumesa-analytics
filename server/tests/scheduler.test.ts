import test from 'node:test';
import assert from 'node:assert/strict';
import { getOperationalContext, evaluateScheduleState, addDaysIso } from '../services/timeUtils';
import { encryptSecret, decryptSecret, sanitizeSecrets } from '../services/cryptoUtils';
import { isSignificantMetricDiff, buildIncomingExplanation } from '../services/conflictService';

test('getOperationalContext asigna extracciones hasta 01:59 AM al día previo (incluyendo cambio de mes y año)', () => {
  // 7 dic 00:00:01 Ecuador (05:00:01 UTC) -> día 6
  const dec7Before = getOperationalContext(new Date('2026-12-07T00:00:01-05:00'), 2);
  assert.equal(dec7Before.operationalDate, '2026-12-06');
  assert.equal(dec7Before.operationalMonthKey, '2026-12');
  assert.equal(dec7Before.isBeforeCutoff, true);

  // 7 dic 01:59:59 Ecuador -> día 6
  const dec7Edge = getOperationalContext(new Date('2026-12-07T01:59:59-05:00'), 2);
  assert.equal(dec7Edge.operationalDate, '2026-12-06');
  assert.equal(dec7Edge.isBeforeCutoff, true);

  // 7 dic 02:00:00 Ecuador -> día 7
  const dec7After = getOperationalContext(new Date('2026-12-07T02:00:00-05:00'), 2);
  assert.equal(dec7After.operationalDate, '2026-12-07');
  assert.equal(dec7After.isBeforeCutoff, false);

  // 1 dic 01:30:00 Ecuador -> cierre 30 de noviembre ("2026-11")
  const monthRollover = getOperationalContext(new Date('2026-12-01T01:30:00-05:00'), 2);
  assert.equal(monthRollover.operationalDate, '2026-11-30');
  assert.equal(monthRollover.operationalMonthKey, '2026-11');

  // 1 ene 2027 00:45:00 Ecuador -> cierre 31 dic 2026 ("2026-12")
  const yearRollover = getOperationalContext(new Date('2027-01-01T00:45:00-05:00'), 2);
  assert.equal(yearRollover.operationalDate, '2026-12-31');
  assert.equal(yearRollover.operationalMonthKey, '2026-12');
});

test('evaluateScheduleState maneja ventana 00:00-02:00, recuperación de caída y reintento cada 10 min', () => {
  const baseCfg = {
    isEnabled: true,
    windowStartMinute: 0,
    windowEndMinute: 120,
    cutoffHour: 2,
    retryIntervalMinutes: 10
  };

  // A las 01:15 AM sin corrida previa (caída a las 00:00) -> debe correr de inmediato
  const catchup = evaluateScheduleState({
    ...baseCfg,
    now: new Date('2026-12-10T01:15:00-05:00'),
    latestRunForOpDate: null
  });
  assert.equal(catchup.state, 'due_now');
  assert.equal(catchup.inWindow, true);

  // Si falló a las 00:10 y son las 00:14 -> espera reintento a las 00:20
  const waitRetry = evaluateScheduleState({
    ...baseCfg,
    now: new Date('2026-12-10T00:14:00-05:00'),
    latestRunForOpDate: {
      status: 'partial',
      retryAttempt: 0,
      startedAt: new Date('2026-12-10T00:09:00-05:00'),
      finishedAt: new Date('2026-12-10T00:10:00-05:00'),
      nextRetryAt: new Date('2026-12-10T00:20:00-05:00')
    }
  });
  assert.equal(waitRetry.state, 'waiting_retry');
  assert.equal(waitRetry.nextRunAt?.toISOString(), new Date('2026-12-10T00:20:00-05:00').toISOString());

  // A las 00:20:01 -> listo para reintentar
  const retryDue = evaluateScheduleState({
    ...baseCfg,
    now: new Date('2026-12-10T00:20:01-05:00'),
    latestRunForOpDate: {
      status: 'failed',
      retryAttempt: 0,
      startedAt: new Date('2026-12-10T00:09:00-05:00'),
      finishedAt: new Date('2026-12-10T00:10:00-05:00'),
      nextRetryAt: new Date('2026-12-10T00:20:00-05:00')
    }
  });
  assert.equal(retryDue.state, 'due_now');

  // Si falla a la 01:55 AM, +10 min cae a las 02:05 (fuera de ventana) -> espera próxima medianoche
  const windowClosing = evaluateScheduleState({
    ...baseCfg,
    now: new Date('2026-12-10T01:56:00-05:00'),
    latestRunForOpDate: {
      status: 'failed',
      retryAttempt: 5,
      startedAt: new Date('2026-12-10T01:54:00-05:00'),
      finishedAt: new Date('2026-12-10T01:55:00-05:00'),
      nextRetryAt: null
    }
  });
  assert.equal(windowClosing.state, 'scheduled_next_window');
  assert.equal(windowClosing.nextRunAt?.toISOString(), new Date('2026-12-11T00:00:00-05:00').toISOString());

  // Día completado con éxito -> espera próxima medianoche
  const completed = evaluateScheduleState({
    ...baseCfg,
    now: new Date('2026-12-10T00:08:00-05:00'),
    latestRunForOpDate: {
      status: 'success',
      retryAttempt: 0,
      startedAt: new Date('2026-12-10T00:01:00-05:00'),
      finishedAt: new Date('2026-12-10T00:03:00-05:00')
    }
  });
  assert.equal(completed.state, 'completed_today');
  assert.equal(completed.nextRunAt?.toISOString(), new Date('2026-12-11T00:00:00-05:00').toISOString());
});

test('encryptSecret, decryptSecret y sanitizeSecrets protegen tokens Meta', () => {
  const token = 'EAAZA1234567890ABCDEFGHIJKLMN';
  const encrypted = encryptSecret(token);
  assert.ok(encrypted.startsWith('v1:'));
  assert.notEqual(encrypted, token);
  assert.equal(decryptSecret(encrypted), token);

  const sanitized = sanitizeSecrets(`Error en GET https://graph.facebook.com/v22.0/me?access_token=${token} con Bearer ${token}`);
  assert.equal(sanitized.includes(token), false);
  assert.ok(sanitized.includes('[REDACTED]'));
});

test('conflictService distingue diferencias reales y explica cada origen de datos', () => {
  assert.equal(isSignificantMetricDiff(15517, 15598), true);
  assert.equal(isSignificantMetricDiff(93.0, 93.03), false);
  const expGender = buildIncomingExplanation({
    targetType: 'audience_demographic',
    platform: 'instagram',
    metricKey: 'Mujeres',
    operationalDate: '2026-12-09',
    definitionVersion: 'v22.0:ig_follower_demographics_gender'
  });
  assert.ok(expGender.includes('No especificado'));
  assert.equal(addDaysIso('2026-12-01', -1), '2026-11-30');
});
