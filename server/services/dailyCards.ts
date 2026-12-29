import {
  calcNetFollowerGrowth,
  calcPctVariation,
  getMonthDateBounds
} from './metricsEngine';
import { addDaysIso } from './timeUtils';

export interface DailyMetricInputRow {
  metricDate: string;
  sourceScope: string;
  metricKey: string;
  metricValue: number | null;
}

export type MonthlyMetricMapLike = Map<
  string,
  { value: number | null; dataStatus: string; sourceSystem: string; notes: string | null }
>;

interface CardDefinition {
  key: string;
  metricKey: string;
  monthlyMetricKey: string;
  title: string;
  subtitle: string;
  isNonAdditive: boolean;
  includeFollowDetails?: boolean;
}

export interface DailySeriesPoint {
  date: string;
  day: number;
  value: number | null;
  unfollows?: number | null;
  netGrowth?: number | null;
}

export interface BusinessSuiteDailyCard {
  key: string;
  metricKey: string;
  sourceScope: string;
  title: string;
  subtitle: string;
  isNonAdditive: boolean;
  summaryValue: number | null;
  summaryDeltaPct: number | null;
  dailySum: number | null;
  dailyAvg: number | null;
  daysWithData: number;
  totalDaysInMonth: number;
  peakDay: { date: string; day: number; value: number } | null;
  unfollowsSum?: number | null;
  netGrowthSum?: number | null;
  series: DailySeriesPoint[];
}

const CARD_DEFS: Record<'instagram' | 'facebook', { sourceScope: string; cards: CardDefinition[] }> = {
  instagram: {
    sourceScope: 'account_panel',
    cards: [
      {
        key: 'views',
        metricKey: 'views',
        monthlyMetricKey: 'views',
        title: 'Visualizaciones',
        subtitle: 'Total diario de vistas en reels, publicaciones e historias',
        isNonAdditive: false
      },
      {
        key: 'reach',
        metricKey: 'daily_reach',
        monthlyMetricKey: 'panel_viewers',
        title: 'Alcance',
        subtitle: 'Cuentas únicas alcanzadas por día (la suma diaria no equivale al alcance único del mes)',
        isNonAdditive: true
      },
      {
        key: 'interactions',
        metricKey: 'interactions',
        monthlyMetricKey: 'interactions',
        title: 'Interacciones',
        subtitle: 'Interacciones diarias con contenido de Instagram',
        isNonAdditive: false
      },
      {
        key: 'link_clicks',
        metricKey: 'bio_link_taps',
        monthlyMetricKey: 'bio_link_taps',
        title: 'Clics en el enlace',
        subtitle: 'Toques diarios en enlaces y botones del perfil',
        isNonAdditive: false
      },
      {
        key: 'profile_visits',
        metricKey: 'profile_visits',
        monthlyMetricKey: 'profile_visits',
        title: 'Visitas',
        subtitle: 'Visitas diarias al perfil de Instagram',
        isNonAdditive: false
      },
      {
        key: 'follows',
        metricKey: 'follows',
        monthlyMetricKey: 'follows',
        title: 'Seguidores',
        subtitle: 'Altas diarias de seguidores (incluye bajas y crecimiento neto en detalle)',
        isNonAdditive: false,
        includeFollowDetails: true
      }
    ]
  },
  facebook: {
    sourceScope: 'page_overview',
    cards: [
      {
        key: 'views',
        metricKey: 'views',
        monthlyMetricKey: 'views',
        title: 'Visualizaciones',
        subtitle: 'Visualizaciones diarias de página y contenido (page_media_view)',
        isNonAdditive: false
      },
      {
        key: 'viewers',
        metricKey: 'daily_viewers_sum',
        monthlyMetricKey: 'daily_viewers_sum',
        title: 'Espectadores',
        subtitle: 'Espectadores únicos diarios (la suma de días no equivale a personas únicas mensuales)',
        isNonAdditive: true
      },
      {
        key: 'interactions',
        metricKey: 'interactions',
        monthlyMetricKey: 'interactions',
        title: 'Interacciones',
        subtitle: 'Interacciones diarias con el contenido de la página',
        isNonAdditive: false
      },
      {
        key: 'link_clicks',
        metricKey: 'link_clicks',
        monthlyMetricKey: 'link_clicks',
        title: 'Clics en el enlace',
        subtitle: 'Clics diarios en información de contacto y botón CTA',
        isNonAdditive: false
      },
      {
        key: 'profile_visits',
        metricKey: 'profile_visits',
        monthlyMetricKey: 'profile_visits',
        title: 'Visitas',
        subtitle: 'Visitas diarias totales a la página de Facebook',
        isNonAdditive: false
      },
      {
        key: 'follows',
        metricKey: 'follows',
        monthlyMetricKey: 'follows',
        title: 'Seguidores',
        subtitle: 'Seguidores ganados por día (incluye bajas y crecimiento neto en detalle)',
        isNonAdditive: false,
        includeFollowDetails: true
      }
    ]
  }
};

