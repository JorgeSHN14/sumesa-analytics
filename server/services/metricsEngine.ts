/**
 * Motor puro de cálculo y reglas metodológicas de Sumesa Analytics.
 * Centraliza fórmulas para Fase 1 (dashboard) y futura Fase 3 (reportes PPTX/PDF).
 */

export function calcPctVariation(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous === 0) return null;
  return ((current - previous) / previous) * 100;
}

export function calcPpVariation(currentPct: number | null, previousPct: number | null): number | null {
  if (currentPct === null || previousPct === null) return null;
  return currentPct - previousPct;
}

export function calcEngagementOverReach(interactions: number | null, reach: number | null): number | null {
  if (interactions === null || reach === null || reach <= 0) return null;
  return (interactions / reach) * 100;
}

export function calcGoalCompliance(actual: number | null, target: number | null): number | null {
  if (actual === null || target === null || target <= 0) return null;
  return (actual / target) * 100;
}

/**
 * Regla metodológica: Nunca derivar crecimiento neto si falta alguno de los componentes
 * (follows y unfollows), salvo que venga un crecimiento neto validado explícitamente.
 */
export function calcNetFollowerGrowth(follows: number | null, unfollows: number | null): number | null {
  if (follows === null || unfollows === null) return null;
  return follows - unfollows;
}

export function calcMedian(values: number[]): number | null {
  const valid = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (valid.length === 0) return null;
  const mid = Math.floor(valid.length / 2);
  if (valid.length % 2 === 0) {
    return (valid[mid - 1] + valid[mid]) / 2;
  }
  return valid[mid];
}

export function classifyBenchmark(currentAvg: number | null, historicalMedian: number | null): 'Alto' | 'Normal' | 'Bajo' | 'S/D' {
  if (currentAvg === null || historicalMedian === null || historicalMedian <= 0) return 'S/D';
  const ratio = currentAvg / historicalMedian;
  if (ratio >= 1.25) return 'Alto';
  if (ratio >= 0.75) return 'Normal';
  return 'Bajo';
}

export function getPreviousMonthKey(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  if (!year || !month) return monthKey;
  if (month === 1) return `${year - 1}-12`;
  return `${year}-${String(month - 1).padStart(2, '0')}`;
}

export function getMonthDateBounds(monthKey: string): { startDate: string; endDate: string } {
  const [yStr, mStr] = monthKey.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    startDate: `${year}-${String(month).padStart(2, '0')}-01`,
    endDate: `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`
  };
}

export function formatMonthShortEs(monthKey: string): string {
  const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  const idx = Number(monthKey.split('-')[1]) - 1;
  return months[idx] ?? monthKey;
}

export function formatMonthFullEs(monthKey: string): string {
  const months = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
  ];
  const [y, m] = monthKey.split('-');
  const idx = Number(m) - 1;
  return `${months[idx] ?? m} ${y}`;
}
