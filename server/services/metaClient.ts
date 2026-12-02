import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { prisma } from '../db';
import { getMonthDateBounds } from './metricsEngine';

export interface MetaConfigPayload {
  graphVersion?: string;
  pageId?: string;
  igAccountId?: string;
  accessToken?: string;
}

export interface MetaSyncRequest {
  monthKey?: string;
  startDate?: string; // YYYY-MM-DD
  endDate?: string;   // YYYY-MM-DD
  platforms: Array<'instagram' | 'facebook'>;
}

function getRuntimeMetaConfig() {
  return {
    graphVersion: process.env.META_GRAPH_VERSION || 'v22.0',
    pageId: process.env.META_PAGE_ID || '',
    igAccountId: process.env.META_IG_ACCOUNT_ID || '',
    accessToken: process.env.META_ACCESS_TOKEN || ''
  };
}

export function getPublicMetaStatus() {
  const cfg = getRuntimeMetaConfig();
  const token = cfg.accessToken.trim();
  return {
    graphVersion: cfg.graphVersion,
    pageId: cfg.pageId || null,
    igAccountId: cfg.igAccountId || null,
    hasToken: token.length > 0,
    tokenHint: token.length >= 6 ? `••••••${token.slice(-6)}` : null
  };
}

/**
 * Guarda credenciales en .env local (sin exponer el token al frontend en respuestas GET).
 * En Fase 2 (servidor en línea), se cifrará con AES-256-GCM dentro de ApiConnection.encryptedToken.
 */
export function saveLocalMetaEnvConfig(payload: MetaConfigPayload) {
  const envPath = path.resolve(process.cwd(), '.env');
  let content = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';

  const setEnvKey = (key: string, value: string | undefined) => {
    if (value === undefined) return;
    process.env[key] = value;
    const regex = new RegExp(`^${key}=.*$`, 'm');
    if (regex.test(content)) {
      content = content.replace(regex, `${key}=${value}`);
    } else {
      content += `\n${key}=${value}`;
    }
  };

  setEnvKey('META_GRAPH_VERSION', payload.graphVersion?.trim());
  setEnvKey('META_PAGE_ID', payload.pageId?.trim());
  setEnvKey('META_IG_ACCOUNT_ID', payload.igAccountId?.trim());
  if (payload.accessToken && payload.accessToken.trim().length > 0) {
    setEnvKey('META_ACCESS_TOKEN', payload.accessToken.trim());
  }

  fs.writeFileSync(envPath, content.trimStart(), 'utf8');
  return getPublicMetaStatus();
}

async function graphGet<T = Record<string, unknown>>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: { Accept: 'application/json' }
  });
  const json = (await res.json()) as Record<string, unknown>;
  if (!res.ok || json.error) {
    const errObj = json.error as { message?: string; code?: number; error_subcode?: number } | undefined;
    const msg = errObj?.message || `HTTP ${res.status} al consultar Meta Graph API`;
    const err = new Error(msg) as Error & { metaCode?: number };
    err.metaCode = errObj?.code;
    throw err;
  }
  return json as T;
}

/**
 * Divide un rango de fechas en bloques <= 85 días (Meta Page Insights admite máx. 90 días por llamada).
 */
export function chunkDateRange(startDate: string, endDate: string, maxDays = 85): Array<{ start: string; end: string }> {
  const chunks: Array<{ start: string; end: string }> = [];
  let cursor = new Date(`${startDate}T00:00:00-05:00`);
  const end = new Date(`${endDate}T23:59:59-05:00`);

  while (cursor <= end) {
    const chunkEnd = new Date(cursor.getTime() + (maxDays - 1) * 24 * 60 * 60 * 1000);
    const actualEnd = chunkEnd < end ? chunkEnd : end;
    chunks.push({
      start: toIsoEcuadorDate(cursor),
      end: toIsoEcuadorDate(actualEnd)
    });
    cursor = new Date(actualEnd.getTime() + 24 * 60 * 60 * 1000);
  }
  return chunks;
}

