import React from 'react';
import { formatDecimalEs, formatIntEs } from '../utils/formatters';

interface SourceSplitBarProps {
  followersViews: number | null;
  nonFollowersViews: number | null;
}

export const SourceSplitBar: React.FC<SourceSplitBarProps> = ({ followersViews, nonFollowersViews }) => {
  const f = followersViews ?? 0;
  const nf = nonFollowersViews ?? 0;
  const total = f + nf;

  if (total <= 0) {
    return <p className="text-sm text-[#53677E] italic">Sin desglose seguidores vs. no seguidores para este mes.</p>;
  }

  const fPct = (f / total) * 100;
  const nfPct = (nf / total) * 100;

  return (
    <div>
      <div className="text-xs font-bold uppercase tracking-wider text-[#123D80] mb-2">
        ORIGEN DE LAS VISUALIZACIONES
      </div>
      <div className="flex h-7 w-full overflow-hidden rounded-[2px] border border-slate-200">
        <div
          style={{ width: `${Math.max(fPct, 1.5)}%` }}
          className="bg-[#FFD02C] transition-all duration-300"
          title={`Seguidores: ${formatIntEs(f)} (${formatDecimalEs(fPct, 1)}%)`}
        />
        <div
          style={{ width: `${Math.max(nfPct, 1.5)}%` }}
          className="bg-[#123D80] transition-all duration-300"
          title={`No seguidores: ${formatIntEs(nf)} (${formatDecimalEs(nfPct, 1)}%)`}
        />
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-[#092D63] tabular-nums">
        <span>
          {formatIntEs(f)} | seguidores ({formatDecimalEs(fPct, 1)}%)
        </span>
        <span>
          {formatIntEs(nf)} | no seguidores ({formatDecimalEs(nfPct, 1)}%)
        </span>
      </div>
    </div>
  );
};
