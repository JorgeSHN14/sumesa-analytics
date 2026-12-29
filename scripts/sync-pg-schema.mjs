import fs from 'node:fs';
import path from 'node:path';

const rootDir = path.resolve(import.meta.dirname, '..');
const sqliteSchemaPath = path.join(rootDir, 'prisma', 'schema.prisma');
const pgSchemaPath = path.join(rootDir, 'prisma', 'schema.postgresql.prisma');

const raw = fs.readFileSync(sqliteSchemaPath, 'utf8');
const pgSchema = raw
  .replace('provider = "sqlite"', 'provider = "postgresql"')
  .replace(
    '// Esquema de datos Sumesa Analytics (Fase 1 SQLite local -> Migración directa a PostgreSQL en Fase 2)',
    '// AUTO-GENERADO desde prisma/schema.prisma para despliegue PostgreSQL (Railway / Render)'
  );

fs.writeFileSync(pgSchemaPath, pgSchema, 'utf8');
console.log('Sincronizado prisma/schema.postgresql.prisma correctamente.');
