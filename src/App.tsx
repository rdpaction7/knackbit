/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { AuthProvider, useAuth } from '@/src/contexts/AuthContext';
import { UiSettingsProvider } from '@/src/contexts/UiSettingsContext';
import { ToastProvider } from '@/src/components/ui/Toast';
import { ErrorBoundary } from '@/src/components/ui/ErrorBoundary';
import { CreditPopup } from '@/src/components/ui/CreditPopup';
import { ApkDownloadPopup } from '@/src/components/ui/ApkDownloadPopup';
import { PrivacyTermsNotice } from '@/src/components/ui/PrivacyTermsNotice';
import { BroadcastHeaderBox, BroadcastPopupModal } from '@/src/components/ui/BroadcastOverlays';
import { EmailVerificationModal } from '@/src/components/ui/EmailVerificationModal';
import { SuspendedAccountScreen } from '@/src/components/ui/SuspendedAccountScreen';
import { isInsideAndroidAppWrapper } from '@/src/lib/apkDownload';
import {
  LEGAL_NOTICE_STORAGE_KEY,
  getPageFromPathname,
  getPathnameForPage,
} from '@/src/lib/appRoutes';
import { applyPageSeo } from '@/src/lib/seo';
import { TopNav, type AppPage } from '@/src/components/layout/TopNav';
import { MobileNav } from '@/src/components/layout/MobileNav';
import { LandingPage } from '@/src/pages/LandingPage';
import {
  adminSubscribePendingCourseChanges,
  adminSubscribePendingCourses,
  adminSubscribePendingSkillVerifications,
  isBroadcastVisibleToViewer,
  listApprovedCourses,
  subscribeToBroadcasts,
} from '@/src/services/firestoreService';
import {
  registerCertificateStorageConfig,
  registerPrivateCourseConfig,
  registerSkillSwapConfig,
} from '@/src/lib/appConfig';
import type { Course, PlatformBroadcast } from '@/src/types';

const loadDiscoverPage = () => import('@/src/pages/DiscoverPage');
const loadCoursesPage = () => import('@/src/pages/CoursesPage');
const loadCommunityPage = () => import('@/src/pages/CommunityPage');
const loadMessagesPage = () => import('@/src/pages/MessagesPage');
const loadWalletRewardsPage = () => import('@/src/pages/WalletRewardsPage');
const loadCertificatesPage = () => import('@/src/pages/CertificatesPage');
const loadNotificationsPage = () => import('@/src/pages/NotificationsPage');
const loadProfilePage = () => import('@/src/pages/ProfilePage');
const loadCourseApprovalsPage = () => import('@/src/pages/CourseApprovalsPage');
const loadAdminConsolePage = () => import('@/src/pages/AdminConsolePage');
const loadLegalPage = () => import('@/src/pages/LegalPage');
const loadCertificateVerifyPage = () => import('@/src/pages/CertificateVerifyPage');
const loadPortfolioPage = () => import('@/src/pages/PortfolioPage');

const routeLoaders: Partial<Record<AppPage, () => Promise<unknown>>> = {
  discover: loadDiscoverPage,
  courses: loadCoursesPage,
  community: loadCommunityPage,
  messages: loadMessagesPage,
  wallet: loadWalletRewardsPage,
  certificates: loadCertificatesPage,
  notifications: loadNotificationsPage,
  profile: loadProfilePage,
  approvals: loadCourseApprovalsPage,
  admin: loadAdminConsolePage,
  verify: loadCertificateVerifyPage,
  portfolio: loadPortfolioPage,
  privacy: loadLegalPage,
  terms: loadLegalPage,
};

const prefetchedPages = new Set<AppPage>();

export function prefetchPage(page: AppPage): void {
  if (prefetchedPages.has(page)) return;
  const loader = routeLoaders[page];
  if (!loader) return;
  prefetchedPages.add(page);
  void loader().catch(() => {
    prefetchedPages.delete(page);
  });
}