function toIsoEcuadorDate(d: Date): string {
  const shifted = new Date(d.getTime() - 5 * 60 * 60 * 1000);
  return shifted.toISOString().slice(0, 10);
}

function toMonthKeyEcuador(d: Date): string {
  const shifted = new Date(d.getTime() - 5 * 60 * 60 * 1000);
  return shifted.toISOString().slice(0, 7);
}

export async function testMetaConnection() {
  const cfg = getRuntimeMetaConfig();
  if (!cfg.accessToken) {
    throw new Error('Falta configurar META_ACCESS_TOKEN en tu entorno local.');
  }
  const base = `https://graph.facebook.com/${cfg.graphVersion}`;
  const accountsRes = await graphGet<{
    data?: Array<{
      id: string;
      name: string;
      tasks?: string[];
      instagram_business_account?: { id: string; username?: string; followers_count?: number };
    }>;
  }>(
    `${base}/me/accounts?fields=id,name,tasks,instagram_business_account{id,username,followers_count}&access_token=${encodeURIComponent(cfg.accessToken)}`
  );

  let directIg: Record<string, unknown> | null = null;
  if (cfg.igAccountId) {
    try {
      directIg = await graphGet(
        `${base}/${cfg.igAccountId}?fields=id,username,name,followers_count,media_count&access_token=${encodeURIComponent(cfg.accessToken)}`
      );
    } catch {
      directIg = null;
    }
  }

  // Actualizar estado en ApiConnection
  const connections = await prisma.apiConnection.findMany({ include: { socialAccount: true } });
  for (const conn of connections) {
    await prisma.apiConnection.update({
      where: { id: conn.id },
      data: {
        status: 'connected',
        tokenHint: cfg.accessToken.slice(-6),
        lastValidatedAt: new Date(),
        lastErrorMessage: null
      }
    });
  }

  return {
    connected: true,
    graphVersion: cfg.graphVersion,
    pagesFound: accountsRes.data ?? [],
    directIg
  };
}

