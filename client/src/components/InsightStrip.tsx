import React from 'react';

interface InsightStripProps {
  text: string;
  variant?: 'navy' | 'cream';
  sourceFooter?: string;
  pageNumber?: string;
}

export const InsightStrip: React.FC<InsightStripProps> = ({
  text,
  variant = 'navy',
  sourceFooter,
  pageNumber
}) => {
  const stripStyle =
    variant === 'cream'
      ? 'bg-[#FFF2C6] border border-[#F4D87A] text-[#092D63]'
      : 'bg-[#123D80] text-white';

  return (
    <div className="mt-6">
      <div className={`sumesa-card px-5 py-3.5 text-sm font-semibold ${stripStyle}`}>{text}</div>
      {sourceFooter && (
        <div className="mt-4">
          <div className="h-[2px] w-full bg-[#FFD02C]" />
          <div className="mt-2 flex items-center justify-between text-xs text-[#53677E]">
            <span>{sourceFooter}</span>
            {pageNumber && <span className="font-bold text-[#092D63]">{pageNumber}</span>}
          </div>
        </div>
      )}
    </div>
  );
};