const AuthModal = lazy(() => import('@/src/pages/AuthModal').then((m) => ({ default: m.AuthModal })));
const NativeGoogleAuthBridge = lazy(() =>
  import('@/src/pages/NativeGoogleAuthBridge').then((m) => ({ default: m.NativeGoogleAuthBridge }))
);
const DiscoverPage = lazy(() => loadDiscoverPage().then((m) => ({ default: m.DiscoverPage })));
const CoursesPage = lazy(() => loadCoursesPage().then((m) => ({ default: m.CoursesPage })));
const CommunityPage = lazy(() => loadCommunityPage().then((m) => ({ default: m.CommunityPage })));
const MessagesPage = lazy(() => loadMessagesPage().then((m) => ({ default: m.MessagesPage })));
const WalletRewardsPage = lazy(() =>
  loadWalletRewardsPage().then((m) => ({ default: m.WalletRewardsPage }))
);
const CertificatesPage = lazy(() =>
  loadCertificatesPage().then((m) => ({ default: m.CertificatesPage }))
);
const NotificationsPage = lazy(() =>
  loadNotificationsPage().then((m) => ({ default: m.NotificationsPage }))
);
const ProfilePage = lazy(() => loadProfilePage().then((m) => ({ default: m.ProfilePage })));
const CourseApprovalsPage = lazy(() =>
  loadCourseApprovalsPage().then((m) => ({ default: m.CourseApprovalsPage }))
);
const AdminConsolePage = lazy(() =>
  loadAdminConsolePage().then((m) => ({ default: m.AdminConsolePage }))
);
const LegalPage = lazy(() => loadLegalPage().then((m) => ({ default: m.LegalPage })));
const CertificateVerifyPage = lazy(() =>
  loadCertificateVerifyPage().then((m) => ({ default: m.CertificateVerifyPage }))
);
const PortfolioPage = lazy(() =>
  loadPortfolioPage().then((m) => ({ default: m.PortfolioPage }))
);

function PageFallback() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-16 text-center text-sm text-[#5E5044]">
      Loading SkillSwap view...
    </div>
  );
}

// Non-secret runtime routing metadata (secrets live strictly in server environment variables)
export const SKILLSWAP_CONFIG_PLACEHOLDERS = {
  firebaseToken: 'YOUR_FIREBASE_TOKEN',
  renderServerUrl: (import.meta.env.VITE_RENDER_SERVER_URL as string | undefined) || '',
  renderUploaderUrl: '',
} as const;

registerSkillSwapConfig(SKILLSWAP_CONFIG_PLACEHOLDERS);

// Course storage uses Backblaze B2 (videos) and Internet Archive via Cloudflare Worker proxy (all files & images).
export const SKILLSWAP_PRIVATE_COURSE_PLACEHOLDERS = {
  releaseTagPrefix: 'course-',
  vercelApiBaseUrl: '',
  firebaseProjectId: 'skillswap-80174',
  firestoreDatabaseId: 'ai-studio-remixuntitled-0d0760a3-b643-46f1-8338-81d53b6611b0',
} as const;

registerPrivateCourseConfig(SKILLSWAP_PRIVATE_COURSE_PLACEHOLDERS);

// Certificate metadata & suspended users sync run via Supabase RPC (reads) + Edge Function (writes).
export const SKILLSWAP_CERTIFICATE_PLACEHOLDERS = {
  releaseTag: 'skillswap-certificates',
  releaseName: 'SkillSwap Verified Certificates',
  vercelApiBaseUrl: '',
} as const;

registerCertificateStorageConfig(SKILLSWAP_CERTIFICATE_PLACEHOLDERS);

