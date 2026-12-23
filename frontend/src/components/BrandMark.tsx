import React from 'react';

interface BrandMarkProps {
  compact?: boolean;
  onDark?: boolean;
}

export const BrandMark: React.FC<BrandMarkProps> = ({ compact = false, onDark = false }) => {
  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <svg
        width={compact ? 28 : 30}
        height={compact ? 28 : 30}
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect
          width="32"
          height="32"
          rx="8"
          fill={onDark ? '#F1E2D1' : '#810B38'}
        />
        <path
          d="M9 11.5H23M16 11.5V22M11 22H21"
          stroke={onDark ? '#541A1A' : '#FFFFFF'}
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <circle cx="11" cy="16.5" r="1.5" fill={onDark ? '#810B38' : '#F1E2D1'} />
        <circle cx="21" cy="16.5" r="1.5" fill={onDark ? '#810B38' : '#F1E2D1'} />
      </svg>
      <span
        className={`font-display text-[22px] font-semibold tracking-tight leading-none ${
          onDark ? 'text-cream' : 'text-brown'
        }`}
      >
        TabTally
      </span>
    </span>
  );
};
