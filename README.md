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

## Escalabilidad Futura (Preparada en Arquitectura)

- **Migración a servidor en línea:** cambiar `provider = "sqlite"` a `provider = "postgresql"` y `DATABASE_URL` en `prisma/schema.prisma` / `.env`.
- **Usuarios, Roles y Seguridad (Fase 2):** credenciales estrictamente en backend; tablas y columnas preparadas con `createdByUserId` / `updatedByUserId` y `encryptedToken` para añadir RBAC y cifrado `AES-256-GCM`.
- **Generación de Reportes PPTX / PDF (Fase 3):** fórmulas centralizadas en `server/services/metricsEngine.ts` listas para alimentar exportadores automáticos.
