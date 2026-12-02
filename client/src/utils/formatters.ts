export function formatIntEs(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return 'S/D';
  return Math.round(val).toLocaleString('es-EC');
}

export function formatDecimalEs(val: number | null | undefined, decimals = 1): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return 'S/D';
  return val.toLocaleString('es-EC', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });
}

export function formatPctEs(val: number | null | undefined, decimals = 2, withSign = false): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return 'S/D';
  const sign = withSign && val > 0 ? '+' : '';
  return `${sign}${formatDecimalEs(val, decimals)}%`;
}

export function formatPpEs(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return 'S/D';
  const sign = val > 0 ? '+' : '';
  return `${sign}${formatDecimalEs(val, 2)} pp`;
}

export function formatMonthTitleEs(monthKey: string): string {
  const names = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
  ];
  const [y, m] = monthKey.split('-');
  const idx = Number(m) - 1;
  return `${names[idx] ?? m} ${y}`;
}

export function sourceBadgeLabel(source: string | null | undefined): { text: string; tone: string } {
  switch (source) {
    case 'meta_api':
      return { text: 'API Meta', tone: 'bg-emerald-50 text-emerald-800 border-emerald-200' };
    case 'csv_business_suite':
      return { text: 'CSV Business Suite', tone: 'bg-[#EFF4FA] text-[#123D80] border-blue-200' };
    case 'manual':
      return { text: 'Manual', tone: 'bg-[#FFF2C6] text-[#092D63] border-[#F4D87A]' };
    case 'report_pdf_reference':
      return { text: 'Ref. PDF Nov 2026', tone: 'bg-slate-100 text-slate-700 border-slate-200' };
    default:
      return { text: 'S/D', tone: 'bg-slate-50 text-slate-400 border-slate-200' };
  }
}