export async function syncFromMetaApi(req: MetaSyncRequest) {
  const cfg = getRuntimeMetaConfig();
  if (!cfg.accessToken) {
    throw new Error('Configura primero META_ACCESS_TOKEN para extraer datos desde Meta.');
  }

  const bounds = req.monthKey
    ? getMonthDateBounds(req.monthKey)
    : {
        startDate: req.startDate || getMonthDateBounds('2026-11').startDate,
        endDate: req.endDate || getMonthDateBounds('2026-11').endDate
      };

  const chunks = chunkDateRange(bounds.startDate, bounds.endDate, 85);
  const base = `https://graph.facebook.com/${cfg.graphVersion}`;
  const brand = await prisma.brand.findFirst({ where: { slug: 'fideos-sumesa' } });
  if (!brand) throw new Error('Marca Fideos Sumesa no encontrada.');

  const warnings: string[] = [];
  let metricsSynced = 0;
  let itemsSynced = 0;

  // 1. INSTAGRAM EXTRACTION
  if (req.platforms.includes('instagram')) {
    if (!cfg.igAccountId) {
      warnings.push('Omitido Instagram: falta META_IG_ACCOUNT_ID.');
    } else {
      const igAccount = await prisma.socialAccount.upsert({
        where: { platform_externalAccountId: { platform: 'instagram', externalAccountId: cfg.igAccountId } },
        update: {},
        create: {
          brandId: brand.id,
          platform: 'instagram',
          externalAccountId: cfg.igAccountId,
          accountName: 'Fideos Sumesa (Instagram)'
        }
      });

      // Consultar perfil para seguidores al corte actual
      try {
        const profile = await graphGet<{ id: string; username?: string; followers_count?: number }>(
          `${base}/${cfg.igAccountId}?fields=id,username,followers_count&access_token=${encodeURIComponent(cfg.accessToken)}`
        );
        if (profile.username) {
          await prisma.socialAccount.update({ where: { id: igAccount.id }, data: { username: profile.username } });
        }
        const currentMonthKey = bounds.endDate.slice(0, 7);
        if (typeof profile.followers_count === 'number') {
          await prisma.monthlyAccountMetric.upsert({
            where: {
              socialAccountId_monthKey_sourceScope_metricKey: {
                socialAccountId: igAccount.id,
                monthKey: currentMonthKey,
                sourceScope: 'account_panel',
                metricKey: 'followers_close'
              }
            },
            update: { metricValue: profile.followers_count, sourceSystem: 'meta_api', dataStatus: 'real' },
            create: {
              socialAccountId: igAccount.id,
              monthKey: currentMonthKey,
              platform: 'instagram',
              sourceScope: 'account_panel',
              metricKey: 'followers_close',
              metricValue: profile.followers_count,
              sourceSystem: 'meta_api',
              dataStatus: 'real'
            }
          });
          metricsSynced++;
        }
      } catch (e) {
        warnings.push(`IG perfil: ${(e as Error).message}`);
      }

      // Insights diarios de cuenta por chunks
      for (const ch of chunks) {
        const sinceUnix = Math.floor(new Date(`${ch.start}T00:00:00-05:00`).getTime() / 1000);
        const untilUnix = Math.floor(new Date(`${ch.end}T23:59:59-05:00`).getTime() / 1000);
        const metricsToTry = ['views', 'reach', 'profile_views', 'total_interactions', 'follows_and_unfollows', 'profile_links_taps'];

        const accByMonth = new Map<string, Record<string, number>>();
        const rawResponses: Record<string, unknown> = {};

        for (const metricName of metricsToTry) {
          try {
            const url = `${base}/${cfg.igAccountId}/insights?metric=${metricName}&period=day&metric_type=total_value&since=${sinceUnix}&until=${untilUnix}&access_token=${encodeURIComponent(cfg.accessToken)}`;
            const res = await graphGet<{ data?: Array<{ name: string; values?: Array<{ value: unknown; end_time?: string }>; total_value?: { value?: unknown } }> }>(url);
            rawResponses[metricName] = res;
            const entry = res.data?.[0];
            if (!entry) continue;

            if (Array.isArray(entry.values) && entry.values.length > 0) {
              for (const v of entry.values) {
                const mKey = v.end_time ? toMonthKeyEcuador(new Date(v.end_time)) : ch.start.slice(0, 7);
                const bucket = accByMonth.get(mKey) ?? {};
                if (typeof v.value === 'number') {
                  bucket[metricName] = (bucket[metricName] ?? 0) + v.value;
                }
                accByMonth.set(mKey, bucket);
              }
            } else if (entry.total_value && typeof entry.total_value.value === 'number') {
              const mKey = ch.start.slice(0, 7);
              const bucket = accByMonth.get(mKey) ?? {};
              bucket[metricName] = (bucket[metricName] ?? 0) + entry.total_value.value;
              accByMonth.set(mKey, bucket);
            }
          } catch (err) {
            warnings.push(`IG Insight '${metricName}' (${ch.start}..${ch.end}): ${(err as Error).message}`);
          }
        }

        const raw = await prisma.rawExtraction.create({
          data: {
            socialAccountId: igAccount.id,
            sourceType: 'meta_api',
            endpointOrFile: `/${cfg.igAccountId}/insights`,
            checksumSha256: crypto.createHash('sha256').update(JSON.stringify(rawResponses)).digest('hex'),
            apiVersion: cfg.graphVersion,
            periodStart: ch.start,
            periodEnd: ch.end,
            payloadJson: JSON.stringify(rawResponses),
            status: 'success'
          }
        });

        for (const [mKey, vals] of accByMonth.entries()) {
          const mapKeys: Array<[string, string]> = [
            ['views', 'views'],
            ['profile_views', 'profile_visits'],
            ['total_interactions', 'interactions'],
            ['profile_links_taps', 'bio_link_taps']
          ];
          for (const [apiKey, dbKey] of mapKeys) {
            if (vals[apiKey] !== undefined) {
              await prisma.monthlyAccountMetric.upsert({
                where: {
                  socialAccountId_monthKey_sourceScope_metricKey: {
                    socialAccountId: igAccount.id,
                    monthKey: mKey,
                    sourceScope: 'account_panel',
                    metricKey: dbKey
                  }
                },
                update: { metricValue: vals[apiKey], sourceSystem: 'meta_api', extractionId: raw.id, dataStatus: 'real' },
                create: {
                  socialAccountId: igAccount.id,
                  monthKey: mKey,
                  platform: 'instagram',
                  sourceScope: 'account_panel',
                  metricKey: dbKey,
                  metricValue: vals[apiKey],
                  sourceSystem: 'meta_api',
                  extractionId: raw.id,
                  dataStatus: 'real'
                }
              });
              metricsSynced++;
            }
          }
        }
      }

      // Medios / Publicaciones de IG paginados dentro del rango
      try {
        let nextUrl: string | undefined = `${base}/${cfg.igAccountId}/media?fields=id,caption,media_type,media_product_type,timestamp,permalink,like_count,comments_count&limit=50&access_token=${encodeURIComponent(cfg.accessToken)}`;
        const rangeStartMs = new Date(`${bounds.startDate}T00:00:00-05:00`).getTime();
        const rangeEndMs = new Date(`${bounds.endDate}T23:59:59-05:00`).getTime();
        const aggPosts = new Map<string, { posts: number; views: number; reach: number; interactions: number }>();

        while (nextUrl) {
          const mediaRes: {
            data?: Array<{
              id: string;
              caption?: string;
              media_type?: string;
              media_product_type?: string;
              timestamp: string;
              permalink?: string;
              like_count?: number;
              comments_count?: number;
            }>;
            paging?: { next?: string };
          } = await graphGet(nextUrl);

          const list = mediaRes.data ?? [];
          let stopPaging = false;

          for (const m of list) {
            const pubDate = new Date(m.timestamp);
            const tMs = pubDate.getTime();
            if (tMs < rangeStartMs) {
              stopPaging = true;
              continue;
            }
            if (tMs > rangeEndMs) continue;

            const mKey = toMonthKeyEcuador(pubDate);
            const contentType =
              m.media_product_type === 'REELS' || m.media_type === 'VIDEO'
                ? 'reel'
                : m.media_type === 'CAROUSEL_ALBUM'
                  ? 'carousel'
                  : 'post';

            let views: number | null = null;
            let reach: number | null = null;
            let shares: number | null = null;
            let saves: number | null = null;
            let totalInt: number | null = null;

            try {
              const ins = await graphGet<{ data?: Array<{ name: string; values?: Array<{ value: number }> }> }>(
                `${base}/${m.id}/insights?metric=views,reach,saved,shares,total_interactions&access_token=${encodeURIComponent(cfg.accessToken)}`
              );
              for (const row of ins.data ?? []) {
                const v = row.values?.[0]?.value ?? null;
                if (row.name === 'views') views = v;
                if (row.name === 'reach') reach = v;
                if (row.name === 'saved') saves = v;
                if (row.name === 'shares') shares = v;
                if (row.name === 'total_interactions') totalInt = v;
              }
            } catch (err) {
              warnings.push(`IG Media ${m.id} insights: ${(err as Error).message}`);
            }

            const likes = m.like_count ?? null;
            const comments = m.comments_count ?? null;
            const interactions = totalInt ?? ((likes ?? 0) + (comments ?? 0) + (shares ?? 0) + (saves ?? 0));

            const item = await prisma.contentItem.upsert({
              where: { socialAccountId_externalMediaId: { socialAccountId: igAccount.id, externalMediaId: m.id } },
              update: {
                monthKey: mKey,
                publishedAt: pubDate,
                contentType,
                caption: m.caption ?? undefined,
                permalink: m.permalink ?? undefined
              },
              create: {
                socialAccountId: igAccount.id,
                externalMediaId: m.id,
                monthKey: mKey,
                publishedAt: pubDate,
                contentType,
                titleOrTopic: m.caption ? m.caption.split('\n')[0].slice(0, 60) : `IG ${m.id}`,
                caption: m.caption ?? null,
                permalink: m.permalink ?? null,
                distribution: 'organic'
              }
            });

            await prisma.contentMetricSnapshot.upsert({
              where: {
                contentItemId_monthKey_sourceSystem: {
                  contentItemId: item.id,
                  monthKey: mKey,
                  sourceSystem: 'meta_api'
                }
              },
              update: { views, reach, interactions, likes, comments, shares, saves },
              create: {
                contentItemId: item.id,
                monthKey: mKey,
                views,
                reach,
                interactions,
                likes,
                comments,
                shares,
                saves,
                sourceSystem: 'meta_api'
              }
            });

            itemsSynced++;
            const bucket = aggPosts.get(mKey) ?? { posts: 0, views: 0, reach: 0, interactions: 0 };
            bucket.posts += 1;
            bucket.views += views ?? 0;
            bucket.reach += reach ?? 0;
            bucket.interactions += interactions ?? 0;
            aggPosts.set(mKey, bucket);
          }

          nextUrl = !stopPaging ? mediaRes.paging?.next : undefined;
        }

        for (const [mKey, bucket] of aggPosts.entries()) {
          for (const [metricKey, val] of [
            ['posts_count', bucket.posts],
            ['views', bucket.views],
            ['reach', bucket.reach],
            ['interactions', bucket.interactions]
          ] as const) {
            await prisma.monthlyAccountMetric.upsert({
              where: {
                socialAccountId_monthKey_sourceScope_metricKey: {
                  socialAccountId: igAccount.id,
                  monthKey: mKey,
                  sourceScope: 'posts_aggregated',
                  metricKey
                }
              },
              update: { metricValue: val, sourceSystem: 'meta_api', dataStatus: 'real' },
              create: {
                socialAccountId: igAccount.id,
                monthKey: mKey,
                platform: 'instagram',
                sourceScope: 'posts_aggregated',
                metricKey,
                metricValue: val,
                sourceSystem: 'meta_api',
                dataStatus: 'real'
              }
            });
            metricsSynced++;
          }
        }
      } catch (err) {
        warnings.push(`IG Media list: ${(err as Error).message}`);
      }
    }
  }

  // 2. FACEBOOK EXTRACTION
  if (req.platforms.includes('facebook')) {
    if (!cfg.pageId) {
      warnings.push('Omitido Facebook: falta META_PAGE_ID.');
    } else {
      const fbAccount = await prisma.socialAccount.upsert({
        where: { platform_externalAccountId: { platform: 'facebook', externalAccountId: cfg.pageId } },
        update: {},
        create: {
          brandId: brand.id,
          platform: 'facebook',
          externalAccountId: cfg.pageId,
          accountName: 'Fideos Sumesa (Facebook)'
        }
      });

      // Obtener Page Access Token asociado si el token recibido es User/System token
      let pageToken = cfg.accessToken;
      try {
        const pageInfo = await graphGet<{ id: string; name?: string; followers_count?: number; fan_count?: number; access_token?: string }>(
          `${base}/${cfg.pageId}?fields=id,name,followers_count,fan_count,access_token&access_token=${encodeURIComponent(cfg.accessToken)}`
        );
        if (pageInfo.access_token) pageToken = pageInfo.access_token;
        if (pageInfo.name) {
          await prisma.socialAccount.update({ where: { id: fbAccount.id }, data: { accountName: pageInfo.name } });
        }
        const followers = pageInfo.followers_count ?? pageInfo.fan_count;
        if (typeof followers === 'number') {
          const curMonth = bounds.endDate.slice(0, 7);
          await prisma.monthlyAccountMetric.upsert({
            where: {
              socialAccountId_monthKey_sourceScope_metricKey: {
                socialAccountId: fbAccount.id,
                monthKey: curMonth,
                sourceScope: 'page_overview',
                metricKey: 'followers_close'
              }
            },
            update: { metricValue: followers, sourceSystem: 'meta_api', dataStatus: 'real' },
            create: {
              socialAccountId: fbAccount.id,
              monthKey: curMonth,
              platform: 'facebook',
              sourceScope: 'page_overview',
              metricKey: 'followers_close',
              metricValue: followers,
              sourceSystem: 'meta_api',
              dataStatus: 'real'
            }
          });
          metricsSynced++;
        }
      } catch (err) {
        warnings.push(`FB Page info: ${(err as Error).message}`);
      }

      for (const ch of chunks) {
        const sinceUnix = Math.floor(new Date(`${ch.start}T00:00:00-05:00`).getTime() / 1000);
        const untilUnix = Math.floor(new Date(`${ch.end}T23:59:59-05:00`).getTime() / 1000);
        const fbMetrics = ['page_views_total', 'page_post_engagements', 'page_follows', 'page_video_views', 'page_media_view'];
        const rawFb: Record<string, unknown> = {};
        const accFb = new Map<string, Record<string, number>>();

        for (const metricName of fbMetrics) {
          try {
            const url = `${base}/${cfg.pageId}/insights?metric=${metricName}&period=day&since=${sinceUnix}&until=${untilUnix}&access_token=${encodeURIComponent(pageToken)}`;
            const res = await graphGet<{ data?: Array<{ values?: Array<{ value: number; end_time?: string }> }> }>(url);
            rawFb[metricName] = res;
            for (const v of res.data?.[0]?.values ?? []) {
              const mKey = v.end_time ? toMonthKeyEcuador(new Date(v.end_time)) : ch.start.slice(0, 7);
              const bucket = accFb.get(mKey) ?? {};
              if (typeof v.value === 'number') {
                bucket[metricName] = (bucket[metricName] ?? 0) + v.value;
              }
              accFb.set(mKey, bucket);
            }
          } catch (err) {
            warnings.push(`FB Insight '${metricName}' (${ch.start}..${ch.end}): ${(err as Error).message}`);
          }
        }

        const raw = await prisma.rawExtraction.create({
          data: {
            socialAccountId: fbAccount.id,
            sourceType: 'meta_api',
            endpointOrFile: `/${cfg.pageId}/insights`,
            checksumSha256: crypto.createHash('sha256').update(JSON.stringify(rawFb)).digest('hex'),
            apiVersion: cfg.graphVersion,
            periodStart: ch.start,
            periodEnd: ch.end,
            payloadJson: JSON.stringify(rawFb),
            status: 'success'
          }
        });

        for (const [mKey, vals] of accFb.entries()) {
          const mapping: Array<[string, string, string]> = [
            ['page_views_total', 'page_overview', 'profile_visits'],
            ['page_post_engagements', 'page_overview', 'interactions'],
            ['page_follows', 'page_overview', 'follows'],
            ['page_media_view', 'page_overview', 'views'],
            ['page_video_views', 'video_3s_daily', 'video_3s_views']
          ];
          for (const [apiKey, scope, dbKey] of mapping) {
            if (vals[apiKey] !== undefined) {
              await prisma.monthlyAccountMetric.upsert({
                where: {
                  socialAccountId_monthKey_sourceScope_metricKey: {
                    socialAccountId: fbAccount.id,
                    monthKey: mKey,
                    sourceScope: scope,
                    metricKey: dbKey
                  }
                },
                update: { metricValue: vals[apiKey], sourceSystem: 'meta_api', extractionId: raw.id, dataStatus: 'real' },
                create: {
                  socialAccountId: fbAccount.id,
                  monthKey: mKey,
                  platform: 'facebook',
                  sourceScope: scope,
                  metricKey: dbKey,
                  metricValue: vals[apiKey],
                  sourceSystem: 'meta_api',
                  extractionId: raw.id,
                  dataStatus: 'real'
                }
              });
              metricsSynced++;
            }
          }
        }
      }
    }
  }

  return {
    period: bounds,
    chunksProcessed: chunks.length,
    metricsSynced,
    itemsSynced,
    warnings
  };
}
