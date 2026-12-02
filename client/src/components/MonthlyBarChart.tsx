import React from 'react';
import { formatIntEs } from '../utils/formatters';

interface BarPoint {
  monthKey: string;
  label: string;
  views: number | null;
  dataStatus: string;
}

interface MonthlyBarChartProps {
  data: BarPoint[];
  activeMonthKey: string;
  onSelectMonth?: (monthKey: string) => void;
  heightClass?: string;
}

export const MonthlyBarChart: React.FC<MonthlyBarChartProps> = ({
  data,
  activeMonthKey,
  onSelectMonth,
  heightClass = 'h-64'
}) => {
  const maxVal = Math.max(1, ...data.map((d) => d.views ?? 0));

  return (
    <div className="w-full pt-6">
      <div className={`grid grid-cols-12 items-end gap-2 sm:gap-3 border-b-2 border-slate-600 px-2 pb-1 ${heightClass}`}>
        {data.map((point) => {
          const isActive = point.monthKey === activeMonthKey;
          const isNoData = point.views === null || point.dataStatus === 'no_data';
          const pct = isNoData ? 0 : Math.max(point.views === 0 ? 1.5 : 4, ((point.views ?? 0) / maxVal) * 85);

          return (
            <button
              key={point.monthKey}
              type="button"
              onClick={() => onSelectMonth?.(point.monthKey)}
              className="group flex h-full flex-col items-center justify-end focus:outline-none"
              title={`${point.label}: ${isNoData ? 'Sin datos (S/D)' : formatIntEs(point.views)}`}
            >
              <span
                className={`mb-1.5 text-[11px] sm:text-xs font-bold tabular-nums transition-transform group-hover:scale-105 ${
                  isNoData ? 'text-[#53677E]' : isActive ? 'text-[#092D63]' : 'text-slate-800'
                }`}
              >
                {isNoData ? 'S/D' : formatIntEs(point.views)}
              </span>
              {isNoData ? (
                <div className="h-0 w-full" />
              ) : (
                <div
                  style={{ height: `${pct}%` }}
                  className={`w-full max-w-[44px] rounded-t-[2px] transition-all duration-300 ${
                    isActive
                      ? 'bg-[#FFD02C] shadow-[0_2px_6px_rgba(255,208,44,0.45)]'
                      : 'bg-[#123D80] group-hover:bg-[#092D63]'
                  }`}
                />
              )}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-12 gap-2 sm:gap-3 px-2 pt-2">
        {data.map((point) => {
          const isActive = point.monthKey === activeMonthKey;
          return (
            <div
              key={point.monthKey}
              className={`text-center text-xs font-semibold ${
                isActive ? 'text-[#092D63] font-bold underline decoration-[#FFD02C] decoration-2 underline-offset-4' : 'text-slate-700'
              }`}
            >
              {point.label}
            </div>
          );
        })}
      </div>
    </div>
  );
};
