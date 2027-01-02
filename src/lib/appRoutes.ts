import type { AppPage } from '../components/layout/TopNav.tsx';

export const LEGAL_NOTICE_STORAGE_KEY = 'ss_legal_acknowledged_v1';

const PATH_TO_PAGE: Record<string, AppPage> = {
  '/': 'landing',
  '/discover': 'discover',
  '/courses': 'courses',
  '/community': 'community',
  '/swaps': 'messages',
  '/messages': 'messages',
  '/wallet': 'wallet',
  '/certificates': 'certificates',
  '/notifications': 'notifications',
  '/profile': 'profile',
  '/approvals': 'approvals',
  '/admin': 'admin',
  '/verify': 'verify',
  '/portfolio': 'portfolio',
  '/privacy': 'privacy',
  '/terms': 'terms',
};

export function getPageFromPathname(pathname: string): AppPage {
  const normalized = pathname === '/' ? '/' : pathname.replace(/\/+$/, '').toLowerCase() || '/';
  if (normalized === '/verify' || normalized.startsWith('/verify/')) {
    return 'verify';
  }
  if (normalized === '/portfolio' || normalized.startsWith('/portfolio/')) {
    return 'portfolio';
  }
  return PATH_TO_PAGE[normalized] ?? 'landing';
}

export function getPortfolioUidFromPath(pathname: string, search = ''): string {
  const match = pathname.match(/^\/portfolio\/([^/?#]+)/i);
  if (match?.[1]) {
    try {
      return decodeURIComponent(match[1]).trim();
    } catch {
      return match[1].trim();
    }
  }
  if (search) {
    const q = new URLSearchParams(search).get('u');
    if (q) return q.trim();
  }
  return '';
}

export function getVerifyCodeFromPath(pathname: string, search = ''): string {
  const match = pathname.match(/^\/verify\/([^/?#]+)/i);
  if (match?.[1]) {
    try {
      return decodeURIComponent(match[1]).trim();
    } catch {
      return match[1].trim();
    }
  }
  if (search) {
    const q = new URLSearchParams(search).get('id');
    if (q) return q.trim();
  }
  return '';
}

export function getPathnameForPage(page: AppPage): string {
  return page === 'landing' ? '/' : `/${page}`;
}

export function navigateSpaLink(
  e: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; preventDefault: () => void },
  targetPath: string
): void {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || typeof window === 'undefined') {
    return;
  }
  e.preventDefault();
  if (window.location.pathname !== targetPath) {
    try {
      window.history.pushState(null, '', targetPath);
      window.dispatchEvent(new PopStateEvent('popstate'));
    } catch {
      window.location.assign(targetPath);
      return;
    }
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
