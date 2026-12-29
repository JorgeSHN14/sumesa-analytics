import { prisma } from '../db';

/**
 * Resuelve la marca y las cuentas sociales activas priorizando cuentas reales conectadas
 * sobre placeholders iniciales (`pending-*`).
 */
export async function getActiveBrandAndAccounts() {
  const brand = await prisma.brand.findFirst({ where: { slug: 'fideos-sumesa' } });
  if (!brand) throw new Error('Marca base Fideos Sumesa no inicializada.');

  const accounts = await prisma.socialAccount.findMany({
    where: { brandId: brand.id },
    orderBy: { createdAt: 'desc' }
  });

  const pickBest = (platform: 'instagram' | 'facebook') => {
    const candidates = accounts.filter((a) => a.platform === platform && a.isActive);
    const pool = candidates.length > 0 ? candidates : accounts.filter((a) => a.platform === platform);
    return pool.find((a) => !a.externalAccountId.startsWith('pending-')) ?? pool[0] ?? null;
  };

  return {
    brand,
    igAccount: pickBest('instagram'),
    fbAccount: pickBest('facebook')
  };
}

