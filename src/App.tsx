/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { AnimatePresence, motion } from 'motion/react';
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
import { Footer } from '@/src/components/layout/Footer';
import { LiquidGlassSvgFilters } from '@/src/components/ui/LiquidGlassPrimitives';
import { LandingPage } from '@/src/pages/LandingPage';
import {
  adminSubscribePendingCourseChanges,
  adminSubscribePendingCourses,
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

const AuthModal = lazy(() => import('@/src/pages/AuthModal').then((m) => ({ default: m.AuthModal })));
const NativeGoogleAuthBridge = lazy(() =>
  import('@/src/pages/NativeGoogleAuthBridge').then((m) => ({ default: m.NativeGoogleAuthBridge }))
);
const DisplaySettingsModal = lazy(() =>
  import('@/src/components/ui/DisplaySettingsPanel').then((m) => ({ default: m.DisplaySettingsModal }))
);
const DiscoverPage = lazy(() =>
  import('@/src/pages/DiscoverPage').then((m) => ({ default: m.DiscoverPage }))
);
const CoursesPage = lazy(() =>
  import('@/src/pages/CoursesPage').then((m) => ({ default: m.CoursesPage }))
);
const SwapsPage = lazy(() => import('@/src/pages/SwapsPage').then((m) => ({ default: m.SwapsPage })));
const MessagesPage = lazy(() =>
  import('@/src/pages/MessagesPage').then((m) => ({ default: m.MessagesPage }))
);
const WalletRewardsPage = lazy(() =>
  import('@/src/pages/WalletRewardsPage').then((m) => ({ default: m.WalletRewardsPage }))
);
const ProfilePage = lazy(() =>
  import('@/src/pages/ProfilePage').then((m) => ({ default: m.ProfilePage }))
);
const CourseApprovalsPage = lazy(() =>
  import('@/src/pages/CourseApprovalsPage').then((m) => ({ default: m.CourseApprovalsPage }))
);
const AdminConsolePage = lazy(() =>
  import('@/src/pages/AdminConsolePage').then((m) => ({ default: m.AdminConsolePage }))
);
const LegalPage = lazy(() =>
  import('@/src/pages/LegalPage').then((m) => ({ default: m.LegalPage }))
);
const CertificateVerifyPage = lazy(() =>
  import('@/src/pages/CertificateVerifyPage').then((m) => ({ default: m.CertificateVerifyPage }))
);

function PageFallback() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-16 text-center text-sm text-[#5E5044]">
      Loading KnackBit view...
    </div>
  );
}

// Replace these 4 placeholders with your test/school credentials in code (optionally add your Render server URL if main site is on Vercel):
export const SKILLSWAP_CONFIG_PLACEHOLDERS = {
  githubPatToken: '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',
  githubUsername: 'rdpaction7',
  firebaseToken: 'AIzaSyCsh0Osh5rP_Pf65LjxD8Upg2oimc3edD4',
  githubRepoId: 'Skillswpa',
  renderServerUrl: '',
  renderUploaderUrl: 'https://zmoon-bot.onrender.com',
} as const;

registerSkillSwapConfig(SKILLSWAP_CONFIG_PLACEHOLDERS);

// Replace these placeholders in App.tsx for KnackBit's Private Course Files & Public Thumbnails setup:
// - Keep SKILLSWAP_CONFIG_PLACEHOLDERS above untouched
// - Public course thumbnails & names go into `thumbnailsRepo` ('Skillswpa')
// - Private course ZIPs, PDFs & videos go into `privateCourseRepo` using GitHub Releases (`course-<id>`)
// - Configure the actual GitHub PAT secret as `GITHUB_TOKEN` in Vercel Environment Variables (never expose a live PAT in frontend JS)
export const KNACKBIT_PRIVATE_COURSE_PLACEHOLDERS = {
  githubOwner: 'rdpaction7',
  thumbnailsRepo: 'Skillswpa',
  thumbnailsBranch: 'main',
  thumbnailsFolder: 'thumbnails',
  privateCourseRepo: 'course',
  releaseTagPrefix: 'course-',
  vercelApiBaseUrl: '',
  vercelTokenEnvName: 'GITHUB_TOKEN',
  githubPatPlaceholder: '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',
  firebaseProjectId: 'skillswap-80174',
  firestoreDatabaseId: 'ai-studio-remixuntitled-0d0760a3-b643-46f1-8338-81d53b6611b0',
} as const;

registerPrivateCourseConfig(KNACKBIT_PRIVATE_COURSE_PLACEHOLDERS);

