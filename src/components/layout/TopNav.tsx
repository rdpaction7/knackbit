import React from 'react';
import { Award, Bell, Moon, Sun } from 'lucide-react';
import { MemberAvatar } from '@/src/components/ui/MemberAvatar';
import { SkillSwapRibbon, SkillSwapWordmark } from '@/src/components/ui/BrandMark';
import { useUiSettings } from '@/src/contexts/UiSettingsContext';

export type AppPage =
  | 'landing'
  | 'discover'
  | 'courses'
  | 'community'
  | 'messages'
  | 'wallet'
  | 'certificates'
  | 'notifications'
  | 'profile'
  | 'approvals'
  | 'admin'
  | 'verify'
  | 'portfolio'
  | 'privacy'
  | 'terms';

interface TopNavProps {
  activePage: AppPage;
  onNavigate: (page: AppPage) => void;
  onPrefetch?: (page: AppPage) => void;
  onOpenAuth: () => void;
  isSignedIn: boolean;
  isDemo: boolean;
  isAdmin: boolean;
  isOwner?: boolean;
  pendingAdminCount?: number;
  unreadNotificationsCount?: number;
  balance: number;
  displayName: string;
  avatarUrl?: string;
  userUid?: string;
}

export function TopNav({
  activePage,
  onNavigate,
  onPrefetch,
  onOpenAuth,
  isSignedIn,
  isDemo,
  isAdmin,
  isOwner = false,
  pendingAdminCount = 0,
  unreadNotificationsCount = 0,
  balance,
  displayName,
  avatarUrl = '',
  userUid = '',
}: TopNavProps) {
  const { isDark, toggleTheme } = useUiSettings();
  const navItems: Array<{ id: AppPage; label: string }> = [
    { id: 'discover', label: 'Discover' },
    { id: 'courses', label: 'Courses' },
    { id: 'community', label: 'Community' },
    { id: 'messages', label: 'Messages' },
    { id: 'wallet', label: 'Rewards' },
  ];

  const renderUserButton = () => {
    if (isSignedIn) {
      const profileActive = activePage === 'profile';
      return (
        <button
          type="button"
          onClick={() => onNavigate('profile')}
          onMouseEnter={() => onPrefetch?.('profile')}
          onFocus={() => onPrefetch?.('profile')}
          onTouchStart={() => onPrefetch?.('profile')}
          aria-label={`Profile — ${displayName}`}
          aria-current={profileActive ? 'page' : undefined}
          title={`${displayName} · ${balance} SC`}
          className={`inline-flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full transition-shadow focus-visible:outline-2 focus-visible:outline-[#008A5B] ${
            profileActive
              ? 'ring-2 ring-[var(--brand-pine)] ring-offset-2 ring-offset-[var(--lg-surface)]'
              : 'ring-1 ring-[#E2D8C8] hover:ring-[#8C6239]'
          }`}
        >
          <MemberAvatar
            name={displayName}
            seed={userUid || displayName}
            src={avatarUrl}
            size={32}
            interactive={false}
          />
        </button>
      );
    }

    if (isDemo) {
      return (
        <button
          type="button"
          onClick={onOpenAuth}
          className="shrink-0 whitespace-nowrap rounded-full bg-[#231B15] px-4 py-1.5 text-xs font-medium text-[#FAF7F2] transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-[#008A5B]"
        >
          Sign In
        </button>
      );
    }

    return (
      <button
        type="button"
        onClick={onOpenAuth}
        className="shrink-0 whitespace-nowrap rounded-full bg-[#231B15] px-4 py-1.5 text-xs font-medium text-[#FAF7F2] transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-[#008A5B]"
      >
        Join SkillSwap
      </button>
    );
  };

  return (
    <header className="sticky top-0 z-40 shrink-0 border-b border-[#E2D8C8]">
      <SkillSwapRibbon />
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-3 sm:gap-6 sm:px-6 lg:gap-8 lg:px-8">
        <a
          href="/"
          onClick={(e) => {
            if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
              e.preventDefault();
              onNavigate('landing');
            }
          }}
          className="inline-flex shrink-0 items-center whitespace-nowrap text-left"
        >
          <SkillSwapWordmark tone={isDark ? 'dark' : 'light'} markSize={26} />
        </a>

        <nav aria-label="Primary navigation" className="hidden items-center gap-4 md:flex lg:gap-6">
          {navItems.map((item) => {
            const active = activePage === item.id;
            const isPublicRoute = item.id === 'discover' || item.id === 'courses' || item.id === 'community';
            const cls = `relative shrink-0 whitespace-nowrap py-1 text-[13px] font-medium transition-colors ${
              active ? 'text-[#231B15]' : 'text-[#847566] hover:text-[#231B15]'
            }`;
            if (isPublicRoute) {
              return (
                <a
                  key={item.id}
                  href={`/${item.id}`}
                  aria-current={active ? 'page' : undefined}
                  onMouseEnter={() => onPrefetch?.(item.id)}
                  onFocus={() => onPrefetch?.(item.id)}
                  onTouchStart={() => onPrefetch?.(item.id)}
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
                aria-current={active ? 'page' : undefined}
                onMouseEnter={() => onPrefetch?.(item.id)}
                onFocus={() => onPrefetch?.(item.id)}
                onTouchStart={() => onPrefetch?.(item.id)}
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
                aria-current={activePage === 'approvals' ? 'page' : undefined}
                onMouseEnter={() => onPrefetch?.('approvals')}
                onFocus={() => onPrefetch?.('approvals')}
                onTouchStart={() => onPrefetch?.('approvals')}
                onClick={() => onNavigate('approvals')}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap py-1 text-[13px] font-medium transition-colors ${
                  activePage === 'approvals'
                    ? 'text-[#231B15]'
                    : 'text-[#8C6239] hover:text-[#231B15]'
                }`}
              >
                <span>Approvals</span>
                {pendingAdminCount > 0 && (
                  <span className="font-mono-tabular rounded-full bg-[#FF5A36] px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white">
                    {pendingAdminCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                aria-current={activePage === 'admin' ? 'page' : undefined}
                onMouseEnter={() => onPrefetch?.('admin')}
                onFocus={() => onPrefetch?.('admin')}
                onTouchStart={() => onPrefetch?.('admin')}
                onClick={() => onNavigate('admin')}
                className={`shrink-0 whitespace-nowrap py-1 text-[13px] font-medium transition-colors ${
                  activePage === 'admin'
                    ? 'text-[#231B15]'
                    : 'text-[#8C6239] hover:text-[#231B15]'
                }`}
              >
                {isOwner ? 'Owner' : 'Admin'}
              </button>
            </>
          )}
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#E2D8C8] bg-[#FFFDF9] text-[#5E5044] transition-colors hover:bg-[#F3EDE2] hover:text-[#231B15] focus-visible:outline-2 focus-visible:outline-[#008A5B]"
          >
            {isDark ? <Sun className="h-3.5 w-3.5 text-[#00D68F]" /> : <Moon className="h-3.5 w-3.5" />}
          </button>
          {isSignedIn && (
            <>
              <button
                type="button"
                onClick={() => onNavigate('certificates')}
                onMouseEnter={() => onPrefetch?.('certificates')}
                onFocus={() => onPrefetch?.('certificates')}
                onTouchStart={() => onPrefetch?.('certificates')}
                aria-label="My Certificates"
                aria-current={activePage === 'certificates' ? 'page' : undefined}
                title="Certificates"
                className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-[#008A5B] ${
                  activePage === 'certificates'
                    ? 'border-[var(--brand-pine)] bg-[#F3EDE2] text-[#231B15]'
                    : 'border-[#E2D8C8] bg-[#FFFDF9] text-[#5E5044] hover:bg-[#F3EDE2] hover:text-[#231B15]'
                }`}
              >
                <Award className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('notifications')}
                onMouseEnter={() => onPrefetch?.('notifications')}
                onFocus={() => onPrefetch?.('notifications')}
                onTouchStart={() => onPrefetch?.('notifications')}
                aria-label={
                  unreadNotificationsCount > 0
                    ? `Notifications (${unreadNotificationsCount} unread)`
                    : 'Notifications'
                }
                aria-current={activePage === 'notifications' ? 'page' : undefined}
                title="Notifications"
                className={`relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-[#008A5B] ${
                  activePage === 'notifications'
                    ? 'border-[var(--brand-pine)] bg-[#F3EDE2] text-[#231B15]'
                    : 'border-[#E2D8C8] bg-[#FFFDF9] text-[#5E5044] hover:bg-[#F3EDE2] hover:text-[#231B15]'
                }`}
              >
                <Bell className="h-3.5 w-3.5" />
                {unreadNotificationsCount > 0 && (
                  <span className="font-mono-tabular absolute -right-1 -top-1 flex h-[16px] min-w-[16px] items-center justify-center rounded-full bg-[#FF5A36] px-1 text-[9px] font-semibold leading-none text-white ring-2 ring-[var(--lg-surface)]">
                    {unreadNotificationsCount > 99 ? '99+' : unreadNotificationsCount}
                  </span>
                )}
              </button>
            </>
          )}
          {renderUserButton()}
        </div>
      </div>
    </header>
  );
}
