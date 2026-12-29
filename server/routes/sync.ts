import { FastifyInstance } from 'fastify';
import { prisma } from '../db';
import { processMetaCsvImport } from '../services/csvImporter';
import { importCronopostFile } from '../services/cronopostImporter';
import {
  getPublicMetaStatus,
  saveLocalMetaEnvConfig,
  testMetaConnection
} from '../services/metaClient';
import { getRuntimeMetaCredentials } from '../services/syncConfigService';
import {
  evaluateAndMaybeRunScheduled,
  getSchedulerStatusSummary,
  launchExtractionRun
} from '../services/scheduler';
import { resolveMetricConflict } from '../services/conflictService';

export async function syncRoutes(fastify: FastifyInstance) {
  fastify.get('/api/sync/meta/status', async () => {
    return getPublicMetaStatus();
  });

  fastify.post<{
    Body: {
      graphVersion?: string;
      pageId?: string;
      igAccountId?: string;
      accessToken?: string;
      isEnabled?: boolean;
      syncScope?: 'snapshots_only' | 'full_current_month';
      windowStartMinute?: number;
      windowEndMinute?: number;
      cutoffHour?: number;
      retryIntervalMinutes?: number;
      rollingLookbackDays?: number;
      cronSecret?: string;
    };
  }>('/api/sync/meta/config', async (req) => {
    return saveLocalMetaEnvConfig(req.body);
  });

  fastify.post('/api/sync/meta/test', async () => {
    return await testMetaConnection();
  });

  fastify.get('/api/sync/scheduler/status', async () => {
    return getSchedulerStatusSummary();
  });

  fastify.post<{
    Headers: { 'x-cron-secret'?: string };
    Querystring: { secret?: string };
  }>('/api/sync/scheduler/tick', async (req, reply) => {
    const cfg = await getRuntimeMetaCredentials();
    const provided = (req.headers['x-cron-secret'] || req.query.secret || '').toString().trim();
    if (!cfg.cronSecret || provided !== cfg.cronSecret) {
      return reply.status(401).send({ error: 'Token cron no autorizado (x-cron-secret inválido).' });
    }
    return evaluateAndMaybeRunScheduled('external_cron');
  });

  fastify.post<{
    Body: {
      mode?: 'snapshots_only' | 'daily_auto' | 'custom_range';
      monthKey?: string;
      startDate?: string;
      endDate?: string;
      platforms?: Array<'instagram' | 'facebook'>;
    };
  }>('/api/sync/meta/extract', async (req, reply) => {
    const run = await launchExtractionRun({
      triggerType: 'manual',
      mode: req.body?.mode,
      monthKey: req.body?.monthKey,
      startDate: req.body?.startDate,
      endDate: req.body?.endDate,
      platforms:
        req.body?.platforms && req.body.platforms.length > 0
          ? req.body.platforms
          : ['instagram', 'facebook']
    });
    return reply.status(202).send({ accepted: true, run });
  });

  fastify.get<{ Querystring: { limit?: string; status?: string } }>('/api/sync/runs', async (req) => {
    const limit = Math.max(1, Math.min(100, Number(req.query.limit || 30)));
    const statusFilter = req.query.status && req.query.status !== 'all' ? req.query.status : undefined;
    const runs = await prisma.extractionRun.findMany({
      where: statusFilter ? { status: statusFilter } : undefined,
      orderBy: { startedAt: 'desc' },
      take: limit
    });
    return { runs };
  });

  fastify.get<{ Params: { id: string } }>('/api/sync/runs/:id/logs', async (req) => {
    const [run, logs] = await Promise.all([
      prisma.extractionRun.findUnique({ where: { id: req.params.id } }),
      prisma.syncLogEntry.findMany({
        where: { runId: req.params.id },
        orderBy: { createdAt: 'asc' },
        take: 400
      })
    ]);
    return { run, logs };
  });

  fastify.get<{ Querystring: { level?: string; limit?: string } }>('/api/sync/logs/recent', async (req) => {
    const limit = Math.max(1, Math.min(300, Number(req.query.limit || 120)));
    const levelFilter = req.query.level && req.query.level !== 'all' ? req.query.level : undefined;
    const logs = await prisma.syncLogEntry.findMany({
      where: levelFilter ? { level: levelFilter } : undefined,
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: {
        run: {
          select: { triggerType: true, operationalDate: true, status: true }
        }
      }
    });
    return { logs };
  });

  fastify.get<{ Querystring: { status?: string } }>('/api/sync/conflicts', async (req) => {
    const status = req.query.status;
    const conflicts = await prisma.metricConflict.findMany({
      where: status && status !== 'all' ? { status } : undefined,
      orderBy: [{ status: 'asc' }, { monthKey: 'desc' }, { updatedAt: 'desc' }],
      take: 100
    });
    return { conflicts };
  });

  fastify.post<{
    Params: { id: string };
    Body: { decision: 'kept_existing' | 'accepted_incoming'; note?: string };
  }>('/api/sync/conflicts/:id/resolve', async (req) => {
    const decision = req.body.decision === 'accepted_incoming' ? 'accepted_incoming' : 'kept_existing';
    const updated = await resolveMetricConflict(req.params.id, decision, { note: req.body.note });
    return { conflict: updated };
  });

  fastify.post('/api/import/csv', async (req, reply) => {
    const file = await req.file();
    if (!file) {
      return reply.status(400).send({ error: 'Debes adjuntar un archivo CSV.' });
    }
    const buffer = await file.toBuffer();
    const fields = file.fields as Record<string, { value?: string }>;
    const mode = fields.mode?.value === 'commit' ? 'commit' : 'preview';
    const platformHint = (fields.platform?.value as 'instagram' | 'facebook' | 'auto') || 'auto';
    const allowDuplicate = fields.allowDuplicate?.value === 'true';
    const defaultMonthKey = fields.defaultMonthKey?.value || undefined;

    return await processMetaCsvImport({
      fileName: file.filename,
      buffer,
      platformHint,
      mode,
      allowDuplicate,
      defaultMonthKey
    });
  });

  fastify.post('/api/import/cronopost', async (req, reply) => {
    const file = await req.file();
    if (!file) {
      return reply.status(400).send({ error: 'Debes adjuntar un archivo Excel (.xlsx) o CSV del Cronopost.' });
    }
    const buffer = await file.toBuffer();
    const fields = file.fields as Record<string, { value?: string }>;
    const mode = fields.mode?.value === 'commit' ? 'commit' : 'preview';
    const defaultYear = Number(fields.defaultYear?.value || 2026);
    const defaultMonthKey = fields.defaultMonthKey?.value || undefined;

    return await importCronopostFile({
      fileName: file.filename,
      buffer,
      defaultYear,
      defaultMonthKey,
      mode
    });
  });

  fastify.post('/api/sync/cleanup-pdf-reference', async () => {
    const [delMetrics, delSnaps, delDemo, delRaw] = await Promise.all([
      prisma.monthlyAccountMetric.deleteMany({ where: { sourceSystem: 'report_pdf_reference' } }),
      prisma.contentMetricSnapshot.deleteMany({ where: { sourceSystem: 'report_pdf_reference' } }),
      prisma.audienceDemographic.deleteMany({ where: { sourceSystem: 'report_pdf_reference' } }),
      prisma.rawExtraction.deleteMany({ where: { sourceType: 'pdf_reference' } })
    ]);

    const orphanItems = await prisma.contentItem.findMany({
      where: {
        externalMediaId: { startsWith: 'pdf-' },
        snapshots: { none: {} },
        adInvestments: { none: {} }
      },
      select: { id: true }
    });

    if (orphanItems.length > 0) {
      await prisma.contentItem.deleteMany({
        where: { id: { in: orphanItems.map((o) => o.id) } }
      });
    }

    return {
      removedMetrics: delMetrics.count,
      removedSnapshots: delSnaps.count,
      removedDemographics: delDemo.count,
      removedItems: orphanItems.length,
      removedExtractions: delRaw.count
    };
  });
}
