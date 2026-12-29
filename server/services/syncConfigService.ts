import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { prisma } from '../db';
import { decryptSecret, encryptSecret, maskSecretHint } from './cryptoUtils';

export interface SyncConfigInput {
  isEnabled?: boolean;
  syncScope?: 'snapshots_only' | 'full_current_month';
  windowStartMinute?: number;
  windowEndMinute?: number;
  cutoffHour?: number;
  retryIntervalMinutes?: number;
  rollingLookbackDays?: number;
  graphVersion?: string;
  pageId?: string;
  igAccountId?: string;
  accessToken?: string;
  cronSecret?: string;
  updatedByUserId?: string;
}

export async function getOrInitScheduleConfig() {
  let row = await prisma.syncScheduleConfig.findUnique({ where: { id: 'default' } });
  if (!row) {
    const envToken = process.env.META_ACCESS_TOKEN?.trim() || '';
    const envCronSecret = process.env.CRON_SECRET?.trim() || crypto.randomBytes(18).toString('hex');
    row = await prisma.syncScheduleConfig.create({
      data: {
        id: 'default',
        isEnabled: true,
        syncScope: 'snapshots_only',
        timezone: process.env.TIMEZONE || 'America/Guayaquil',
        windowStartMinute: 0,
        windowEndMinute: 120,
        cutoffHour: 2,
        retryIntervalMinutes: 10,
        rollingLookbackDays: 3,
        graphVersion: process.env.META_GRAPH_VERSION || 'v22.0',
        pageId: process.env.META_PAGE_ID?.trim() || null,
        igAccountId: process.env.META_IG_ACCOUNT_ID?.trim() || null,
        encryptedToken: envToken ? encryptSecret(envToken) : null,
        tokenHint: maskSecretHint(envToken),
        encryptedCronSecret: encryptSecret(envCronSecret),
        cronSecretHint: maskSecretHint(envCronSecret)
      }
    });
  }
  return row;
}

export async function getRuntimeMetaCredentials() {
  const cfg = await getOrInitScheduleConfig();
  const dbToken = decryptSecret(cfg.encryptedToken)?.trim() || '';
  const envToken = process.env.META_ACCESS_TOKEN?.trim() || '';
  const accessToken = dbToken || envToken;

  const pageId = cfg.pageId?.trim() || process.env.META_PAGE_ID?.trim() || '';
  const igAccountId = cfg.igAccountId?.trim() || process.env.META_IG_ACCOUNT_ID?.trim() || '';
  const graphVersion = cfg.graphVersion?.trim() || process.env.META_GRAPH_VERSION || 'v22.0';
  const dbCronSecret = decryptSecret(cfg.encryptedCronSecret)?.trim() || '';
  const cronSecret = process.env.CRON_SECRET?.trim() || dbCronSecret;

  return {
    ...cfg,
    graphVersion,
    pageId,
    igAccountId,
    accessToken,
    cronSecret
  };
}

export async function getPublicSyncStatus() {
  const creds = await getRuntimeMetaCredentials();
  return {
    graphVersion: creds.graphVersion,
    pageId: creds.pageId || null,
    igAccountId: creds.igAccountId || null,
    hasToken: creds.accessToken.length > 0,
    tokenHint: maskSecretHint(creds.accessToken),
    isEnabled: creds.isEnabled,
    syncScope: creds.syncScope === 'full_current_month' ? 'full_current_month' : 'snapshots_only',
    timezone: creds.timezone,
    windowStartMinute: creds.windowStartMinute,
    windowEndMinute: creds.windowEndMinute,
    cutoffHour: creds.cutoffHour,
    retryIntervalMinutes: creds.retryIntervalMinutes,
    rollingLookbackDays: creds.rollingLookbackDays,
    hasCronSecret: creds.cronSecret.length > 0,
    cronSecretHint: maskSecretHint(creds.cronSecret),
    updatedAt: creds.updatedAt
  };
}

