import React from 'react';

interface SkillSwapMarkProps {
  size?: number;
  tone?: 'light' | 'dark';
  className?: string;
}

/**
 * Iconic geometric SkillSwap brand emblem: two interlocking rounded exchange ribbons
 * representing a direct two-way swap of knowledge — Deep Pine/Mint + Signal Coral.
 */
export function SkillSwapMark({ size = 28, tone = 'light', className = '' }: SkillSwapMarkProps) {
  const upperRibbon = tone === 'dark' ? '#00D68F' : '#004D40';
  const lowerRibbon = '#FF5A36';
  const weaveBg = tone === 'dark' ? '#004D40' : '#FFFFFF';
  const weaveDot = tone === 'dark' ? '#FFFFFF' : '#00D68F';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      {/* Upper exchange ribbon (Pine / Mint) pointing right */}
      <path
        d="M6.5 16.5C6.5 11.2533 10.7533 7 16 7H25.5"
        stroke={upperRibbon}
        strokeWidth="5.4"
        strokeLinecap="round"
      />
      <path
        d="M23.5 3.5L29.5 7L23.5 10.5"
        stroke={upperRibbon}
        strokeWidth="4.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Lower exchange ribbon (Signal Coral) pointing left */}
      <path
        d="M33.5 23.5C33.5 28.7467 29.2467 33 24 33H14.5"
        stroke={lowerRibbon}
        strokeWidth="5.4"
        strokeLinecap="round"
      />
      <path
        d="M16.5 29.5L10.5 33L16.5 36.5"
        stroke={lowerRibbon}
        strokeWidth="4.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Central interlocking swap bridge */}
      <circle cx="20" cy="20" r="6.4" fill={weaveBg} />
      <circle cx="20" cy="20" r="4.2" fill={weaveDot} />
    </svg>
  );
}

interface SkillSwapWordmarkProps {
  tone?: 'light' | 'dark';
  markSize?: number;
  textClassName?: string;
}

/**
 * Unified SkillSwap lockup: emblem + crisp Bricolage Grotesque dual-tone wordmark.
 */
export function SkillSwapWordmark({
  tone = 'light',
  markSize = 26,
  textClassName = 'text-[19px]',
}: SkillSwapWordmarkProps) {
  return (
    <span className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap">
      <SkillSwapMark size={markSize} tone={tone} />
      <span
        className={`font-brand-display font-extrabold tracking-[-0.04em] ${textClassName} ${
          tone === 'dark' ? 'text-white' : 'text-[#004D40]'
        }`}
      >
        Skill
        <span className={tone === 'dark' ? 'text-[#00D68F]' : 'text-[#D94222]'}>Swap</span>
      </span>
    </span>
  );
}

/**
 * Razor-thin architectural tricolor brand signature strip (Pine · Mint · Coral).
 */
export function SkillSwapRibbon({ className = '' }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`flex h-[3px] w-full shrink-0 overflow-hidden ${className}`}
    >
      <span className="h-full w-[52%] bg-[#004D40]" />
      <span className="h-full w-[30%] bg-[#00D68F]" />
      <span className="h-full w-[18%] bg-[#FF5A36]" />
    </div>
  );
}
