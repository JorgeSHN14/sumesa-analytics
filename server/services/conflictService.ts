import { prisma } from '../db';
import { assertMonthNotLocked } from './closureService';

const METRIC_LABELS: Record<string, string> = {
  views: 'Visualizaciones',
  reach: 'Alcance',
  interactions: 'Interacciones',
  profile_visits: 'Visitas al perfil / página',
  followers_close: 'Seguidores al cierre',
  follows: 'Altas (Follows)',
  unfollows: 'Bajas (Unfollows)',
  net_growth: 'Crecimiento neto de seguidores',
  bio_link_taps: 'Clics en enlace de bio',
  views_followers: 'Visualizaciones de seguidores',
  views_non_followers: 'Visualizaciones de no seguidores',
  panel_viewers: 'Espectadores del panel (alcance ≤30d)',
  reels_views_approx: 'Vistas de Reels',
  posts_views: 'Vistas de Posts',
  stories_views: 'Vistas de Historias',
  reels_interactions_approx: 'Interacciones de Reels',
  video_3s_views: 'Reproducciones de video 3 s',
  posts_count: 'Cantidad de publicaciones'
};

export function describeSourceSystem(sourceSystem: string): string {
  switch (sourceSystem) {
    case 'manual':
      return 'Dato cargado o ajustado manualmente por el equipo (p. ej. panel móvil o corrección editorial directa).';
    case 'csv_business_suite':
      return 'Dato importado desde archivo CSV oficial descargado de Meta Business Suite.';
    case 'report_pdf_reference':
      return 'Dato histórico base tomado del reporte PDF de referencia.';
    case 'meta_api':
      return 'Dato extraído automáticamente desde Meta Graph API.';
    default:
      return `Origen registrado: ${sourceSystem}.`;
  }
}

export function buildIncomingExplanation(params: {
  targetType: 'monthly_metric' | 'audience_demographic';
  platform: string;
  metricKey: string;
  operationalDate: string;
  definitionVersion: string;
}): string {
  if (params.targetType === 'audience_demographic') {
    if (params.metricKey === 'Mujeres' || params.metricKey === 'Hombres') {
      return `Meta Graph API (${params.definitionVersion}) devuelve distribución de seguidores sobre el total incluyendo segmento "No especificado (U)", mientras el panel móvil suele dividir solo sobre género declarado. Capturado en fecha operativa ${params.operationalDate}.`;
    }
    return `Meta Graph API (${params.definitionVersion}) sobre ventana móvil de últimos 30 días, capturado en fecha operativa ${params.operationalDate}.`;
  }
  if (params.metricKey === 'followers_close' && params.platform === 'instagram') {
    return `Meta Graph API (${params.definitionVersion}) lee el stock vivo actual de seguidores de la cuenta al momento de la extracción (${params.operationalDate}), ya que Meta no expone histórico diario de followers_count en IG.`;
  }
  return `Valor calculado desde Meta Graph API (${params.definitionVersion}) en corte operativo ${params.operationalDate}.`;
}

export function isSignificantMetricDiff(a: number | null, b: number | null): boolean {
  if (a === null || b === null) return false;
  return Math.abs(a - b) > 0.05;
}

