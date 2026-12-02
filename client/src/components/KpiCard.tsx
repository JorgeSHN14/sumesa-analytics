import React from 'react';

interface KpiCardProps {
  label: string;
  value: string;
  subtext?: string;
  variant?: 'ice' | 'cream';
  badge?: string | null;
}

export const KpiCard: React.FC<KpiCardProps> = ({
  label,
  value,
  subtext,
  variant = 'ice',
  badge
}) => {
  const bg = variant === 'cream' ? 'bg-[#FFF2C6]' : 'bg-[#EFF4FA]';
  return (
    <div className={`sumesa-card relative border-l-4 border-[#FFD02C] ${bg} px-5 py-4`}>
      <div className="flex items-start justify-between gap-2">
        <span className="text-sm font-bold text-[#123D80]">{label}</span>
        {badge && (
          <span className="rounded px-1.5 py-0.5 text-[10px] font-semibold bg-white/80 text-[#53677E] border border-slate-200">
            {badge}
          </span>
        )}
      </div>
      <div className="mt-2 text-3xl sm:text-4xl font-bold tracking-tight text-[#092D63] tabular-nums">
        {value}
      </div>
      {subtext && <div className="mt-2 text-xs sm:text-sm text-[#53677E]">{subtext}</div>}
    </div>
  );
};
