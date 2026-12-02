import { FastifyInstance } from 'fastify';
import { prisma } from '../db';
import { processMetaCsvImport } from '../services/csvImporter';
import { importCronopostFile } from '../services/cronopostImporter';
import {
  getPublicMetaStatus,
  saveLocalMetaEnvConfig,
  syncFromMetaApi,
  testMetaConnection
} from '../services/metaClient';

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
    };
  }>('/api/sync/meta/config', async (req) => {
    return saveLocalMetaEnvConfig(req.body);
  });

  fastify.post('/api/sync/meta/test', async () => {
    return await testMetaConnection();
  });

  fastify.post<{
    Body: {
      monthKey?: string;
      startDate?: string;
      endDate?: string;
      platforms?: Array<'instagram' | 'facebook'>;
    };
  }>('/api/sync/meta/extract', async (req) => {
    return await syncFromMetaApi({
      monthKey: req.body.monthKey,
      startDate: req.body.startDate,
      endDate: req.body.endDate,
      platforms: req.body.platforms && req.body.platforms.length > 0 ? req.body.platforms : ['instagram', 'facebook']
    });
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

  // Limpia los datos de referencia del PDF (report_pdf_reference) cuando el usuario ya cargó sus CSV o Meta API reales
  fastify.post('/api/sync/cleanup-pdf-reference', async () => {
    const [delMetrics, delSnaps, delDemo, delRaw] = await Promise.all([
      prisma.monthlyAccountMetric.deleteMany({ where: { sourceSystem: 'report_pdf_reference' } }),
      prisma.contentMetricSnapshot.deleteMany({ where: { sourceSystem: 'report_pdf_reference' } }),
      prisma.audienceDemographic.deleteMany({ where: { sourceSystem: 'report_pdf_reference' } }),
      prisma.rawExtraction.deleteMany({ where: { sourceType: 'pdf_reference' } })
    ]);

    // Eliminar solo ContentItem huérfanos que eran del seed PDF y no tienen snapshots reales ni inversiones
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
