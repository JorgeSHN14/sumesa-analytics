import { FastifyInstance } from 'fastify';
import { prisma } from '../db';
import { calcNetFollowerGrowth } from '../services/metricsEngine';
import { deriveShortCreatorAlias, parsePlannedDate } from '../services/cronopostImporter';
import { getActiveBrandAndAccounts } from '../services/accountResolver';
import {
  assertMonthNotLocked,
  getMonthClosureDetail,
  listYearClosures,
  setMonthClosureLock
} from '../services/closureService';

export async function editorialRoutes(fastify: FastifyInstance) {
  // Crear / actualizar meta mensual
  fastify.post<{
    Body: {
      monthKey: string;
      platform?: string;
      metricKey: string;
      label: string;
      targetBase: number;
      targetGrowth?: number | null;
      unit?: 'count' | 'percent';
    };
  }>('/api/editorial/goals', async (req) => {
    const brand = await prisma.brand.findFirst({ where: { slug: 'fideos-sumesa' } });
    if (!brand) throw new Error('Marca base no encontrada.');
    await assertMonthNotLocked(req.body.monthKey, 'Guardar meta mensual');
    const platform = req.body.platform || 'instagram';

    const goal = await prisma.monthlyGoal.upsert({
      where: {
        brandId_monthKey_platform_metricKey: {
          brandId: brand.id,
          monthKey: req.body.monthKey,
          platform,
          metricKey: req.body.metricKey
        }
      },
      update: {
        label: req.body.label,
        targetBase: Number(req.body.targetBase),
        targetGrowth: req.body.targetGrowth !== undefined && req.body.targetGrowth !== null ? Number(req.body.targetGrowth) : null,
        unit: req.body.unit || 'count'
      },
      create: {
        brandId: brand.id,
        monthKey: req.body.monthKey,
        platform,
        metricKey: req.body.metricKey,
        label: req.body.label,
        targetBase: Number(req.body.targetBase),
        targetGrowth: req.body.targetGrowth !== undefined && req.body.targetGrowth !== null ? Number(req.body.targetGrowth) : null,
        unit: req.body.unit || 'count'
      }
    });

    return { goal };
  });

  // Actualizar metadatos editoriales de una pieza (Creador, Territorio/Pilar, Producto/SKU, Rol, Distribución)
  fastify.patch<{
    Params: { id: string };
    Body: {
      creatorId?: string | null;
      territory?: string | null;
      productSku?: string | null;
      role?: string | null;
      titleOrTopic?: string | null;
      distribution?: string;
    };
  }>('/api/editorial/content/:id', async (req) => {
    const existing = await prisma.contentItem.findUnique({ where: { id: req.params.id }, select: { monthKey: true } });
    if (!existing) throw new Error('Publicación no encontrada.');
    await assertMonthNotLocked(existing.monthKey, 'Editar metadatos de publicación');
    const updated = await prisma.contentItem.update({
      where: { id: req.params.id },
      data: {
        creatorId: req.body.creatorId !== undefined ? req.body.creatorId : undefined,
        territory: req.body.territory !== undefined ? req.body.territory : undefined,
        productSku: req.body.productSku !== undefined ? req.body.productSku : undefined,
        role: req.body.role !== undefined ? req.body.role : undefined,
        titleOrTopic: req.body.titleOrTopic !== undefined ? req.body.titleOrTopic : undefined,
        distribution: req.body.distribution !== undefined ? req.body.distribution : undefined
      },
      include: { creator: true }
    });
    return { item: updated };
  });

  // Vincular o desvincular manualmente una fila del Cronopost con una publicación real
  fastify.post<{
    Params: { id: string };
    Body: { contentItemId: string | null };
  }>('/api/editorial/cronopost/:id/link', async (req) => {
    const entry = await prisma.cronopostEntry.findUnique({ where: { id: req.params.id } });
    if (!entry) throw new Error('Fila de Cronopost no encontrada.');
    await assertMonthNotLocked(entry.monthKey, 'Vincular fila del Cronopost');

    const updated = await prisma.cronopostEntry.update({
      where: { id: req.params.id },
      data: {
        contentItemId: req.body.contentItemId,
        matchStatus: req.body.contentItemId ? 'confirmed' : 'unmatched',
        matchConfidence: req.body.contentItemId ? 1 : null
      }
    });

    if (req.body.contentItemId) {
      await prisma.contentItem.update({
        where: { id: req.body.contentItemId },
        data: {
          creatorId: entry.creatorId ?? undefined,
          territory: entry.territory ?? undefined,
          productSku: entry.productSku ?? undefined,
          role: entry.role ?? undefined
        }
      });
    }

    return { entry: updated };
  });

  // Crear nueva fila del Cronopost manualmente desde la interfaz
  fastify.post<{
    Body: {
      monthKey: string;
      weekRange?: string | null;
      territory?: string | null;
      personajeRaw: string;
      role?: string | null;
      formatPlanned?: string | null;
      productSku?: string | null;
      contentTopic: string;
      executionFocus?: string | null;
      ctaSuggested?: string | null;
      kpiPrincipal?: string | null;
      plannedDateLabel?: string | null;
      editorialStatus?: string | null;
      manualResult?: string | null;
    };
  }>('/api/editorial/cronopost', async (req) => {
    const brand = await prisma.brand.findFirst({ where: { slug: 'fideos-sumesa' } });
    if (!brand) throw new Error('Marca base no encontrada.');
    await assertMonthNotLocked(req.body.monthKey, 'Crear fila del Cronopost');

    const personaje = (req.body.personajeRaw || 'Marca').trim();
    const alias = deriveShortCreatorAlias(personaje);
    const creator = await prisma.creator.upsert({
      where: { brandId_fullName: { brandId: brand.id, fullName: personaje } },
      update: {},
      create: {
        brandId: brand.id,
        fullName: personaje,
        displayName: alias,
        isInternal: personaje.toLowerCase() === 'marca'
      }
    });

    const months = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];
    const mIdx = Number(req.body.monthKey.split('-')[1]) - 1;
    const monthLabel = months[mIdx] || req.body.monthKey;
    const parsedDate = parsePlannedDate(req.body.plannedDateLabel || undefined, req.body.monthKey);

    const entry = await prisma.cronopostEntry.create({
      data: {
        brandId: brand.id,
        monthKey: req.body.monthKey,
        monthLabel,
        weekRange: req.body.weekRange || null,
        territory: req.body.territory || null,
        creatorId: creator.id,
        personajeRaw: personaje,
        role: req.body.role || null,
        formatPlanned: req.body.formatPlanned || null,
        productSku: req.body.productSku || null,
        contentTopic: req.body.contentTopic,
        executionFocus: req.body.executionFocus || null,
        ctaSuggested: req.body.ctaSuggested || null,
        kpiPrincipal: req.body.kpiPrincipal || null,
        plannedDateLabel: parsedDate.label || req.body.plannedDateLabel || null,
        plannedDate: parsedDate.date,
        editorialStatus: req.body.editorialStatus || 'Planificado',
        manualResult: req.body.manualResult || null,
        matchStatus: 'unmatched'
      }
    });

    return { entry };
  });

  // Editar cualquier campo de una fila del Cronopost
  fastify.patch<{
    Params: { id: string };
    Body: {
      monthKey?: string;
      weekRange?: string | null;
      territory?: string | null;
      personajeRaw?: string;
      role?: string | null;
      formatPlanned?: string | null;
      productSku?: string | null;
      contentTopic?: string;
      executionFocus?: string | null;
      ctaSuggested?: string | null;
      kpiPrincipal?: string | null;
      plannedDateLabel?: string | null;
      editorialStatus?: string | null;
      manualResult?: string | null;
    };
  }>('/api/editorial/cronopost/:id', async (req) => {
    const existing = await prisma.cronopostEntry.findUnique({ where: { id: req.params.id } });
    if (!existing) throw new Error('Fila de Cronopost no encontrada.');

    const targetMonthKey = req.body.monthKey || existing.monthKey;
    await assertMonthNotLocked(existing.monthKey, 'Editar fila del Cronopost');
    if (targetMonthKey !== existing.monthKey) {
      await assertMonthNotLocked(targetMonthKey, 'Mover fila del Cronopost');
    }
    let creatorId = existing.creatorId;
    if (req.body.personajeRaw !== undefined) {
      const personaje = req.body.personajeRaw.trim() || 'Marca';
      const alias = deriveShortCreatorAlias(personaje);
      const creator = await prisma.creator.upsert({
        where: { brandId_fullName: { brandId: existing.brandId, fullName: personaje } },
        update: {},
        create: {
          brandId: existing.brandId,
          fullName: personaje,
          displayName: alias,
          isInternal: personaje.toLowerCase() === 'marca'
        }
      });
      creatorId = creator.id;
    }

    const parsedDate =
      req.body.plannedDateLabel !== undefined
        ? parsePlannedDate(req.body.plannedDateLabel || undefined, targetMonthKey)
        : null;

    const updated = await prisma.cronopostEntry.update({
      where: { id: req.params.id },
      data: {
        monthKey: targetMonthKey,
        weekRange: req.body.weekRange !== undefined ? req.body.weekRange : undefined,
        territory: req.body.territory !== undefined ? req.body.territory : undefined,
        creatorId,
        personajeRaw: req.body.personajeRaw !== undefined ? req.body.personajeRaw : undefined,
        role: req.body.role !== undefined ? req.body.role : undefined,
        formatPlanned: req.body.formatPlanned !== undefined ? req.body.formatPlanned : undefined,
        productSku: req.body.productSku !== undefined ? req.body.productSku : undefined,
        contentTopic: req.body.contentTopic !== undefined ? req.body.contentTopic : undefined,
        executionFocus: req.body.executionFocus !== undefined ? req.body.executionFocus : undefined,
        ctaSuggested: req.body.ctaSuggested !== undefined ? req.body.ctaSuggested : undefined,
        kpiPrincipal: req.body.kpiPrincipal !== undefined ? req.body.kpiPrincipal : undefined,
        plannedDateLabel: req.body.plannedDateLabel !== undefined ? req.body.plannedDateLabel : undefined,
        plannedDate: parsedDate ? parsedDate.date : undefined,
        editorialStatus: req.body.editorialStatus !== undefined ? req.body.editorialStatus : undefined,
        manualResult: req.body.manualResult !== undefined ? req.body.manualResult : undefined
      }
    });

    if (updated.contentItemId) {
      await prisma.contentItem.update({
        where: { id: updated.contentItemId },
        data: {
          creatorId: updated.creatorId ?? undefined,
          territory: updated.territory ?? undefined,
          productSku: updated.productSku ?? undefined,
          role: updated.role ?? undefined
        }
      });
    }

    return { entry: updated };
  });

  // Eliminar una fila del Cronopost
  fastify.delete<{ Params: { id: string } }>('/api/editorial/cronopost/:id', async (req) => {
    const existing = await prisma.cronopostEntry.findUnique({ where: { id: req.params.id } });
    if (!existing) throw new Error('Fila de Cronopost no encontrada.');
    await assertMonthNotLocked(existing.monthKey, 'Eliminar fila del Cronopost');
    await prisma.cronopostEntry.delete({ where: { id: req.params.id } });
    return { deleted: true };
  });

  // Registrar inversión en pauta / boost sobre una publicación o fila del Cronopost
  fastify.post<{
    Body: {
      monthKey: string;
      contentItemId?: string | null;
      cronopostEntryId?: string | null;
      platform: 'instagram' | 'facebook' | 'both';
      amountUsd: number;
      startDate?: string | null;
      endDate?: string | null;
      objective?: string | null;
      audienceNote?: string | null;
      paidViews?: number | null;
      paidReach?: number | null;
      details?: string | null;
    };
  }>('/api/editorial/ad-investments', async (req) => {
    await assertMonthNotLocked(req.body.monthKey, 'Registrar inversión en pauta');
    const created = await prisma.adInvestment.create({
      data: {
        monthKey: req.body.monthKey,
        contentItemId: req.body.contentItemId || null,
        cronopostEntryId: req.body.cronopostEntryId || null,
        platform: req.body.platform,
        amountUsd: Number(req.body.amountUsd),
        startDate: req.body.startDate ? new Date(`${req.body.startDate}T00:00:00-05:00`) : null,
        endDate: req.body.endDate ? new Date(`${req.body.endDate}T23:59:59-05:00`) : null,
        objective: req.body.objective || null,
        audienceNote: req.body.audienceNote || null,
        paidViews: req.body.paidViews !== undefined && req.body.paidViews !== null ? Number(req.body.paidViews) : null,
        paidReach: req.body.paidReach !== undefined && req.body.paidReach !== null ? Number(req.body.paidReach) : null,
        details: req.body.details || null
      }
    });

    if (req.body.contentItemId) {
      await prisma.contentItem.update({
        where: { id: req.body.contentItemId },
        data: { distribution: 'boosted' }
      });
    }

    return { adInvestment: created };
  });

  fastify.delete<{ Params: { id: string } }>('/api/editorial/ad-investments/:id', async (req) => {
    const existing = await prisma.adInvestment.findUnique({ where: { id: req.params.id } });
    if (!existing) throw new Error('Registro de pauta no encontrado.');
    await assertMonthNotLocked(existing.monthKey, 'Eliminar inversión en pauta');

    await prisma.adInvestment.delete({ where: { id: req.params.id } });

    if (existing.contentItemId) {
      const remaining = await prisma.adInvestment.count({ where: { contentItemId: existing.contentItemId } });
      if (remaining === 0) {
        await prisma.contentItem.update({
          where: { id: existing.contentItemId },
          data: { distribution: 'organic' }
        });
      }
    }

    return { deleted: true };
  });

  // Carga manual puntual de indicadores del Panel Profesional (ej. altas/bajas si Meta API restringe histórico)
  fastify.post<{
    Body: {
      monthKey: string;
      platform: 'instagram' | 'facebook';
      sourceScope: string;
      metrics: Record<string, number | null>;
    };
  }>('/api/editorial/panel-manual', async (req) => {
    await assertMonthNotLocked(req.body.monthKey, 'Actualizar panel manual');
    const { igAccount, fbAccount } = await getActiveBrandAndAccounts();
    const account = req.body.platform === 'instagram' ? igAccount : fbAccount;
    if (!account) throw new Error(`Cuenta ${req.body.platform} no encontrada.`);

    const payload = { ...req.body.metrics };
    if (payload.follows !== undefined && payload.unfollows !== undefined) {
      payload.net_growth = calcNetFollowerGrowth(payload.follows, payload.unfollows);
    }

    let updated = 0;
    for (const [metricKey, val] of Object.entries(payload)) {
      if (val === undefined) continue;
      await prisma.monthlyAccountMetric.upsert({
        where: {
          socialAccountId_monthKey_sourceScope_metricKey: {
            socialAccountId: account.id,
            monthKey: req.body.monthKey,
            sourceScope: req.body.sourceScope,
            metricKey
          }
        },
        update: {
          metricValue: val,
          dataStatus: val === null ? 'no_data' : 'real',
          sourceSystem: 'manual'
        },
        create: {
          socialAccountId: account.id,
          monthKey: req.body.monthKey,
          platform: req.body.platform,
          sourceScope: req.body.sourceScope,
          metricKey,
          metricValue: val,
          dataStatus: val === null ? 'no_data' : 'real',
          sourceSystem: 'manual'
        }
      });
      updated++;
    }

    return { updated };
  });

  // Carga manual / ajuste de Audiencia IG (Idioma, Horarios activos o demografía desde app móvil)
  fastify.post<{
    Body: {
      monthKey: string;
      gender?: { womenPct?: number | null; menPct?: number | null };
      country?: { name?: string; percentage?: number | null };
      language?: { name?: string; percentage?: number | null };
      activeHours?: { daysLabel?: string; timeSlotLabel?: string };
      ageDistribution?: Record<string, number | null>;
    };
  }>('/api/editorial/audience-manual', async (req) => {
    await assertMonthNotLocked(req.body.monthKey, 'Actualizar audiencia manual');
    const { igAccount } = await getActiveBrandAndAccounts();
    if (!igAccount) throw new Error('Cuenta de Instagram no encontrada.');

    const { monthKey, gender, country, language, activeHours, ageDistribution } = req.body;
    let updated = 0;

    const upsertDemo = async (
      dimension: string,
      segmentKey: string,
      percentage: number | null,
      highlightNote?: string | null
    ) => {
      await prisma.audienceDemographic.upsert({
        where: {
          socialAccountId_monthKey_dimension_segmentKey: {
            socialAccountId: igAccount.id,
            monthKey,
            dimension,
            segmentKey
          }
        },
        update: {
          percentage,
          highlightNote: highlightNote ?? null,
          countValue: null,
          denominatorTotal: null,
          sourceSystem: 'manual'
        },
        create: {
          socialAccountId: igAccount.id,
          monthKey,
          dimension,
          segmentKey,
          percentage,
          highlightNote: highlightNote ?? null,
          sourceSystem: 'manual'
        }
      });
      updated += 1;
    };

    if (gender) {
      const hasWomen = typeof gender.womenPct === 'number' && !Number.isNaN(gender.womenPct);
      const hasMen = typeof gender.menPct === 'number' && !Number.isNaN(gender.menPct);
      if (hasWomen) await upsertDemo('gender', 'Mujeres', Number(gender.womenPct!.toFixed(1)));
      if (hasMen) await upsertDemo('gender', 'Hombres', Number(gender.menPct!.toFixed(1)));
      if (hasWomen && hasMen && gender.womenPct! + gender.menPct! >= 98) {
        await prisma.audienceDemographic.deleteMany({
          where: {
            socialAccountId: igAccount.id,
            monthKey,
            dimension: 'gender',
            segmentKey: { in: ['U', 'No especificado'] }
          }
        });
      }
    }

    if (country?.name?.trim() && typeof country.percentage === 'number' && !Number.isNaN(country.percentage)) {
      await upsertDemo('country', country.name.trim(), Number(country.percentage.toFixed(1)));
    }

    if (language?.name?.trim() && typeof language.percentage === 'number' && !Number.isNaN(language.percentage)) {
      await prisma.audienceDemographic.deleteMany({
        where: { socialAccountId: igAccount.id, monthKey, dimension: 'language' }
      });
      await upsertDemo('language', language.name.trim(), Number(language.percentage.toFixed(1)));
    }

    if (activeHours?.daysLabel?.trim()) {
      await prisma.audienceDemographic.deleteMany({
        where: { socialAccountId: igAccount.id, monthKey, dimension: 'active_hours' }
      });
      await upsertDemo(
        'active_hours',
        activeHours.daysLabel.trim(),
        null,
        activeHours.timeSlotLabel?.trim() || null
      );
    }

    if (ageDistribution) {
      for (const [bracket, pct] of Object.entries(ageDistribution)) {
        if (typeof pct === 'number' && !Number.isNaN(pct)) {
          await upsertDemo('age', bracket, Number(pct.toFixed(1)));
        }
      }
    }

    return { updated };
  });

  // Consultar cierres mensuales del año y detalle del mes activo
  fastify.get<{ Querystring: { year?: string } }>('/api/editorial/closures', async (req) => {
    const year = req.query.year || '2026';
    const rows = await listYearClosures(year);
    return { year, closures: rows };
  });

  fastify.get<{ Params: { monthKey: string } }>('/api/editorial/closures/:monthKey', async (req) => {
    return getMonthClosureDetail(req.params.monthKey);
  });

  // Cerrar (bloquear) o reabrir un mes
  fastify.post<{
    Params: { monthKey: string };
    Body: { isLocked: boolean; notes?: string | null };
  }>('/api/editorial/closures/:monthKey/lock', async (req) => {
    const detail = await setMonthClosureLock({
      monthKey: req.params.monthKey,
      isLocked: Boolean(req.body?.isLocked),
      notes: req.body?.notes
    });
    return { closure: detail };
  });
}
