import React from 'react';
import { formatDecimalEs } from '../utils/formatters';

interface AgeSegment {
  segmentKey: string;
  percentage: number | null;
}

export const AudienceAgeChart: React.FC<{ segments: AgeSegment[] }> = ({ segments }) => {
  if (!segments || segments.length === 0) {
    return <p className="text-sm text-[#53677E] italic">Sin distribución de edades disponible para este mes.</p>;
  }

  const maxPct = Math.max(1, ...segments.map((s) => s.percentage ?? 0));

  return (
    <div className="space-y-3">
      {segments.map((seg) => {
        const pct = seg.percentage ?? 0;
        const isPeak = pct === maxPct && pct > 0;
        const barWidth = Math.max(1.2, (pct / Math.max(maxPct, 40)) * 100);
        return (
          <div key={seg.segmentKey} className="grid grid-cols-[54px_1fr_58px] items-center gap-3">
            <span className="text-xs font-medium text-[#53677E] tabular-nums">{seg.segmentKey}</span>
            <div className="h-4 w-full bg-slate-100 rounded-[2px] overflow-hidden">
              <div
                style={{ width: `${barWidth}%` }}
                className={`h-full transition-all duration-300 ${isPeak ? 'bg-[#FFD02C]' : 'bg-[#123D80]'}`}
              />
            </div>
            <span className="text-right text-xs font-bold text-[#092D63] tabular-nums">
              {formatDecimalEs(pct, 1)}%
            </span>
          </div>
        );
      })}
    </div>
  );
};
