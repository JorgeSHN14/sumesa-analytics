# Sumesa Analytics — Interfaz Estadística Meta (Facebook + Instagram)

Aplicación web local (Fase 1) para conectar con **Meta Graph API**, cargar históricos previos (CSV de Meta Business Suite y Excel/CSV del **Cronopost**), registrar inversión de pauta por publicación y visualizar todas las estadísticas del reporte mensual de **Fideos Sumesa**.

## Requisitos e Inicio Rápido

1. Abrir una terminal o hacer doble clic en `iniciar_dashboard.bat`.
2. Si se ejecuta manualmente desde consola:
   ```bat
   npm.cmd run build
   npm.cmd start
   ```
3. Abrir en el navegador: `http://127.0.0.1:3001` (en modo desarrollo con recarga en vivo: `npm.cmd run dev` -> `http://localhost:5173`).

## Paso a Paso para Conectar Meta API

1. Ingresa a **Meta API & Backfill** dentro de la interfaz web para ver la guía paso a paso integrada.
2. Configura `META_PAGE_ID`, `META_IG_ACCOUNT_ID` y `META_ACCESS_TOKEN` directamente desde el formulario de la interfaz (se guardan en `.env` local sin exponerse al navegador).
3. Pulsa **Probar conexión y descubrir IDs** y luego extrae datos por **Mes completo** o **Rango personalizado a demanda**.

## Despliegue en Línea (Railway o Render con PostgreSQL)

1. Crea una base de datos **PostgreSQL** gestionada dentro del mismo proyecto en Railway o Render y copia su `DATABASE_URL`.
2. Variables de entorno obligatorias en producción:
   - `DATABASE_URL` (PostgreSQL de Railway/Render)
   - `NODE_ENV=production`
   - `HOST=0.0.0.0`
   - `TIMEZONE=America/Guayaquil`
   - `TOKEN_ENCRYPTION_KEY` (cadena aleatoria larga para cifrar el token en BD)
   - `CRON_SECRET` (opcional pero recomendado para el cron externo en Render Free)
3. Comando de Build recomendado:
   ```sh
   npm install && npm run build:pg
   ```
4. Comando de Inicio recomendado:
   ```sh
   npm run start:pg
   ```
5. Si usas **Render Free** (que suspende el servidor cuando no hay tráfico), configura un cron externo cada 10 min entre `05:00` y `07:00 UTC` (`00:00–02:00 ECT`) apuntando a `POST https://tu-app.onrender.com/api/sync/scheduler/tick` con el header `x-cron-secret: <tu_CRON_SECRET>`. En **Railway** siempre activo o con servidor local encendido, el programador interno ejecuta las extracciones y reintentos automáticamente.

## Escalabilidad Futura (Preparada en Arquitectura)

- **Migración a servidor en línea:** `prisma/schema.postgresql.prisma` se mantiene sincronizado mediante `npm run db:pg:sync` para producción en PostgreSQL sin perder compatibilidad con SQLite local.
- **Usuarios, Roles y Seguridad (Fase 2):** credenciales cifradas con `AES-256-GCM` en `SyncScheduleConfig`; logs sanitizados en `SyncLogEntry`; tablas preparadas con `createdByUserId`, `updatedByUserId`, `triggeredByUserId`, `resolvedByUserId` y candados `MonthlyClosure`.
- **Generación de Reportes PPTX / PDF (Fase 3):** fórmulas deterministas en `server/services/metricsEngine.ts` + resolución explícita de conflictos en `MetricConflict`.