// Replace these placeholders in App.tsx for KnackBit Certificate GitHub Release persistence:
// - Saves PII-free verified certificate JSON files as GitHub Release assets under `releaseTag`
// - Uses `GITHUB_TOKEN` (or `GITHUB_PAT_TOKEN`) in Vercel/Express server runtime (fallback to configured SkillSwap PAT on static hosting)
export const KNACKBIT_CERTIFICATE_PLACEHOLDERS = {
  githubOwner: 'rdpaction7',
  certificateRepo: 'Skillswpa',
  releaseTag: 'knackbit-certificates',
  releaseName: 'KnackBit Verified Certificates',
  vercelApiBaseUrl: '',
  vercelTokenEnvName: 'GITHUB_TOKEN',
  githubPatPlaceholder: 'YOUR_GITHUB_TOKEN',
} as const;

registerCertificateStorageConfig(KNACKBIT_CERTIFICATE_PLACEHOLDERS);

function SkillSwapShell() {
  const {
    user,
    checkingSuspension,
    isSuspended,
    account,
    profile,
    wallet,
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

  const initialPage = useMemo(
    () => (typeof window !== 'undefined' ? getPageFromPathname(window.location.pathname) : 'landing'),
    []
  );
  const isDirectLegalRoute = initialPage === 'privacy' || initialPage === 'terms';

  const [activePage, setActivePage] = useState<AppPage>(initialPage);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [creditOpen, setCreditOpen] = useState(!isDirectLegalRoute);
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
  const [displaySettingsOpen, setDisplaySettingsOpen] = useState(false);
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

  const navigateTo = useCallback((page: AppPage) => {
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
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  useEffect(() => {
    const handlePopState = () => {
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
      return;
    }
    const unsubCourses = adminSubscribePendingCourses((list) => setPendingNewCoursesCount(list.length));
    const unsubChanges = adminSubscribePendingCourseChanges((list) => setPendingChangesCount(list.length));
    return () => {
      unsubCourses();
      unsubChanges();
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

  return (
    <div className="flex min-h-screen w-full max-w-full flex-col overflow-x-hidden bg-[#FAF7F2] text-[#231B15]">
      <LiquidGlassSvgFilters />
      <TopNav
        activePage={activePage}
        onNavigate={navigateTo}
        onOpenAuth={() => setAuthModalOpen(true)}
        isSignedIn={Boolean(user)}
        isDemo={isDemo}
        isAdmin={isAdmin}
        isOwner={isOwner}
        pendingAdminCount={pendingNewCoursesCount + pendingChangesCount}
        balance={wallet?.balance ?? 0}
        displayName={profile?.displayName || user?.displayName || 'Member'}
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
        <div className="mx-auto mt-3 w-[calc(100%-1.5rem)] max-w-7xl rounded-2xl border border-[#8C6239]/25 bg-[#F3EDE2] px-4 py-2 text-center text-xs text-[#5E5044]">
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
        <div className="mx-auto mt-3 w-[calc(100%-1.5rem)] max-w-7xl break-words rounded-2xl border border-[#C86D51]/30 bg-[#FDF3EF] px-4 py-2.5 text-center text-xs text-[#7B321C]">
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

      <main className="flex-1 w-full max-w-full min-w-0">
        <AnimatePresence mode="wait">
          <motion.div
            key={activePage}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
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

                {activePage === 'swaps' && (
                  <SwapsPage
                    onOpenAuth={() => setAuthModalOpen(true)}
                    onOpenConversation={handleOpenConversation}
                  />
                )}

                {activePage === 'messages' && (
                  <MessagesPage
                    initialConversationId={initialConversationId}
                    onOpenAuth={() => setAuthModalOpen(true)}
                  />
                )}

                {activePage === 'wallet' && (
                  <WalletRewardsPage onOpenAuth={() => setAuthModalOpen(true)} />
                )}

                {activePage === 'profile' && (
                  <ProfilePage
                    onNavigate={navigateTo}
                    onOpenAuth={() => setAuthModalOpen(true)}
                  />
                )}

                {activePage === 'approvals' && <CourseApprovalsPage />}
                {activePage === 'admin' && <AdminConsolePage />}
                {activePage === 'verify' && <CertificateVerifyPage onNavigate={navigateTo} />}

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
          </motion.div>
        </AnimatePresence>
      </main>

      <Footer
        onNavigate={navigateTo}
        onOpenDisplaySettings={() => setDisplaySettingsOpen(true)}
        onOpenApkPopup={() => setManualApkPopupOpen(true)}
        isAdmin={isAdmin}
      />
      <MobileNav
        activePage={activePage}
        onNavigate={navigateTo}
        isAdmin={isAdmin}
        pendingCount={pendingNewCoursesCount + pendingChangesCount}
      />
      {authModalOpen && (
        <Suspense fallback={null}>
          <AuthModal open={authModalOpen} onClose={() => setAuthModalOpen(false)} />
        </Suspense>
      )}
      <EmailVerificationModal />
      {displaySettingsOpen && (
        <Suspense fallback={null}>
          <DisplaySettingsModal
            open={displaySettingsOpen}
            onClose={() => setDisplaySettingsOpen(false)}
            onNavigate={navigateTo}
          />
        </Suspense>
      )}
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
