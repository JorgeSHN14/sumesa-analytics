import 'dotenv/config';
import path from 'node:path';
import fs from 'node:fs';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { initDatabasePragmas } from './db';
import { dashboardRoutes } from './routes/dashboard';
import { editorialRoutes } from './routes/editorial';
import { exportRoutes } from './routes/export';
import { syncRoutes } from './routes/sync';
import { startBackgroundScheduler } from './services/scheduler';

async function start() {
  await initDatabasePragmas();

  const fastify = Fastify({ logger: true });

  await fastify.register(cors, { origin: true });
  await fastify.register(multipart, { limits: { fileSize: 25 * 1024 * 1024 } });

  fastify.setErrorHandler((error, _req, reply) => {
    fastify.log.error(error);
    const errObj = error as { statusCode?: number; message?: string };
    const status = errObj?.statusCode || 400;
    reply.status(status).send({ error: errObj?.message || 'Error inesperado en el servidor.' });
  });

  fastify.get('/api/health', async () => ({
    ok: true,
    service: 'sumesa-analytics-api',
    timestamp: new Date().toISOString()
  }));

  await fastify.register(dashboardRoutes);
  await fastify.register(editorialRoutes);
  await fastify.register(exportRoutes);
  await fastify.register(syncRoutes);

  const clientDist = path.resolve(process.cwd(), 'dist', 'client');
  if (fs.existsSync(clientDist)) {
    await fastify.register(fastifyStatic, {
      root: clientDist,
      prefix: '/'
    });
    fastify.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) {
        return reply.status(404).send({ error: 'Endpoint no encontrado.' });
      }
      return reply.sendFile('index.html');
    });
  }

  const port = Number(process.env.PORT || 3001);
  const isCloudEnv =
    process.env.NODE_ENV === 'production' ||
    Boolean(process.env.RAILWAY_ENVIRONMENT || process.env.RENDER);
  const host = process.env.HOST || (isCloudEnv ? '0.0.0.0' : '127.0.0.1');
  await fastify.listen({ port, host });
  console.log(`Sumesa Analytics API escuchando en http://${host}:${port}`);

  startBackgroundScheduler();
}

start().catch((err) => {
  console.error(err);
  process.exit(1);
});
