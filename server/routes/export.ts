import { FastifyInstance } from 'fastify';
import {
  ExportCsvDataset,
  generateCsvExport,
  generateExcelWorkbook
} from '../services/exportService';

const VALID_DATASETS: ReadonlySet<string> = new Set([
  'monthly_summary',
  'ig_daily',
  'fb_daily',
  'content',
  'cronopost',
  'audience',
  'annual_grid'
]);

export async function exportRoutes(fastify: FastifyInstance) {
  fastify.get<{ Querystring: { month?: string; year?: string } }>(
    '/api/export/excel',
    async (req, reply) => {
      const monthKey = req.query.month || '2026-11';
      if (!/^\d{4}-\d{2}$/.test(monthKey)) {
        return reply.status(400).send({ error: 'Parámetro month inválido (usa YYYY-MM).' });
      }
      const { filename, buffer } = await generateExcelWorkbook({
        monthKey,
        year: req.query.year
      });

      return reply
        .header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
        .header('Content-Disposition', `attachment; filename="${filename}"`)
        .send(buffer);
    }
  );

  fastify.get<{ Querystring: { dataset?: string; month?: string; year?: string } }>(
    '/api/export/csv',
    async (req, reply) => {
      const dataset = (req.query.dataset || 'monthly_summary') as ExportCsvDataset;
      if (!VALID_DATASETS.has(dataset)) {
        return reply.status(400).send({
          error: `Dataset CSV inválido '${dataset}'. Opciones: ${Array.from(VALID_DATASETS).join(', ')}.`
        });
      }
      const monthKey = req.query.month || '2026-11';
      if (!/^\d{4}-\d{2}$/.test(monthKey)) {
        return reply.status(400).send({ error: 'Parámetro month inválido (usa YYYY-MM).' });
      }

      const { filename, content } = await generateCsvExport({
        dataset,
        monthKey,
        year: req.query.year
      });

      return reply
        .header('Content-Type', 'text/csv; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="${filename}"`)
        .send(content);
    }
  );
}