function tryMirrorEnvLocally(payload: {
  graphVersion?: string;
  pageId?: string;
  igAccountId?: string;
  accessToken?: string;
}) {
  try {
    const envPath = path.resolve(process.cwd(), '.env');
    if (!fs.existsSync(envPath)) return;
    let content = fs.readFileSync(envPath, 'utf8');
    const setEnvKey = (key: string, value: string | undefined) => {
      if (value === undefined) return;
      process.env[key] = value;
      const regex = new RegExp(`^${key}=.*$`, 'm');
      if (regex.test(content)) {
        content = content.replace(regex, `${key}=${value}`);
      } else {
        content += `\n${key}=${value}`;
      }
    };
    setEnvKey('META_GRAPH_VERSION', payload.graphVersion);
    setEnvKey('META_PAGE_ID', payload.pageId);
    setEnvKey('META_IG_ACCOUNT_ID', payload.igAccountId);
    if (payload.accessToken) setEnvKey('META_ACCESS_TOKEN', payload.accessToken);
    fs.writeFileSync(envPath, content.trimStart(), 'utf8');
  } catch {
    // En producción (Railway/Render) el sistema de archivos puede ser de solo lectura o efímero; la BD es la fuente maestra.
  }
}

export async function saveSyncConfig(input: SyncConfigInput) {
  const current = await getOrInitScheduleConfig();

  const windowStart =
    input.windowStartMinute !== undefined
      ? Math.max(0, Math.min(1430, Math.round(input.windowStartMinute)))
      : current.windowStartMinute;
  const windowEnd =
    input.windowEndMinute !== undefined
      ? Math.max(windowStart + 10, Math.min(1440, Math.round(input.windowEndMinute)))
      : Math.max(windowStart + 10, current.windowEndMinute);
  const retryMin =
    input.retryIntervalMinutes !== undefined
      ? Math.max(1, Math.min(60, Math.round(input.retryIntervalMinutes)))
      : current.retryIntervalMinutes;
  const lookback =
    input.rollingLookbackDays !== undefined
      ? Math.max(1, Math.min(14, Math.round(input.rollingLookbackDays)))
      : current.rollingLookbackDays;
  const cutoffHour =
    input.cutoffHour !== undefined ? Math.max(0, Math.min(12, Math.round(input.cutoffHour))) : current.cutoffHour;

  const cleanToken = input.accessToken?.trim();
  const cleanCron = input.cronSecret?.trim();
  const nextGraph = input.graphVersion?.trim() || current.graphVersion;
  const nextPage = input.pageId !== undefined ? input.pageId.trim() || null : current.pageId;
  const nextIg = input.igAccountId !== undefined ? input.igAccountId.trim() || null : current.igAccountId;

  await prisma.syncScheduleConfig.update({
    where: { id: 'default' },
    data: {
      isEnabled: input.isEnabled ?? current.isEnabled,
      syncScope:
        input.syncScope === 'full_current_month' || input.syncScope === 'snapshots_only'
          ? input.syncScope
          : current.syncScope,
      windowStartMinute: windowStart,
      windowEndMinute: windowEnd,
      cutoffHour,
      retryIntervalMinutes: retryMin,
      rollingLookbackDays: lookback,
      graphVersion: nextGraph,
      pageId: nextPage,
      igAccountId: nextIg,
      ...(cleanToken
        ? {
            encryptedToken: encryptSecret(cleanToken),
            tokenHint: maskSecretHint(cleanToken)
          }
        : {}),
      ...(cleanCron
        ? {
            encryptedCronSecret: encryptSecret(cleanCron),
            cronSecretHint: maskSecretHint(cleanCron)
          }
        : {}),
      updatedByUserId: input.updatedByUserId ?? current.updatedByUserId
    }
  });

  tryMirrorEnvLocally({
    graphVersion: nextGraph,
    pageId: nextPage ?? '',
    igAccountId: nextIg ?? '',
    accessToken: cleanToken || undefined
  });

  return getPublicSyncStatus();
}