function SkillSwapShell() {
  const {
    user,
    checkingSuspension,
    isSuspended,
    account,
    profile,
    wallet,
    notifications,
    isDemo,
    isAdmin,
    isOwner,
    firestoreError,
    clearFirestoreError,
    enterDemoMode,
    exitDemoMode,
    refreshUserData,
    logout,
  } = useAuth();

  const initialInviteFromUrl = useMemo(() => {
    if (typeof window === 'undefined') return null;
    const raw = new URLSearchParams(window.location.search).get('invite')?.trim() || '';
    return /^[a-zA-Z0-9_\-]{12,64}$/.test(raw) ? raw : null;
  }, []);

  const initialPage = useMemo(() => {
    if (initialInviteFromUrl) return 'messages' as AppPage;
    return typeof window !== 'undefined' ? getPageFromPathname(window.location.pathname) : 'landing';
  }, [initialInviteFromUrl]);
  const isDirectLegalRoute = initialPage === 'privacy' || initialPage === 'terms';

  const [activePage, setActivePage] = useState<AppPage>(initialPage);
  const [initialInviteCode, setInitialInviteCode] = useState<string | null>(initialInviteFromUrl);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [creditOpen, setCreditOpen] = useState(false);
  const insideAndroidApp = useMemo(() => isInsideAndroidAppWrapper(), []);
  const [apkPopupDismissed, setApkPopupDismissed] = useState<boolean>(
    insideAndroidApp || isDirectLegalRoute
  );
  const [manualApkPopupOpen, setManualApkPopupOpen] = useState(false);
  const [legalAccepted, setLegalAccepted] = useState<boolean>(() => {
    try {
      return localStorage.getItem(LEGAL_NOTICE_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [featuredCourses, setFeaturedCourses] = useState<Course[]>([]);
  const [initialCourse, setInitialCourse] = useState<Course | null>(null);
  const [initialConversationId, setInitialConversationId] = useState<string | null>(null);
  const [broadcasts, setBroadcasts] = useState<{
    header: PlatformBroadcast | null;
    popup: PlatformBroadcast | null;
  }>({ header: null, popup: null });
  const [dismissedHeaderRev, setDismissedHeaderRev] = useState<number | null>(() => {
    try {
      const raw = sessionStorage.getItem('ss_dismissed_header_broadcast_rev');
      return raw ? Number(raw) : null;
    } catch {
      return null;
    }
  });
  const [dismissedPopupRev, setDismissedPopupRev] = useState<number | null>(() => {
    try {
      const raw = sessionStorage.getItem('ss_dismissed_popup_broadcast_rev');
      return raw ? Number(raw) : null;
    } catch {
      return null;
    }
  });

  const [pendingNewCoursesCount, setPendingNewCoursesCount] = useState(0);
  const [pendingChangesCount, setPendingChangesCount] = useState(0);
  const [pendingSkillDemosCount, setPendingSkillDemosCount] = useState(0);

  const navigateTo = useCallback((page: AppPage) => {
    prefetchPage(page);
    setActivePage(page);
    if (typeof window !== 'undefined') {
      const targetPath = getPathnameForPage(page);
      if (window.location.pathname !== targetPath) {
        try {
          window.history.pushState(null, '', targetPath);
        } catch {
          // ignore restricted history API environments
        }
      }
      window.scrollTo(0, 0);
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const warmCorePages = () => {
      prefetchPage('courses');
      prefetchPage('community');
      prefetchPage('discover');
      prefetchPage('messages');
      prefetchPage('certificates');
      prefetchPage('notifications');
      prefetchPage('profile');
      prefetchPage('wallet');
    };
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(warmCorePages, { timeout: 2200 });
      return () => w.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(warmCorePages, 1200);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      const invite = new URLSearchParams(window.location.search).get('invite')?.trim() || '';
      if (/^[a-zA-Z0-9_\-]{12,64}$/.test(invite)) {
        setInitialInviteCode(invite);
        setActivePage('messages');
        return;
      }
      setActivePage(getPageFromPathname(window.location.pathname));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    applyPageSeo(activePage);
  }, [activePage]);

  useEffect(() => {
    if (user && (checkingSuspension || isSuspended)) {
      setFeaturedCourses([]);
      return;
    }
    listApprovedCourses(user?.uid)
      .then((list) => setFeaturedCourses(list.filter((c) => c.status === 'approved')))
      .catch(() => setFeaturedCourses([]));
  }, [user, user?.uid, checkingSuspension, isSuspended]);

  useEffect(() => {
    if (!isAdmin || isSuspended || checkingSuspension) {
      setPendingNewCoursesCount(0);
      setPendingChangesCount(0);
      setPendingSkillDemosCount(0);
      return;
    }
    const unsubCourses = adminSubscribePendingCourses((list) => setPendingNewCoursesCount(list.length));
    const unsubChanges = adminSubscribePendingCourseChanges((list) => setPendingChangesCount(list.length));
    const unsubDemos = adminSubscribePendingSkillVerifications((list) => setPendingSkillDemosCount(list.length));
    return () => {
      unsubCourses();
      unsubChanges();
      unsubDemos();
    };
  }, [isAdmin, isSuspended, checkingSuspension]);

  useEffect(() => {
    if (user && (checkingSuspension || isSuspended)) {
      setBroadcasts({ header: null, popup: null });
      return;
    }
    const unsub = subscribeToBroadcasts((slots) => {
      setBroadcasts(slots);
    });
    return () => unsub();
  }, [user, checkingSuspension, isSuspended]);

  const showApkPopup =
    manualApkPopupOpen || (!creditOpen && !apkPopupDismissed && !insideAndroidApp);

  const handleDismissApkPopup = () => {
    setApkPopupDismissed(true);
    setManualApkPopupOpen(false);
  };

  const handleAcceptLegal = useCallback(() => {
    setLegalAccepted(true);
    try {
      localStorage.setItem(LEGAL_NOTICE_STORAGE_KEY, '1');
    } catch {
      // ignore storage restriction
    }
  }, []);

  const viewerBroadcastCtx = { isSignedIn: Boolean(user), isAdmin };

  const showHeaderBroadcast =
    isBroadcastVisibleToViewer(broadcasts.header, viewerBroadcastCtx) &&
    dismissedHeaderRev !== (broadcasts.header?.revision ?? null);

  const showPopupBroadcast =
    !creditOpen &&
    !showApkPopup &&
    isBroadcastVisibleToViewer(broadcasts.popup, viewerBroadcastCtx) &&
    dismissedPopupRev !== (broadcasts.popup?.revision ?? null);

  const showFirstVisitLegalNotice =
    !legalAccepted &&
    !creditOpen &&
    !showApkPopup &&
    !showPopupBroadcast &&
    activePage !== 'privacy' &&
    activePage !== 'terms';

  const handleDismissHeaderBroadcast = (rev: number) => {
    setDismissedHeaderRev(rev);
    try {
      sessionStorage.setItem('ss_dismissed_header_broadcast_rev', String(rev));
    } catch {
      // ignore sessionStorage restriction
    }
  };

  const handleDismissPopupBroadcast = () => {
    const rev = broadcasts.popup?.revision;
    if (typeof rev === 'number') {
      setDismissedPopupRev(rev);
      try {
        sessionStorage.setItem('ss_dismissed_popup_broadcast_rev', String(rev));
      } catch {
        // ignore sessionStorage restriction
      }
    }
  };

  const handleOpenCourseFromLanding = (course: Course) => {
    setInitialCourse(course);
    navigateTo('courses');
  };

  const handleOpenConversation = (convId: string) => {
    setInitialConversationId(convId);
    navigateTo('messages');
  };

  if (user && checkingSuspension) {
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-[#FAF7F2] px-4 text-sm text-[#5E5044]">
        Verifying account status...
      </div>
    );
  }

  if (user && isSuspended) {
    return (
      <SuspendedAccountScreen
        account={account}
        email={user.email}
        onRefresh={refreshUserData}
        onLogout={logout}
      />
    );
  }

  const lockViewport = activePage === 'messages' && Boolean(user) && !isDemo;

  return (
    <div
      className={`flex w-full max-w-full flex-col overflow-x-clip bg-[#FAF7F2] text-[#231B15] ${
        lockViewport ? 'h-[100dvh] overflow-hidden' : 'min-h-screen'
      }`}
    >
      <TopNav
        activePage={activePage}
        onNavigate={navigateTo}
        onPrefetch={prefetchPage}
        onOpenAuth={() => setAuthModalOpen(true)}
        isSignedIn={Boolean(user)}
        isDemo={isDemo}
        isAdmin={isAdmin}
        isOwner={isOwner}
        pendingAdminCount={pendingNewCoursesCount + pendingChangesCount + pendingSkillDemosCount}
        unreadNotificationsCount={notifications.filter((n) => !n.read).length}
        balance={wallet?.balance ?? 0}
        displayName={profile?.displayName || user?.displayName || 'Member'}
        avatarUrl={profile?.avatarUrl || ''}
        userUid={user?.uid || ''}
      />

      {/* Admin Broadcast Setting 1: Top Header Box */}
      {showHeaderBroadcast && (
        <BroadcastHeaderBox
          broadcast={broadcasts.header}
          onDismiss={handleDismissHeaderBroadcast}
          onNavigate={navigateTo}
          isSignedIn={Boolean(user)}
          isAdmin={isAdmin}
        />
      )}

      {/* Demo Mode Indicator */}
      {isDemo && !user && (
        <div className="mx-auto mt-3 w-[calc(100%-1.5rem)] max-w-7xl shrink-0 rounded-2xl border border-[#8C6239]/25 bg-[#F3EDE2] px-4 py-2 text-center text-xs text-[#5E5044]">
          <span className="font-semibold text-[#231B15]">Demo Explorer Mode:</span> Read-only browsing of free courses and public skills. Purchases, uploads, and messaging require signing in.
          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className="ml-3 font-medium text-[#8C6239] underline hover:text-[#231B15]"
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={exitDemoMode}
            className="ml-3 text-[#847566] hover:text-[#231B15]"
          >
            Exit Demo
          </button>
        </div>
      )}

      {/* Recoverable Firestore Warning (Never blocks Auth) */}
      {firestoreError && (
        <div className="mx-auto mt-3 w-[calc(100%-1.5rem)] max-w-7xl shrink-0 break-words rounded-2xl border border-[#C86D51]/30 bg-[#FDF3EF] px-4 py-2.5 text-center text-xs text-[#7B321C]">
          <span>Data sync warning: {firestoreError}</span>
          <button
            type="button"
            onClick={() => {
              clearFirestoreError();
              void refreshUserData();
            }}
            className="ml-3 font-semibold underline"
          >
            Retry Sync
          </button>
        </div>
      )}

      <main
        className={`w-full max-w-full min-w-0 flex-1 ${
          lockViewport ? 'flex min-h-0 flex-col overflow-hidden' : ''
        }`}
      >
        <div
          key={activePage}
          className={`ss-page-enter ${
            lockViewport ? 'flex min-h-0 flex-1 flex-col overflow-hidden' : ''
          }`}
        >
            {activePage === 'landing' && (
              <LandingPage
                courses={featuredCourses}
                onNavigate={navigateTo}
                onSelectCourse={handleOpenCourseFromLanding}
                onOpenAuth={() => setAuthModalOpen(true)}
                onEnterDemo={() => {
                  enterDemoMode();
                  navigateTo('courses');
                }}
                onOpenApkPopup={() => setManualApkPopupOpen(true)}
                isSignedIn={Boolean(user)}
              />
            )}

            {activePage !== 'landing' && (
              <Suspense fallback={<PageFallback />}>
                {activePage === 'discover' && (
                  <DiscoverPage
                    onOpenAuth={() => setAuthModalOpen(true)}
                    onOpenConversation={handleOpenConversation}
                  />
                )}

                {activePage === 'courses' && (
                  <CoursesPage
                    initialSelectedCourse={initialCourse}
                    onClearInitialCourse={() => setInitialCourse(null)}
                    onOpenAuth={() => setAuthModalOpen(true)}
                  />
                )}

                {activePage === 'community' && (
                  <CommunityPage
                    onOpenAuth={() => setAuthModalOpen(true)}
                    onOpenConversation={handleOpenConversation}
                  />
                )}

                {activePage === 'messages' && (
                  <MessagesPage
                    initialConversationId={initialConversationId}
                    initialInviteCode={initialInviteCode}
                    onClearInviteCode={() => setInitialInviteCode(null)}
                    onOpenAuth={() => setAuthModalOpen(true)}
                  />
                )}

                {activePage === 'wallet' && (
                  <WalletRewardsPage onOpenAuth={() => setAuthModalOpen(true)} />
                )}

                {activePage === 'certificates' && (
                  <CertificatesPage
                    onNavigate={navigateTo}
                    onOpenAuth={() => setAuthModalOpen(true)}
                  />
                )}

                {activePage === 'notifications' && (
                  <NotificationsPage
                    onNavigate={navigateTo}
                    onOpenAuth={() => setAuthModalOpen(true)}
                  />
                )}

                {activePage === 'profile' && (
                  <ProfilePage
                    onNavigate={navigateTo}
                    onOpenAuth={() => setAuthModalOpen(true)}
                    onOpenCredits={() => setCreditOpen(true)}
                  />
                )}

                {activePage === 'approvals' && <CourseApprovalsPage />}
                {activePage === 'admin' && <AdminConsolePage />}
                {activePage === 'verify' && <CertificateVerifyPage onNavigate={navigateTo} />}
                {activePage === 'portfolio' && (
                  <PortfolioPage
                    onNavigate={navigateTo}
                    onOpenAuth={() => setAuthModalOpen(true)}
                  />
                )}

                {(activePage === 'privacy' || activePage === 'terms') && (
                  <LegalPage
                    section={activePage}
                    onNavigate={navigateTo}
                    legalAccepted={legalAccepted}
                    onAcceptLegal={handleAcceptLegal}
                  />
                )}
              </Suspense>
            )}
        </div>
      </main>

      <MobileNav
        activePage={activePage}
        onNavigate={navigateTo}
        onPrefetch={prefetchPage}
        isAdmin={isAdmin}
        pendingCount={pendingNewCoursesCount + pendingChangesCount + pendingSkillDemosCount}
      />
      {authModalOpen && (
        <Suspense fallback={null}>
          <AuthModal open={authModalOpen} onClose={() => setAuthModalOpen(false)} />
        </Suspense>
      )}
      <EmailVerificationModal />
      <CreditPopup open={creditOpen} onClose={() => setCreditOpen(false)} />
      {/* Browser-only APK prompt: strictly after Credits modal closes and before Announcement popup */}
      <ApkDownloadPopup open={showApkPopup} onClose={handleDismissApkPopup} />
      {/* Admin Broadcast Setting 2: Popup strictly after Credits and APK prompt close */}
      <BroadcastPopupModal
        open={showPopupBroadcast}
        broadcast={broadcasts.popup}
        onClose={handleDismissPopupBroadcast}
        onNavigate={navigateTo}
        isSignedIn={Boolean(user)}
        isAdmin={isAdmin}
      />
      {/* First-visit Privacy & Terms notice with Read Privacy & Terms button */}
      <PrivacyTermsNotice
        open={showFirstVisitLegalNotice}
        onReadPrivacyTerms={navigateTo}
        onAccept={handleAcceptLegal}
      />
    </div>
  );
}

export default function App() {
  const isNativeGoogleBridge =
    !Capacitor.isNativePlatform() &&
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('nativeGoogleAuth') === '1';

  useEffect(() => {
    if (isNativeGoogleBridge) {
      applyPageSeo('landing', { forceNoIndex: true });
    }
  }, [isNativeGoogleBridge]);

  if (isNativeGoogleBridge) {
    return (
      <ErrorBoundary>
        <Suspense fallback={<PageFallback />}>
          <NativeGoogleAuthBridge />
        </Suspense>
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <UiSettingsProvider>
        <ToastProvider>
          <AuthProvider>
            <SkillSwapShell />
          </AuthProvider>
        </ToastProvider>
      </UiSettingsProvider>
    </ErrorBoundary>
  );
}
