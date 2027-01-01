import React, { useMemo } from 'react';
import { BookOpen, ClipboardCheck, Compass, Coins, MessageSquare, User, Users } from 'lucide-react';
import type { AppPage } from './TopNav';

interface MobileNavProps {
  activePage: AppPage;
  onNavigate: (page: AppPage) => void;
  onPrefetch?: (page: AppPage) => void;
  isAdmin?: boolean;
  pendingCount?: number;
}

export function MobileNav({
  activePage,
  onNavigate,
  onPrefetch,
  isAdmin = false,
  pendingCount = 0,
}: MobileNavProps) {
  const items = useMemo(
    () => [
      { id: 'discover' as AppPage, label: 'Discover', icon: Compass },
      { id: 'courses' as AppPage, label: 'Courses', icon: BookOpen },
      { id: 'community' as AppPage, label: 'Community', icon: Users },
      { id: 'messages' as AppPage, label: 'Messages', icon: MessageSquare },
      { id: 'wallet' as AppPage, label: 'Rewards', icon: Coins },
      ...(isAdmin
        ? [
            {
              id: 'approvals' as AppPage,
              label: 'Approve',
              icon: ClipboardCheck,
              badge: pendingCount > 0 ? pendingCount : undefined,
            },
          ]
        : []),
      { id: 'profile' as AppPage, label: 'Profile', icon: User },
    ],
    [isAdmin, pendingCount]
  );

  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed inset-x-0 bottom-0 z-50 border-t border-[#E2D8C8] px-1 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] md:hidden"
      style={{ backgroundColor: 'var(--lg-mobile-nav-bg)' }}
    >
      <div className={`mx-auto grid max-w-lg ${isAdmin ? 'grid-cols-7' : 'grid-cols-6'}`}>
        {items.map((item) => {
          const Icon = item.icon;
          const active = activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onMouseEnter={() => onPrefetch?.(item.id)}
              onFocus={() => onPrefetch?.(item.id)}
              onTouchStart={() => onPrefetch?.(item.id)}
              onClick={() => onNavigate(item.id)}
              aria-label={item.label}
              aria-current={active ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl py-1 font-medium transition-colors ${
                isAdmin ? 'text-[9px] tracking-tight sm:text-[10px]' : 'text-[9.5px] sm:text-[10px]'
              } ${
                active ? 'bg-[#F3EDE2] text-[var(--brand-pine)]' : 'text-[#5E5044] hover:text-[#231B15]'
              }`}
            >
              <div className="relative">
                <Icon className="h-[18px] w-[18px]" />
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span className="font-mono-tabular absolute -right-2.5 -top-1 rounded-full bg-[#FF5A36] px-1 py-[1px] text-[9px] font-semibold leading-none text-white">
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                )}
              </div>
              <span className="max-w-full truncate px-0.5">{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
