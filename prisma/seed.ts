import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import crypto from 'node:crypto';

const prisma = new PrismaClient();

async function main() {
  const brand = await prisma.brand.upsert({
    where: { slug: 'fideos-sumesa' },
    update: { name: 'Fideos Sumesa', timezone: 'America/Guayaquil' },
    create: {
      slug: 'fideos-sumesa',
      name: 'Fideos Sumesa',
      timezone: 'America/Guayaquil'
    }
  });

  const igAccount = await prisma.socialAccount.upsert({
    where: {
      platform_externalAccountId: {
        platform: 'instagram',
        externalAccountId: process.env.META_IG_ACCOUNT_ID || 'pending-ig-sumesa'
      }
    },
    update: { accountName: 'Fideos Sumesa (Instagram)' },
    create: {
      brandId: brand.id,
      platform: 'instagram',
      externalAccountId: process.env.META_IG_ACCOUNT_ID || 'pending-ig-sumesa',
      accountName: 'Fideos Sumesa (Instagram)',
      username: 'fideossumesa'
    }
  });

  const fbAccount = await prisma.socialAccount.upsert({
    where: {
      platform_externalAccountId: {
        platform: 'facebook',
        externalAccountId: process.env.META_PAGE_ID || 'pending-fb-sumesa'
      }
    },
    update: { accountName: 'Fideos Sumesa (Facebook)' },
    create: {
      brandId: brand.id,
      platform: 'facebook',
      externalAccountId: process.env.META_PAGE_ID || 'pending-fb-sumesa',
      accountName: 'Fideos Sumesa (Facebook)'
    }
  });

  await prisma.apiConnection.deleteMany({
    where: { socialAccountId: { in: [igAccount.id, fbAccount.id] } }
  });
  await prisma.apiConnection.createMany({
    data: [
      {
        socialAccountId: igAccount.id,
        authFlow: 'facebook_login_business',
        apiVersion: process.env.META_GRAPH_VERSION || 'v22.0',
        scopes: 'instagram_basic,instagram_manage_insights',
        status: process.env.META_ACCESS_TOKEN ? 'pending' : 'pending'
      },
      {
        socialAccountId: fbAccount.id,
        authFlow: 'facebook_login_business',
        apiVersion: process.env.META_GRAPH_VERSION || 'v22.0',
        scopes: 'pages_show_list,pages_read_engagement,read_insights',
        status: process.env.META_ACCESS_TOKEN ? 'pending' : 'pending'
      }
    ]
  });

  // Catálogo normalizado de creadores (Cronopost <-> Reportes)
  const creatorSeeds = [
    { fullName: 'Marca', displayName: 'Marca', isInternal: true },
    { fullName: 'Juan Daniel Barriga', displayName: 'Juan Daniel', isInternal: false },
    { fullName: 'Foodie Víctor', displayName: 'Foodie Víctor', isInternal: false },
    { fullName: 'Fran del Pino', displayName: 'Fran', isInternal: false },
    { fullName: 'Carlos Villacis', displayName: 'Carlos', isInternal: false },
    { fullName: 'Daniel Beltrán', displayName: 'Daniel Beltrán', isInternal: false }
  ];

  const creatorsByAlias: Record<string, string> = {};
  for (const c of creatorSeeds) {
    const rec = await prisma.creator.upsert({
      where: { brandId_fullName: { brandId: brand.id, fullName: c.fullName } },
      update: { displayName: c.displayName, isInternal: c.isInternal },
      create: { brandId: brand.id, ...c }
    });
    creatorsByAlias[c.displayName] = rec.id;
    creatorsByAlias[c.fullName] = rec.id;
  }

  // Registro de extracción de referencia (PDF oficial noviembre 2026)
  const pdfChecksum = crypto
    .createHash('sha256')
    .update('01.11.26 Fideos Sumesa Analisis Redes nov.pdf')
    .digest('hex');

  const existingRef = await prisma.rawExtraction.findFirst({
    where: { sourceType: 'pdf_reference', checksumSha256: pdfChecksum }
  });

  if (existingRef) {
    console.log('Seed de referencia PDF ya cargado previamente.');
    return;
  }

  const refExtraction = await prisma.rawExtraction.create({
    data: {
      socialAccountId: igAccount.id,
      sourceType: 'pdf_reference',
      endpointOrFile: '01.11.26 Fideos Sumesa Analisis Redes nov.pdf',
      checksumSha256: pdfChecksum,
      periodStart: '2026-01-01',
      periodEnd: '2026-11-30',
      payloadJson: JSON.stringify({
        note: 'Cifras transcritas directamente del PDF de noviembre 2026 y Documentación Maestra v2 mientras se importan los CSV históricos originales.'
      }),
      status: 'success'
    }
  });

  const upsertMetric = async (params: {
    socialAccountId: string;
    monthKey: string;
    platform: 'instagram' | 'facebook';
    sourceScope: string;
    metricKey: string;
    metricValue: number | null;
    unit?: 'count' | 'percent';
    dataStatus?: string;
    notes?: string;
  }) => {
    await prisma.monthlyAccountMetric.upsert({
      where: {
        socialAccountId_monthKey_sourceScope_metricKey: {
          socialAccountId: params.socialAccountId,
          monthKey: params.monthKey,
          sourceScope: params.sourceScope,
          metricKey: params.metricKey
        }
      },
      update: {
        metricValue: params.metricValue,
        unit: params.unit ?? 'count',
        dataStatus: params.dataStatus ?? 'real',
        sourceSystem: 'report_pdf_reference',
        extractionId: refExtraction.id,
        notes: params.notes
      },
      create: {
        socialAccountId: params.socialAccountId,
        monthKey: params.monthKey,
        platform: params.platform,
        sourceScope: params.sourceScope,
        metricKey: params.metricKey,
        metricValue: params.metricValue,
        unit: params.unit ?? 'count',
        dataStatus: params.dataStatus ?? 'real',
        sourceSystem: 'report_pdf_reference',
        extractionId: refExtraction.id,
        notes: params.notes
      }
    });
  };

  // 1. Serie histórica IG visualizaciones por mes (PDF p. 5)
  const igViewsSeries: Array<[string, number | null, string]> = [
    ['2026-01', 6447, 'real'],
    ['2026-02', 5913, 'real'],
    ['2026-03', 4240, 'real'],
    ['2026-04', null, 'no_data'],
    ['2026-05', 11178, 'real'],
    ['2026-06', 45668, 'real'],
    ['2026-07', 45260, 'real'],
    ['2026-08', 5488, 'real'],
    ['2026-09', 4556, 'real'],
    ['2026-10', 20196, 'real'],
    ['2026-11', 121398, 'real']
  ];

  for (const [m, val, st] of igViewsSeries) {
    await upsertMetric({
      socialAccountId: igAccount.id,
      monthKey: m,
      platform: 'instagram',
      sourceScope: 'posts_aggregated',
      metricKey: 'views',
      metricValue: val,
      dataStatus: st,
      notes: st === 'no_data' ? 'Abril sin datos disponibles (S/D)' : undefined
    });
  }

  // IG Octubre consolidado por publicaciones (PDF p. 6)
  for (const [k, v] of [
    ['posts_count', 5],
    ['reach', 14956],
    ['interactions', 1148],
    ['follows', 39]
  ] as const) {
    await upsertMetric({
      socialAccountId: igAccount.id,
      monthKey: '2026-10',
      platform: 'instagram',
      sourceScope: 'posts_aggregated',
      metricKey: k,
      metricValue: v
    });
  }

  // IG Noviembre consolidado por publicaciones (PDF p. 2, 4, 6)
  for (const [k, v] of [
    ['posts_count', 7],
    ['reach', 85322],
    ['interactions', 7010],
    ['follows', 54]
  ] as const) {
    await upsertMetric({
      socialAccountId: igAccount.id,
      monthKey: '2026-11',
      platform: 'instagram',
      sourceScope: 'posts_aggregated',
      metricKey: k
    , metricValue: v });
  }

  // IG Panel Profesional Octubre (.docx sección 5 + deltas p. 3 PDF)
  for (const [k, v] of [
    ['views', 18523],
    ['net_growth', 36],
    ['profile_visits', 236],
    ['followers_close', 15517],
    ['bio_link_taps', 2],
    ['panel_viewers', 609]
  ] as const) {
    await upsertMetric({
      socialAccountId: igAccount.id,
      monthKey: '2026-10',
      platform: 'instagram',
      sourceScope: 'account_panel',
      metricKey: k,
      metricValue: v,
      dataStatus: 'partial',
      notes: 'Valor reportado en Documentación Maestra v2; pendiente revalidar con CSV de octubre'
    });
  }

  // IG Panel Profesional Noviembre (PDF p. 3)
  for (const [k, v] of [
    ['views', 83781],
    ['followers_close', 15582],
    ['net_growth', 61],
    ['follows', 117],
    ['unfollows', 56],
    ['profile_visits', 327],
    ['bio_link_taps', 3],
    ['views_followers', 2560],
    ['views_non_followers', 81219],
    ['reels_views_approx', 82500],
    ['reels_interactions_approx', 7600],
    ['panel_viewers', 638]
  ] as const) {
    await upsertMetric({
      socialAccountId: igAccount.id,
      monthKey: '2026-11',
      platform: 'instagram',
      sourceScope: 'account_panel',
      metricKey: k,
      metricValue: v
    });
  }

  // Medianas históricas por publicación Ene-Oct (PDF p. 7)
  for (const [k, v] of [
    ['views', 1764],
    ['reach', 1031],
    ['interactions', 78],
    ['follows', 3]
  ] as const) {
    await upsertMetric({
      socialAccountId: igAccount.id,
      monthKey: '2026-10',
      platform: 'instagram',
      sourceScope: 'historical_median_baseline',
      metricKey: k,
      metricValue: v,
      notes: 'Mediana por publicación del histórico enero–octubre 2026 (PDF p. 7)'
    });
  }

  // Serie histórica Facebook reproducciones 3s Ene-Nov (PDF p. 11)
  const fb3sSeries: Array<[string, number]> = [
    ['2026-01', 0],
    ['2026-02', 0],
    ['2026-03', 79],
    ['2026-04', 0],
    ['2026-05', 472],
    ['2026-06', 888],
    ['2026-07', 1706],
    ['2026-08', 159],
    ['2026-09', 950],
    ['2026-10', 35],
    ['2026-11', 106]
  ];
  for (const [m, val] of fb3sSeries) {
    await upsertMetric({
      socialAccountId: fbAccount.id,
      monthKey: m,
      platform: 'facebook',
      sourceScope: 'video_3s_daily',
      metricKey: 'video_3s_views',
      metricValue: val
    });
  }

  // Facebook Cuenta Octubre (.docx sec. 5) y Noviembre (PDF p. 12, 13)
  for (const [k, v] of [
    ['views', 1541],
    ['interactions', 51],
    ['profile_visits', 1878],
    ['follows', 94],
    ['daily_viewers_sum', 753]
  ] as const) {
    await upsertMetric({
      socialAccountId: fbAccount.id,
      monthKey: '2026-10',
      platform: 'facebook',
      sourceScope: 'page_overview',
      metricKey: k,
      metricValue: v,
      dataStatus: 'partial',
      notes: 'Reportado en Documentación Maestra v2; pendiente revalidar con CSV de octubre'
    });
  }

  for (const [k, v] of [
    ['views', 1669],
    ['interactions', 67],
    ['profile_visits', 769],
    ['follows', 66],
    ['followers_close', 44000],
    ['daily_viewers_sum', 980],
    ['video_3s_interactions', 34],
    ['video_3s_reactions', 20],
    ['video_3s_comments', 9],
    ['video_3s_shares', 5]
  ] as const) {
    await upsertMetric({
      socialAccountId: fbAccount.id,
      monthKey: '2026-11',
      platform: 'facebook',
      sourceScope: 'page_overview',
      metricKey: k,
      metricValue: v
    });
  }

  // Metas de Noviembre y Diciembre (PDF p. 4 y 16)
  const goalsSeed = [
    { monthKey: '2026-11', metricKey: 'posts_count', label: 'Publicaciones con datos', targetBase: 13, targetGrowth: null, unit: 'count' },
    { monthKey: '2026-11', metricKey: 'views', label: 'Visualizaciones', targetBase: 35000, targetGrowth: null, unit: 'count' },
    { monthKey: '2026-11', metricKey: 'reach', label: 'Alcance sumado', targetBase: 25000, targetGrowth: null, unit: 'count' },
    { monthKey: '2026-11', metricKey: 'interactions', label: 'Interacciones', targetBase: 2000, targetGrowth: null, unit: 'count' },
    { monthKey: '2026-11', metricKey: 'follows', label: 'Seguimientos', targetBase: 60, targetGrowth: null, unit: 'count' },
    { monthKey: '2026-11', metricKey: 'engagement_rate', label: 'Engagement / alcance', targetBase: 8, targetGrowth: null, unit: 'percent' },
    { monthKey: '2026-12', metricKey: 'views', label: 'Visualizaciones', targetBase: 35400, targetGrowth: 100000, unit: 'count' },
    { monthKey: '2026-12', metricKey: 'reach', label: 'Alcance sumado', targetBase: 26350, targetGrowth: 70000, unit: 'count' },
    { monthKey: '2026-12', metricKey: 'interactions', label: 'Interacciones', targetBase: 2110, targetGrowth: 5000, unit: 'count' },
    { monthKey: '2026-12', metricKey: 'follows', label: 'Seguimientos', targetBase: 60, targetGrowth: 75, unit: 'count' }
  ];

  for (const g of goalsSeed) {
    await prisma.monthlyGoal.upsert({
      where: {
        brandId_monthKey_platform_metricKey: {
          brandId: brand.id,
          monthKey: g.monthKey,
          platform: 'instagram',
          metricKey: g.metricKey
        }
      },
      update: { label: g.label, targetBase: g.targetBase, targetGrowth: g.targetGrowth, unit: g.unit },
      create: { brandId: brand.id, platform: 'instagram', ...g }
    });
  }

  // Audiencia Instagram Noviembre (PDF p. 8)
  const audienceSeed = [
    { dimension: 'gender', segmentKey: 'Mujeres', percentage: 74 },
    { dimension: 'gender', segmentKey: 'Hombres', percentage: 26 },
    { dimension: 'country', segmentKey: 'Ecuador', percentage: 93 },
    { dimension: 'language', segmentKey: 'Español', percentage: 98.7 },
    { dimension: 'age', segmentKey: '13-17', percentage: 0.2 },
    { dimension: 'age', segmentKey: '18-24', percentage: 3.5 },
    { dimension: 'age', segmentKey: '25-34', percentage: 28.8 },
    { dimension: 'age', segmentKey: '35-44', percentage: 37.9 },
    { dimension: 'age', segmentKey: '45-54', percentage: 20.4 },
    { dimension: 'age', segmentKey: '55-64', percentage: 6.6 },
    { dimension: 'age', segmentKey: '65+', percentage: 2.5 },
    { dimension: 'active_hours', segmentKey: 'Martes, miércoles y domingos', percentage: null, highlightNote: '18:00–21:00 · hora Ecuador' }
  ];

  for (const a of audienceSeed) {
    await prisma.audienceDemographic.upsert({
      where: {
        socialAccountId_monthKey_dimension_segmentKey: {
          socialAccountId: igAccount.id,
          monthKey: '2026-11',
          dimension: a.dimension,
          segmentKey: a.segmentKey
        }
      },
      update: { percentage: a.percentage, highlightNote: a.highlightNote ?? null, sourceSystem: 'report_pdf_reference' },
      create: {
        socialAccountId: igAccount.id,
        monthKey: '2026-11',
        dimension: a.dimension,
        segmentKey: a.segmentKey,
        percentage: a.percentage,
        highlightNote: a.highlightNote ?? null,
        sourceSystem: 'report_pdf_reference'
      }
    });
  }

  // Piezas de Instagram (7 piezas con datos de noviembre, PDF p. 9, 10, 17) y Cronopost (9 filas)
  const igPieces = [
    {
      extId: 'pdf-nov-ig-juan-daniel',
      date: '2026-11-25T18:00:00-05:00',
      type: 'reel',
      title: 'Juan Daniel · lasaña',
      creator: 'Juan Daniel Barriga',
      territory: 'Sumesa te resuelve',
      sku: 'Lasaña Sumesa',
      role: 'Inspiración + receta familiar',
      isCollab: true,
      views: 65178,
      interactions: 5090,
      shares: 1598,
      follows: 31,
      saves: null,
      comments: null,
      crono: {
        weekRange: '23-29 nov',
        format: 'Reel receta',
        topic: 'Lasaña Sumesa de champiñones con panceta',
        exec: 'Mantener preparación y el protagonismo de vegetales. Caption: Capas de Lasaña Sumesa, champiñones, vegetales',
        cta: 'Guárdala para tu próxima comida en familia.',
        kpi: 'Visualizaciones ≥3.000; guardados ≥8;',
        plannedDateLabel: '27 nov',
        status: 'Publicado'
      }
    },
    {
      extId: 'pdf-nov-ig-foodie-victor',
      date: '2026-11-19T18:00:00-05:00',
      type: 'reel',
      title: 'Foodie Víctor · camarones',
      creator: 'Foodie Víctor',
      territory: 'Ecuador en la mesa',
      sku: 'Spaghetti Sumesa',
      role: 'Sabor ecuatoriano + producto',
      isCollab: true,
      views: 25516,
      interactions: 1267,
      shares: 230,
      follows: 19,
      saves: null,
      comments: null,
      crono: {
        weekRange: '16-22 nov',
        format: 'Reel receta',
        topic: 'Spaghetti con camarones al ajillo, limón y toque de ají criollo',
        exec: 'Mantener receta ecuatoriana. Caption: Si tienes camarones, prueba esta combinación. Spaghetti Sumesa, ajo, limón',
        cta: 'Guárdala para tu próximo almuerzo especial.',
        kpi: 'Visualizaciones ≥3.000; compartidos ≥15;',
        plannedDateLabel: '20 nov',
        status: 'Publicado'
      }
    },
    {
      extId: 'pdf-nov-ig-fran',
      date: '2026-11-11T18:00:00-05:00',
      type: 'reel',
      title: 'Fran · macarrones',
      creator: 'Fran del Pino',
      territory: 'Calidad / producto',
      sku: 'Macarrones con Queso y rucula',
      role: 'Educación nutricional + credibilidad',
      isCollab: true,
      views: 20022,
      interactions: 302,
      shares: 48,
      follows: 3,
      saves: null,
      comments: null,
      crono: {
        weekRange: '9-15 nov',
        format: 'Reel educativo / tips',
        topic: '¿Debería evitar los fideos si quiero comer mejor?',
        exec: 'Mantener explicación educativa. Caption: ¿Tienes que dejar de comer fideos para alimentarte mejor?',
        cta: '¿Sabías que tus Fideos Sumesa también aportan proteína?',
        kpi: 'Visualizaciones ≥2.500; alcance ≥1.800;',
        plannedDateLabel: '11 nov',
        status: 'Publicado'
      }
    },
    {
      extId: 'pdf-nov-ig-carlos',
      date: '2026-11-24T18:00:00-05:00',
      type: 'reel',
      title: 'Carlos · pesto y carne',
      creator: 'Carlos Villacis',
      territory: 'Sumesa te resuelve',
      sku: 'Tallarín Sumesa',
      role: 'Inspiración gastronómica / elevar el producto',
      isCollab: true,
      views: 9514,
      interactions: 255,
      shares: 34,
      follows: 1,
      saves: null,
      comments: null,
      crono: {
        weekRange: '23-29 nov',
        format: 'Reel receta',
        topic: 'Tallarín pesto con carne',
        exec: 'Mantener receta pesto, carne y cherry. Caption: Unos Tallarines Sumesa con pesto cremoso, carne dorada, tomates',
        cta: 'Guarda esta receta para sorprender en tu próximo almuerzo',
        kpi: 'Visualizaciones ≥5.000; compartidos ≥25;',
        plannedDateLabel: '24 nov',
        status: 'Publicado'
      }
    },
    {
      extId: 'pdf-nov-ig-marca-tripack',
      date: '2026-11-08T18:00:00-05:00',
      type: 'carousel',
      title: 'Marca · Tripack pasta larga',
      creator: 'Marca',
      territory: 'Calidad / producto',
      sku: 'Tripack pasta larga',
      role: 'Portafolio',
      isCollab: false,
      views: 488,
      interactions: 18,
      shares: 0,
      follows: 0,
      saves: null,
      comments: null,
      crono: {
        weekRange: '2-8 nov',
        format: 'Post estático / Carrusel',
        topic: 'Pide tu tripack de sumesa en precio oferta',
        exec: 'Tripack de pasta larga en puntos de venta',
        cta: 'Pide tu tripack de sumesa en precio oferta',
        kpi: 'Alcance + Guardados',
        plannedDateLabel: '8 nov',
        status: 'Publicado'
      }
    },
    {
      extId: 'pdf-nov-ig-marca-adivina',
      date: '2026-11-13T18:00:00-05:00',
      type: 'carousel',
      title: 'Marca · Adivina la palabra',
      creator: 'Marca',
      territory: 'Sumesa te pone a prueba',
      sku: 'Portafolio Sumesa',
      role: 'Construcción de beneficio de marca',
      isCollab: false,
      views: 500,
      interactions: 54,
      shares: 1,
      follows: 0,
      saves: null,
      comments: 19,
      crono: {
        weekRange: '9-15 nov',
        format: 'Post estático / Carrusel',
        topic: 'Adivina la palabra',
        exec: 'Conservar juego para descubrir PROTEÍNA. Caption: Hay algo que quizá no sabías de tus Fideos Sumesa.',
        cta: 'Escribe tu respuesta antes de deslizar.',
        kpi: 'Comentarios ≥15; Interacciones ≥65',
        plannedDateLabel: '13 nov',
        status: 'Publicado'
      }
    },
    {
      extId: 'pdf-nov-ig-marca-3pasos',
      date: '2026-11-09T18:00:00-05:00',
      type: 'reel',
      title: 'Marca · 3 pasos',
      creator: 'Marca',
      territory: 'Los Fideos de Mamá',
      sku: 'Spaghetti Sumesa',
      role: 'Construcción de beneficio de marca',
      isCollab: false,
      views: 180,
      interactions: 24,
      shares: 0,
      follows: 0,
      saves: null,
      comments: null,
      crono: {
        weekRange: '9-15 nov',
        format: 'Reel educativo / tips',
        topic: '3 pasos para fortalecer tu relación',
        exec: 'El plan empieza así: 1. poner canción 2. fuente alta proteína 3. compartir',
        cta: 'Proteína',
        kpi: 'Alcance',
        plannedDateLabel: '9 nov',
        status: 'Publicado'
      }
    }
  ];

  for (const p of igPieces) {
    const item = await prisma.contentItem.create({
      data: {
        socialAccountId: igAccount.id,
        externalMediaId: p.extId,
        monthKey: '2026-11',
        publishedAt: new Date(p.date),
        contentType: p.type,
        titleOrTopic: p.title,
        caption: p.crono.exec,
        isCollab: p.isCollab,
        distribution: 'organic',
        creatorId: creatorsByAlias[p.creator],
        territory: p.territory,
        productSku: p.sku,
        role: p.role
      }
    });

    await prisma.contentMetricSnapshot.create({
      data: {
        contentItemId: item.id,
        monthKey: '2026-11',
        views: p.views,
        interactions: p.interactions,
        shares: p.shares,
        comments: p.comments,
        saves: p.saves,
        followsAttributed: p.follows,
        sourceSystem: 'report_pdf_reference',
        extractionId: refExtraction.id
      }
    });

    await prisma.cronopostEntry.create({
      data: {
        brandId: brand.id,
        monthKey: '2026-11',
        monthLabel: 'NOV',
        weekRange: p.crono.weekRange,
        territory: p.territory,
        creatorId: creatorsByAlias[p.creator],
        personajeRaw: p.creator,
        role: p.role,
        formatPlanned: p.crono.format,
        productSku: p.sku,
        contentTopic: p.crono.topic,
        executionFocus: p.crono.exec,
        ctaSuggested: p.crono.cta,
        kpiPrincipal: p.crono.kpi,
        plannedDateLabel: p.crono.plannedDateLabel,
        editorialStatus: p.crono.status,
        contentItemId: item.id,
        matchConfidence: 1,
        matchStatus: 'confirmed'
      }
    });
  }

  // Las 2 filas del Cronopost del 30 nov sin registro aún (PDF p. 17 + captura Cronopost)
  await prisma.cronopostEntry.createMany({
    data: [
      {
        brandId: brand.id,
        monthKey: '2026-11',
        monthLabel: 'NOV',
        weekRange: '30 nov',
        territory: 'Calidad / producto',
        creatorId: creatorsByAlias['Marca'],
        personajeRaw: 'Marca',
        role: 'Construcción de beneficio de marca',
        formatPlanned: 'Reel educativo / tips',
        productSku: 'Spaghetti Sumesa',
        contentTopic: '¿Proteína en tus tallarines?',
        executionFocus: 'Mantener video de cocción. Caption: ¿Sabías que tus Tallarines Sumesa también aportan proteína?',
        ctaSuggested: '¿Ya sabías que tus Fideos Sumesa aportan proteína?',
        kpiPrincipal: 'Visualizaciones ≥1.800; alcance ≥1.200',
        plannedDateLabel: '30 nov',
        editorialStatus: 'Realizado / publicar',
        matchStatus: 'unmatched'
      },
      {
        brandId: brand.id,
        monthKey: '2026-11',
        monthLabel: 'NOV',
        weekRange: '30 nov',
        territory: 'Sumesa te resuelve',
        creatorId: creatorsByAlias['Daniel Beltrán'],
        personajeRaw: 'Daniel Beltrán',
        role: 'Entretenimiento + cercanía',
        formatPlanned: 'Reel receta',
        productSku: 'Tornillo Sumesa',
        contentTopic: 'Tornillos Sumesa en salsa cremosa de pollo y hongos gratinados',
        executionFocus: 'Mantener tomas de gratinado. Caption: Pollo, hongos, salsa cremosa y mucho queso gratinado: ¿qué más se puede pedir?',
        ctaSuggested: 'Etiqueta a quien se comería la fuente completa.',
        kpiPrincipal: 'Visualizaciones ≥2.000; compartidos ≥15;',
        plannedDateLabel: '30 nov',
        editorialStatus: 'Realizado / publicar',
        matchStatus: 'unmatched'
      }
    ]
  });

  // 2 videos de Facebook Noviembre (PDF p. 12)
  const fbVideos = [
    { extId: 'pdf-nov-fb-adivina', date: '2026-11-13T18:00:00-05:00', title: 'Adivina la palabra · 13 nov', v3s: 64, interactions: 28 },
    { extId: 'pdf-nov-fb-3pasos', date: '2026-11-09T18:00:00-05:00', title: '3 pasos · 9 nov', v3s: 42, interactions: 6 }
  ];
  for (const v of fbVideos) {
    const item = await prisma.contentItem.create({
      data: {
        socialAccountId: fbAccount.id,
        externalMediaId: v.extId,
        monthKey: '2026-11',
        publishedAt: new Date(v.date),
        contentType: 'video',
        titleOrTopic: v.title,
        creatorId: creatorsByAlias['Marca'],
        distribution: 'organic'
      }
    });
    await prisma.contentMetricSnapshot.create({
      data: {
        contentItemId: item.id,
        monthKey: '2026-11',
        video3sViews: v.v3s,
        interactions: v.interactions,
        sourceSystem: 'report_pdf_reference',
        extractionId: refExtraction.id
      }
    });
  }

  // Notas metodológicas y discrepancias (Slide 17 + .docx sec. 5)
  await prisma.dataDiscrepancy.createMany({
    data: [
      {
        brandId: brand.id,
        monthKey: '2026-04',
        platform: 'instagram',
        severity: 'warning',
        title: 'Abril sin datos disponibles (S/D)',
        description: 'No existen exportaciones disponibles para Instagram en abril 2026; se mantiene marcado como S/D sin interpolar.',
        status: 'documented'
      },
      {
        brandId: brand.id,
        monthKey: '2026-10',
        platform: 'instagram',
        severity: 'discrepancy',
        title: 'Discrepancia octubre: CSV (19.689) vs. Panel Profesional (18.523) vs. Suma reporte (20.196)',
        description: 'Documentado en sección 5 de la Documentación Maestra. Pendiente revalidar con la importación de los CSV originales de octubre.',
        status: 'open'
      },
      {
        brandId: brand.id,
        monthKey: '2026-11',
        platform: 'instagram',
        severity: 'info',
        title: 'Panel Profesional (83.781) vs. Acumulado de 7 piezas (121.398)',
        description: 'Las cifras globales del Panel Profesional son distintas a la suma de piezas exportadas (incluye audiencias de colaboraciones). Ambos ámbitos se conservan separados.',
        status: 'documented'
      },
      {
        brandId: brand.id,
        monthKey: '2026-11',
        platform: 'facebook',
        severity: 'warning',
        title: 'Facebook sin datos de bajas (unfollows) ni demografía',
        description: 'Los 66 seguimientos registrados no equivalen a crecimiento neto. Espectadores diarios (980) es suma de 30 días, no alcance único.',
        status: 'documented'
      }
    ]
  });

  console.log('Base de datos inicializada con catálogo y referencia PDF Nov 2026.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
