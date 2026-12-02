import React from 'react';

interface SectionHeaderProps {
  eyebrow: string;
  title: string;
  subtitle?: string;
  showMiniGoldBar?: boolean;
  rightSlot?: React.ReactNode;
}

export const ReportSectionHeader: React.FC<SectionHeaderProps> = ({
  eyebrow,
  title,
  subtitle,
  showMiniGoldBar = true,
  rightSlot
}) => {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        {showMiniGoldBar && <div className="mb-2 h-1 w-12 bg-[#FFD02C]" />}
        <div className="text-xs font-bold uppercase tracking-wider text-[#123D80]">{eyebrow}</div>
        <h2 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-[#092D63]">{title}</h2>
        {subtitle && <p className="mt-1.5 text-sm text-[#53677E]">{subtitle}</p>}
      </div>
      {rightSlot && <div>{rightSlot}</div>}
    </div>
  );
};