export async function recordConflictIfNeeded(params: {
  socialAccountId: string;
  extractionRunId?: string;
  targetType: 'monthly_metric' | 'audience_demographic';
  platform: 'instagram' | 'facebook';
  monthKey: string;
  sourceScope: string;
  metricKey: string;
  existingValue: number;
  existingSource: string;
  incomingValue: number;
  operationalDate: string;
  definitionVersion: string;
}) {
  const existingConflict = await prisma.metricConflict.findUnique({
    where: {
      socialAccountId_targetType_monthKey_sourceScope_metricKey: {
        socialAccountId: params.socialAccountId,
        targetType: params.targetType,
        monthKey: params.monthKey,
        sourceScope: params.sourceScope,
        metricKey: params.metricKey
      }
    }
  });

  // Si el usuario ya decidió conservar este mismo valor frente al mismo valor entrante, no volver a molestarlo
  if (
    existingConflict &&
    existingConflict.status === 'kept_existing' &&
    existingConflict.existingValue !== null &&
    existingConflict.incomingValue !== null &&
    !isSignificantMetricDiff(existingConflict.existingValue, params.existingValue) &&
    !isSignificantMetricDiff(existingConflict.incomingValue, params.incomingValue)
  ) {
    return { created: false, conflict: existingConflict };
  }

  const label =
    params.targetType === 'audience_demographic'
      ? `Audiencia (${params.sourceScope}): ${params.metricKey}`
      : METRIC_LABELS[params.metricKey] || params.metricKey;

  const conflict = await prisma.metricConflict.upsert({
    where: {
      socialAccountId_targetType_monthKey_sourceScope_metricKey: {
        socialAccountId: params.socialAccountId,
        targetType: params.targetType,
        monthKey: params.monthKey,
        sourceScope: params.sourceScope,
        metricKey: params.metricKey
      }
    },
    update: {
      extractionRunId: params.extractionRunId ?? null,
      metricLabel: label,
      existingValue: params.existingValue,
      existingSource: params.existingSource,
      existingExplanation: describeSourceSystem(params.existingSource),
      incomingValue: params.incomingValue,
      incomingSource: 'meta_api',
      incomingExplanation: buildIncomingExplanation({
        targetType: params.targetType,
        platform: params.platform,
        metricKey: params.metricKey,
        operationalDate: params.operationalDate,
        definitionVersion: params.definitionVersion
      }),
      incomingDefinition: params.definitionVersion,
      status: 'pending',
      resolvedAt: null,
      resolvedByUserId: null
    },
    create: {
      socialAccountId: params.socialAccountId,
      extractionRunId: params.extractionRunId ?? null,
      targetType: params.targetType,
      platform: params.platform,
      monthKey: params.monthKey,
      sourceScope: params.sourceScope,
      metricKey: params.metricKey,
      metricLabel: label,
      existingValue: params.existingValue,
      existingSource: params.existingSource,
      existingExplanation: describeSourceSystem(params.existingSource),
      incomingValue: params.incomingValue,
      incomingSource: 'meta_api',
      incomingExplanation: buildIncomingExplanation({
        targetType: params.targetType,
        platform: params.platform,
        metricKey: params.metricKey,
        operationalDate: params.operationalDate,
        definitionVersion: params.definitionVersion
      }),
      incomingDefinition: params.definitionVersion,
      status: 'pending'
    }
  });

  return { created: true, conflict };
}

export async function resolveMetricConflict(
  conflictId: string,
  decision: 'kept_existing' | 'accepted_incoming',
  options?: { userId?: string; note?: string }
) {
  const conflict = await prisma.metricConflict.findUnique({ where: { id: conflictId } });
  if (!conflict) throw new Error('Conflicto de métrica no encontrado.');

  if (decision === 'accepted_incoming') {
    await assertMonthNotLocked(conflict.monthKey, 'Aceptar cambio de conflicto');
  }

  await prisma.$transaction(async (tx) => {
    if (decision === 'accepted_incoming' && conflict.incomingValue !== null) {
      if (conflict.targetType === 'monthly_metric') {
        await tx.monthlyAccountMetric.upsert({
          where: {
            socialAccountId_monthKey_sourceScope_metricKey: {
              socialAccountId: conflict.socialAccountId,
              monthKey: conflict.monthKey,
              sourceScope: conflict.sourceScope,
              metricKey: conflict.metricKey
            }
          },
          update: {
            metricValue: conflict.incomingValue,
            sourceSystem: 'meta_api',
            definitionVersion: conflict.incomingDefinition ?? undefined,
            dataStatus: 'real',
            updatedByUserId: options?.userId ?? null
          },
          create: {
            socialAccountId: conflict.socialAccountId,
            monthKey: conflict.monthKey,
            platform: conflict.platform,
            sourceScope: conflict.sourceScope,
            metricKey: conflict.metricKey,
            metricValue: conflict.incomingValue,
            sourceSystem: 'meta_api',
            definitionVersion: conflict.incomingDefinition ?? undefined,
            dataStatus: 'real',
            updatedByUserId: options?.userId ?? null
          }
        });
      } else if (conflict.targetType === 'audience_demographic') {
        await tx.audienceDemographic.upsert({
          where: {
            socialAccountId_monthKey_dimension_segmentKey: {
              socialAccountId: conflict.socialAccountId,
              monthKey: conflict.monthKey,
              dimension: conflict.sourceScope,
              segmentKey: conflict.metricKey
            }
          },
          update: {
            percentage: conflict.incomingValue,
            sourceSystem: 'meta_api'
          },
          create: {
            socialAccountId: conflict.socialAccountId,
            monthKey: conflict.monthKey,
            dimension: conflict.sourceScope,
            segmentKey: conflict.metricKey,
            percentage: conflict.incomingValue,
            sourceSystem: 'meta_api'
          }
        });
      }
    }

    await tx.metricConflict.update({
      where: { id: conflictId },
      data: {
        status: decision,
        resolutionNote: options?.note ?? null,
        resolvedByUserId: options?.userId ?? null,
        resolvedAt: new Date()
      }
    });
  });

  return prisma.metricConflict.findUnique({ where: { id: conflictId } });
}
