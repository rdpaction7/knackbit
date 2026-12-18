import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { useUiSettings } from '@/src/contexts/UiSettingsContext';
import { useLiquidGlassSheen } from '@/src/components/ui/LiquidGlassPrimitives';

export type AppPage =
  | 'landing'
  | 'discover'
  | 'courses'
  | 'swaps'
  | 'messages'
  | 'wallet'
  | 'profile'
  | 'approvals'
  | 'admin'
  | 'verify'
  | 'privacy'
  | 'terms';

interface TopNavProps {
  activePage: AppPage;
  onNavigate: (page: AppPage) => void;
  onOpenAuth: () => void;
  isSignedIn: boolean;
  isDemo: boolean;
  isAdmin: boolean;
  isOwner?: boolean;
  pendingAdminCount?: number;
  balance: number;
  displayName: string;
}

export function TopNav({
  activePage,
  onNavigate,
  onOpenAuth,
  isSignedIn,
  isDemo,
  isAdmin,
  isOwner = false,
  pendingAdminCount = 0,
  balance,
  displayName,
}: TopNavProps) {
  const { isClassicUi, lowAnimations, reduceTransparency } = useUiSettings();
  const { sheenProps } = useLiquidGlassSheen<HTMLDivElement>(
    isClassicUi || lowAnimations || reduceTransparency
  );
  const [compact, setCompact] = useState(false);
  const lastScrollY = useRef(0);

  useEffect(() => {
    if (isClassicUi) {
      setCompact(false);
      return;
    }
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        const y = window.scrollY || 0;
        if (y < 36) {
          setCompact(false);
        } else if (y > lastScrollY.current + 12 && y > 72) {
          setCompact(true);
        } else if (y < lastScrollY.current - 12) {
          setCompact(false);
        }
        lastScrollY.current = y;
        ticking = false;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [isClassicUi]);

  const navItems: Array<{ id: AppPage; label: string }> = [
    { id: 'discover', label: 'Discover' },
    { id: 'courses', label: 'Courses' },
    { id: 'swaps', label: 'Swaps' },
    { id: 'messages', label: 'Messages' },
    { id: 'wallet', label: 'Rewards' },
  ];

  /* Classic Old UI Sticky Header */
  if (isClassicUi) {
    return (
      <header className="sticky top-0 z-40 border-b border-[#E2D8C8] bg-[#FAF7F2]/95 px-4 sm:px-6 lg:px-8">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4">
          <a
            href="/"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                onNavigate('landing');
              }
            }}
            className="inline-flex shrink-0 items-center gap-2.5 text-left"
          >
            <img
              src="/favicon.png"
              alt="SkillSwap Logo"
              width={32}
              height={32}
              decoding="async"
              className="h-8 w-8 shrink-0 rounded-lg border border-[#E2D8C8] object-cover"
            />
            <span className="font-serif-display text-xl font-semibold tracking-tight text-[#231B15]">
              SkillSwap
            </span>
          </a>

          <nav aria-label="Primary navigation" className="hidden items-center gap-1 md:flex">
            {navItems.map((item) => {
              const active = activePage === item.id;
              const isPublicRoute = item.id === 'discover' || item.id === 'courses';
              const cls = `whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                active
                  ? 'bg-[#F3EDE2] text-[#231B15]'
                  : 'text-[#5E5044] hover:bg-[#F3EDE2]/70 hover:text-[#231B15]'
              }`;
              if (isPublicRoute) {
                return (
                  <a
                    key={item.id}
                    href={`/${item.id}`}
                    aria-current={active ? 'page' : undefined}
                    onClick={(e) => {
                      if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                        e.preventDefault();
                        onNavigate(item.id);
                      }
                    }}
                    className={cls}
                  >
                    {item.label}
                  </a>
                );
              }
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className={cls}
                >
                  {item.label}
                </button>
              );
            })}

            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => onNavigate('approvals')}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                    activePage === 'approvals'
                      ? 'bg-[#F3EDE2] text-[#231B15]'
                      : 'text-[#8C6239] hover:bg-[#F3EDE2]/70 hover:text-[#231B15]'
                  }`}
                >
                  <span>Approvals</span>
                  {pendingAdminCount > 0 && (
                    <span className="font-mono-tabular rounded-full bg-[#8C6239] px-1.5 py-0.5 text-[10px] font-semibold leading-none text-[#FAF7F2]">
                      {pendingAdminCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('admin')}
                  className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                    activePage === 'admin'
                      ? 'bg-[#F3EDE2] text-[#231B15]'
                      : 'text-[#8C6239] hover:bg-[#F3EDE2]/70 hover:text-[#231B15]'
                  }`}
                >
                  {isOwner ? 'Owner' : 'Admin'}
                </button>
              </>
            )}
          </nav>

          <div className="flex shrink-0 items-center">
            {isSignedIn ? (
              <button
                type="button"
                onClick={() => onNavigate('profile')}
                className="whitespace-nowrap rounded-lg border border-[#E2D8C8] bg-[#FFFDF9] px-3.5 py-1.5 text-sm font-medium text-[#231B15] transition-colors hover:bg-[#F3EDE2]"
              >
                <span className="inline-block max-w-[130px] truncate align-bottom">{displayName}</span>
                <span aria-hidden="true" className="mx-1.5 text-[#847566]">·</span>
                <span className="font-mono-tabular font-semibold text-[#8C6239]">{balance} SC</span>
              </button>
            ) : isDemo ? (
              <button
                type="button"
                onClick={onOpenAuth}
                className="whitespace-nowrap rounded-lg bg-[#231B15] px-4 py-1.5 text-sm font-medium text-[#FAF7F2] transition-colors hover:bg-[#3A2E25]"
              >
                Demo Mode · Sign In
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenAuth}
                className="whitespace-nowrap rounded-lg bg-[#231B15] px-4 py-1.5 text-sm font-medium text-[#FAF7F2] transition-colors hover:bg-[#3A2E25]"
              >
                Join SkillSwap
              </button>
            )}
          </div>
        </div>
      </header>
    );
  }

  /* Liquid Glass Floating Pill Top Bar */
  return (
    <header className="sticky top-2.5 z-40 px-3 sm:top-3 sm:px-6 lg:px-8">
      <div
        {...sheenProps}
        className={`lg-glass-refract lg-sheen mx-auto flex max-w-7xl items-center justify-between gap-4 rounded-full px-4 py-2 will-change-transform transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] sm:px-6 ${
          compact ? 'scale-[0.97]' : 'scale-100'
        }`}
      >
        {/* Zone 1: Brand Logo & Wordmark */}
        <a
          href="/"
          onClick={(e) => {
            if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
              e.preventDefault();
              onNavigate('landing');
            }
          }}
          className="group inline-flex shrink-0 items-center gap-2.5 rounded-full py-0.5 pr-2 text-left focus-visible:outline-2 focus-visible:outline-[#0066D6]"
        >
          <img
            src="/favicon.png"
            alt="SkillSwap Logo"
            width={34}
            height={34}
            decoding="async"
            className="h-8 w-8 shrink-0 rounded-full border border-white/60 object-cover shadow-xs"
          />
          <span className="font-serif-display text-lg font-semibold tracking-tight text-[#231B15] sm:text-xl">
            SkillSwap
          </span>
        </a>

        {/* Zone 2: Floating Liquid Glass Pill Tab Strip */}
        <nav
          aria-label="Primary navigation"
          className="hidden items-center gap-0.5 rounded-full bg-black/[0.04] p-1 dark:bg-white/[0.05] md:flex"
        >
          {navItems.map((item) => {
            const active = activePage === item.id;
            const isPublicRoute = item.id === 'discover' || item.id === 'courses';
            const baseCls = `relative z-10 shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-medium transition-all duration-150 active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-[#0066D6] ${
              active ? 'text-[#231B15]' : 'text-[#5E5044] hover:text-[#231B15]'
            }`;
            const activePill = active && (
              <motion.span
                layoutId="topnav-active-pill"
                transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                style={{
                  background: 'var(--lg-surface-active-pill)',
                  borderColor: 'var(--lg-pill-active-border)',
                }}
                className="absolute inset-0 -z-10 rounded-full border shadow-[inset_0_1.5px_1px_var(--lg-rim-top),inset_0_-1px_1px_var(--lg-rim-bottom),0_4px_12px_rgba(15,23,42,0.10)]"
              />
            );

            if (isPublicRoute) {
              return (
                <a
                  key={item.id}
                  href={`/${item.id}`}
                  aria-current={active ? 'page' : undefined}
                  onClick={(e) => {
                    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                      e.preventDefault();
                      onNavigate(item.id);
                    }
                  }}
                  className={baseCls}
                >
                  {activePill}
                  {item.label}
                </a>
              );
            }
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={baseCls}
              >
                {activePill}
                {item.label}
              </button>
            );
          })}

          {isAdmin && (
            <>
              <button
                type="button"
                onClick={() => onNavigate('approvals')}
                className={`relative z-10 inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-medium transition-all duration-150 active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-[#0066D6] ${
                  activePage === 'approvals' ? 'text-[#231B15]' : 'text-[#8C6239] hover:text-[#231B15]'
                }`}
              >
                {activePage === 'approvals' && (
                  <motion.span
                    layoutId="topnav-active-pill"
                    transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                    style={{
                      background: 'var(--lg-surface-active-pill)',
                      borderColor: 'var(--lg-pill-active-border)',
                    }}
                    className="absolute inset-0 -z-10 rounded-full border shadow-[inset_0_1.5px_1px_var(--lg-rim-top),inset_0_-1px_1px_var(--lg-rim-bottom),0_4px_12px_rgba(15,23,42,0.10)]"
                  />
                )}
                <span>Approvals</span>
                {pendingAdminCount > 0 && (
                  <span className="font-mono-tabular rounded-full bg-[#8C6239] px-1.5 py-0.5 text-[10px] font-semibold leading-none text-[#FAF7F2]">
                    {pendingAdminCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => onNavigate('admin')}
                className={`relative z-10 inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-medium transition-all duration-150 active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-[#0066D6] ${
                  activePage === 'admin' ? 'text-[#231B15]' : 'text-[#8C6239] hover:text-[#231B15]'
                }`}
              >
                {activePage === 'admin' && (
                  <motion.span
                    layoutId="topnav-active-pill"
                    transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                    style={{
                      background: 'var(--lg-surface-active-pill)',
                      borderColor: 'var(--lg-pill-active-border)',
                    }}
                    className="absolute inset-0 -z-10 rounded-full border shadow-[inset_0_1.5px_1px_var(--lg-rim-top),inset_0_-1px_1px_var(--lg-rim-bottom),0_4px_12px_rgba(15,23,42,0.10)]"
                  />
                )}
                <span>{isOwner ? 'Owner' : 'Admin'}</span>
              </button>
            </>
          )}
        </nav>

        {/* Zone 3: Single Primary Pill Action */}
        <div className="flex shrink-0 items-center">
          {isSignedIn ? (
            <button
              type="button"
              onClick={() => onNavigate('profile')}
              className="shrink-0 whitespace-nowrap rounded-full border border-[#E2D8C8] bg-[#FFFDF9] px-3.5 py-1.5 text-sm font-medium text-[#231B15] transition-colors hover:bg-[#F3EDE2] focus-visible:outline-2 focus-visible:outline-[#0066D6]"
            >
              <span className="inline-block max-w-[130px] truncate align-bottom">{displayName}</span>
              <span aria-hidden="true" className="mx-1.5 text-[#847566]">·</span>
              <span className="font-mono-tabular font-semibold text-[#8C6239]">{balance} SC</span>
            </button>
          ) : isDemo ? (
            <button
              type="button"
              onClick={onOpenAuth}
              className="shrink-0 whitespace-nowrap rounded-full bg-[#231B15] px-4 py-1.5 text-sm font-medium text-[#FAF7F2] transition-colors hover:bg-[#3A2E25] focus-visible:outline-2 focus-visible:outline-[#0066D6]"
            >
              Demo Mode · Sign In
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="shrink-0 whitespace-nowrap rounded-full bg-[#231B15] px-4 py-1.5 text-sm font-medium text-[#FAF7F2] transition-colors hover:bg-[#3A2E25] focus-visible:outline-2 focus-visible:outline-[#0066D6]"
            >
              Join SkillSwap
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