function enumerateMonthDates(monthKey: string): string[] {
  const { startDate, endDate } = getMonthDateBounds(monthKey);
  const dates: string[] = [];
  let cur = startDate;
  while (cur <= endDate) {
    dates.push(cur);
    cur = addDaysIso(cur, 1);
  }
  return dates;
}

export function buildDailyBusinessSuiteCards(
  platform: 'instagram' | 'facebook',
  monthKey: string,
  dailyRows: DailyMetricInputRow[],
  currMonthly: MonthlyMetricMapLike,
  prevMonthly: MonthlyMetricMapLike
): BusinessSuiteDailyCard[] {
  const cfg = CARD_DEFS[platform];
  const monthDates = enumerateMonthDates(monthKey);

  const byDateAndKey = new Map<string, number | null>();
  for (const row of dailyRows) {
    if (row.sourceScope !== cfg.sourceScope) continue;
    byDateAndKey.set(`${row.metricDate}:${row.metricKey}`, row.metricValue);
  }

  return cfg.cards.map((def) => {
    let sum = 0;
    let count = 0;
    let peakDay: { date: string; day: number; value: number } | null = null;
    let unfollowsAcc = 0;
    let unfollowsCount = 0;

    const series: DailySeriesPoint[] = monthDates.map((dateStr) => {
      const dayNum = Number(dateStr.slice(8, 10));
      const val = byDateAndKey.get(`${dateStr}:${def.metricKey}`) ?? null;
      if (val !== null) {
        sum += val;
        count++;
        if (!peakDay || val > peakDay.value) {
          peakDay = { date: dateStr, day: dayNum, value: val };
        }
      }

      if (!def.includeFollowDetails) {
        return { date: dateStr, day: dayNum, value: val };
      }

      const unf = byDateAndKey.get(`${dateStr}:unfollows`) ?? null;
      if (unf !== null) {
        unfollowsAcc += unf;
        unfollowsCount++;
      }
      const netStored = byDateAndKey.get(`${dateStr}:net_growth`) ?? null;
      const net = netStored ?? calcNetFollowerGrowth(val, unf);
      return {
        date: dateStr,
        day: dayNum,
        value: val,
        unfollows: unf,
        netGrowth: net
      };
    });

    const dailySum = count > 0 ? sum : null;
    const dailyAvg = count > 0 ? sum / count : null;
    const monthlyCurrVal = currMonthly.get(`${cfg.sourceScope}:${def.monthlyMetricKey}`)?.value ?? null;
    const monthlyPrevVal = prevMonthly.get(`${cfg.sourceScope}:${def.monthlyMetricKey}`)?.value ?? null;
    const summaryValue = monthlyCurrVal ?? (!def.isNonAdditive && dailySum !== null ? dailySum : null);

    const card: BusinessSuiteDailyCard = {
      key: def.key,
      metricKey: def.metricKey,
      sourceScope: cfg.sourceScope,
      title: def.title,
      subtitle: def.subtitle,
      isNonAdditive: def.isNonAdditive,
      summaryValue,
      summaryDeltaPct: calcPctVariation(monthlyCurrVal, monthlyPrevVal),
      dailySum,
      dailyAvg,
      daysWithData: count,
      totalDaysInMonth: monthDates.length,
      peakDay,
      series
    };

    if (def.includeFollowDetails) {
      const unfMonthly = currMonthly.get(`${cfg.sourceScope}:unfollows`)?.value ?? null;
      const unfSum = unfMonthly ?? (unfollowsCount > 0 ? unfollowsAcc : null);
      const netMonthly = currMonthly.get(`${cfg.sourceScope}:net_growth`)?.value ?? null;
      card.unfollowsSum = unfSum;
      card.netGrowthSum = netMonthly ?? calcNetFollowerGrowth(summaryValue, unfSum);
    }

    return card;
  });
}
