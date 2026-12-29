import { prisma } from '../db';
import { getActiveBrandAndAccounts } from './accountResolver';

export interface ClosureChecklist {
  pendingConflictsCount: number;
  igMetricsCount: number;
  fbMetricsCount: number;
  dailyMetricsCount: number;
  hasAudience: boolean;
  goalsCount: number;
  cronopostCount: number;
  unlinkedCronopostCount: number;
}

export interface MonthClosureDetail {
  monthKey: string;
  isLocked: boolean;
  lockedAt: string | null;
  lockedByUserId: string | null;
  notes: string | null;
  updatedAt: string | null;
  checklist: ClosureChecklist;
}

function createMonthLockedError(monthKeys: string[], contextLabel?: string): Error & { statusCode: number } {
  const list = Array.from(new Set(monthKeys)).sort().join(', ');
  const prefix = contextLabel ? `${contextLabel}: ` : '';
  const err = new Error(
    `${prefix}el mes ${list} está cerrado (bloqueado para edición o reimportación). Reabre el cierre mensual en "Objetivos & Grid Mensual" si necesitas modificarlo.`
  ) as Error & { statusCode: number };
  err.statusCode = 409;
  return err;
}

export async function getLockedMonthsSet(brandId?: string, monthKeys?: string[]): Promise<Set<string>> {
  const targetBrandId = brandId || (await getActiveBrandAndAccounts()).brand.id;
  const rows = await prisma.monthlyClosure.findMany({
    where: {
      brandId: targetBrandId,
      isLocked: true,
      ...(monthKeys && monthKeys.length > 0 ? { monthKey: { in: monthKeys } } : {})
    },
    select: { monthKey: true }
  });
  return new Set(rows.map((r) => r.monthKey));
}

export async function assertMonthNotLocked(monthKey: string, actionLabel?: string): Promise<void> {
  if (!monthKey) return;
  const locked = await getLockedMonthsSet(undefined, [monthKey]);
  if (locked.has(monthKey)) {
    throw createMonthLockedError([monthKey], actionLabel);
  }
}

export async function assertNoLockedMonths(monthKeys: string[], contextLabel?: string): Promise<void> {
  const unique = Array.from(new Set(monthKeys.filter(Boolean)));
  if (unique.length === 0) return;
  const locked = await getLockedMonthsSet(undefined, unique);
  const colliding = unique.filter((m) => locked.has(m));
  if (colliding.length > 0) {
    throw createMonthLockedError(colliding, contextLabel);
  }
}

export async function listYearClosures(year: string, brandId?: string) {
  const targetBrandId = brandId || (await getActiveBrandAndAccounts()).brand.id;
  return prisma.monthlyClosure.findMany({
    where: {
      brandId: targetBrandId,
      monthKey: { startsWith: `${year}-` }
    },
    orderBy: { monthKey: 'asc' }
  });
}

export async function getMonthClosureDetail(monthKey: string): Promise<MonthClosureDetail> {
  const { brand, igAccount, fbAccount } = await getActiveBrandAndAccounts();
  const activeAccountIds = [igAccount?.id, fbAccount?.id].filter(Boolean) as string[];

  const [
    closureRow,
    pendingConflictsCount,
    igMetricsCount,
    fbMetricsCount,
    dailyMetricsCount,
    demoCount,
    dailyDemoCount,
    goalsCount,
    cronopostCount,
    unlinkedCronopostCount
  ] = await Promise.all([
    prisma.monthlyClosure.findUnique({
      where: { brandId_monthKey: { brandId: brand.id, monthKey } }
    }),
    prisma.metricConflict.count({
      where: { monthKey, status: 'pending', socialAccountId: { in: activeAccountIds } }
    }),
    igAccount
      ? prisma.monthlyAccountMetric.count({ where: { socialAccountId: igAccount.id, monthKey } })
      : Promise.resolve(0),
    fbAccount
      ? prisma.monthlyAccountMetric.count({ where: { socialAccountId: fbAccount.id, monthKey } })
      : Promise.resolve(0),
    prisma.dailyAccountMetric.count({
      where: { monthKey, socialAccountId: { in: activeAccountIds } }
    }),
    igAccount
      ? prisma.audienceDemographic.count({ where: { socialAccountId: igAccount.id, monthKey } })
      : Promise.resolve(0),
    igAccount
      ? prisma.dailyAudienceSnapshot.count({ where: { socialAccountId: igAccount.id, monthKey } })
      : Promise.resolve(0),
    prisma.monthlyGoal.count({ where: { brandId: brand.id, monthKey } }),
    prisma.cronopostEntry.count({ where: { brandId: brand.id, monthKey } }),
    prisma.cronopostEntry.count({ where: { brandId: brand.id, monthKey, contentItemId: null } })
  ]);

  return {
    monthKey,
    isLocked: Boolean(closureRow?.isLocked),
    lockedAt: closureRow?.lockedAt ? closureRow.lockedAt.toISOString() : null,
    lockedByUserId: closureRow?.lockedByUserId ?? null,
    notes: closureRow?.notes ?? null,
    updatedAt: closureRow?.updatedAt ? closureRow.updatedAt.toISOString() : null,
    checklist: {
      pendingConflictsCount,
      igMetricsCount,
      fbMetricsCount,
      dailyMetricsCount,
      hasAudience: demoCount > 0 || dailyDemoCount > 0,
      goalsCount,
      cronopostCount,
      unlinkedCronopostCount
    }
  };
}

export async function setMonthClosureLock(params: {
  monthKey: string;
  isLocked: boolean;
  notes?: string | null;
  lockedByUserId?: string | null;
}): Promise<MonthClosureDetail> {
  if (!/^\d{4}-\d{2}$/.test(params.monthKey)) {
    throw new Error('Formato de mes inválido. Usa YYYY-MM (ej. 2026-11).');
  }

  const { brand } = await getActiveBrandAndAccounts();
  const cleanNotes = params.notes !== undefined ? (params.notes?.trim() || null) : undefined;

  await prisma.monthlyClosure.upsert({
    where: { brandId_monthKey: { brandId: brand.id, monthKey: params.monthKey } },
    update: {
      isLocked: params.isLocked,
      lockedAt: params.isLocked ? new Date() : null,
      lockedByUserId: params.isLocked ? params.lockedByUserId ?? null : null,
      ...(cleanNotes !== undefined ? { notes: cleanNotes } : {})
    },
    create: {
      brandId: brand.id,
      monthKey: params.monthKey,
      isLocked: params.isLocked,
      lockedAt: params.isLocked ? new Date() : null,
      lockedByUserId: params.isLocked ? params.lockedByUserId ?? null : null,
      notes: cleanNotes ?? null
    }
  });

  return getMonthClosureDetail(params.monthKey);
}
