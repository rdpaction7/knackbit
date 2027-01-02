import React, { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, MapPin, ShieldCheck, Sparkles } from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import { useToast } from '@/src/components/ui/Toast';
import { MemberAvatar } from '@/src/components/ui/MemberAvatar';
import { ProfileAnimationOverlay } from '@/src/components/profile/ProfileAnimationOverlay';
import { ProfileAvatarEffect } from '@/src/components/profile/ProfileAvatarEffect';
import { getProfileAnimationDef } from '@/src/lib/profileAnimations';
import { getPortfolioUidFromPath } from '@/src/lib/appRoutes';
import { formatCertificateDate } from '@/src/lib/certificates';
import { getPublicPortfolio } from '@/src/services/growthService';
import type { AppPage } from '@/src/components/layout/TopNav';
import type { PublicPortfolio } from '@/src/types';

interface PortfolioPageProps {
  onNavigate: (page: AppPage) => void;
  onOpenAuth: () => void;
}

export function PortfolioPage({ onNavigate, onOpenAuth }: PortfolioPageProps) {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [targetUid, setTargetUid] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return getPortfolioUidFromPath(window.location.pathname, window.location.search);
  });
  const [portfolio, setPortfolio] = useState<PublicPortfolio | null>(null);
  const [loading, setLoading] = useState(true);
  const [copiedLink, setCopiedLink] = useState(false);
  const [animPlayKey, setAnimPlayKey] = useState(1);
  const [animForce, setAnimForce] = useState(false);

  useEffect(() => {
    const sync = () => {
      setTargetUid(getPortfolioUidFromPath(window.location.pathname, window.location.search));
    };
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  const effectiveUid = targetUid || user?.uid || '';

  useEffect(() => {
    let active = true;
    if (!effectiveUid) {
      setPortfolio(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    getPublicPortfolio(effectiveUid)
      .then((data) => {
        if (active) setPortfolio(data);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [effectiveUid]);

  const openVerify = (code: string) => {
    const path = `/verify/${encodeURIComponent(code)}`;
    try {
      window.history.pushState(null, '', path);
      window.dispatchEvent(new PopStateEvent('popstate'));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      onNavigate('verify');
    }
  };

  const handleCopyShareLink = async () => {
    if (!effectiveUid || typeof window === 'undefined') return;
    const url = `${window.location.origin}/portfolio/${encodeURIComponent(effectiveUid)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      showToast('Portfolio link copied.', 'success');
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      showToast(url, 'info');
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl px-5 py-16 sm:px-8">
        <div className="h-32 animate-pulse rounded-2xl bg-[var(--lg-surface-subtle)]" />
        <div className="mt-8 h-24 animate-pulse border-y border-[var(--lg-border)]" />
      </div>
    );
  }

  if (!effectiveUid) {
    return (
      <div className="mx-auto max-w-xl px-5 py-24 text-center">
        <h1 className="font-serif-display text-4xl font-semibold tracking-tight text-[var(--text-espresso)]">
          Learner portfolio
        </h1>
        <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-[var(--text-umber)]">
          Sign in to publish your own public showcase or open a shared learner link.
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="mt-7 min-h-[44px] rounded-full bg-[var(--lg-cta-bg)] px-7 py-2.5 text-sm font-semibold text-[var(--lg-cta-text)] hover:bg-[var(--lg-cta-hover)]"
        >
          Sign in
        </button>
      </div>
    );
  }

  if (!portfolio || (!portfolio.enabled && user?.uid !== effectiveUid)) {
    return (
      <div className="mx-auto max-w-xl px-5 py-24 text-center">
        <ShieldCheck className="mx-auto h-8 w-8 text-[var(--brand-pine)] opacity-80" />
        <h1 className="mt-4 font-serif-display text-4xl font-semibold tracking-tight text-[var(--text-espresso)]">
          Portfolio is private
        </h1>
        <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-[var(--text-umber)]">
          {user?.uid === effectiveUid
            ? 'Turn on Public Portfolio in your Profile settings to share your skills and verified certificates.'
            : 'This learner has not published a public SkillSwap portfolio yet.'}
        </p>
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          {user?.uid === effectiveUid ? (
            <button
              type="button"
              onClick={() => onNavigate('profile')}
              className="min-h-[42px] rounded-full bg-[var(--lg-cta-bg)] px-6 py-2 text-sm font-semibold text-[var(--lg-cta-text)] hover:bg-[var(--lg-cta-hover)]"
            >
              Open profile settings
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate('courses')}
              className="min-h-[42px] rounded-full border border-[var(--lg-border)] px-6 py-2 text-sm font-medium text-[var(--text-espresso)] hover:bg-[var(--lg-surface-hover)]"
            >
              Browse courses
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-5xl min-w-0 px-5 py-12 pb-28 sm:px-8 sm:py-16">
      {!portfolio.enabled && user?.uid === effectiveUid && (
        <div className="mb-8 border-b border-[var(--lg-info-border)] pb-4 text-sm text-[var(--text-umber)]">
          <strong className="text-[var(--brand-pine)]">Private preview:</strong> Only you can see this page until you enable Public Portfolio in Profile settings.
        </div>
      )}

      {/* Editorial Masthead */}
      <header className="flex flex-col justify-between gap-8 border-b border-[var(--lg-border)] pb-10 sm:flex-row sm:items-end">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <ProfileAvatarEffect
            animationId={portfolio.profileAnimation}
            playKey={animPlayKey}
            size={88}
          >
            <MemberAvatar
              name={portfolio.displayName}
              seed={portfolio.userId}
              src={portfolio.avatarUrl}
              size={88}
              interactive={false}
              className="shrink-0 ring-1 ring-[var(--lg-border)]"
            />
          </ProfileAvatarEffect>
          <div className="min-w-0">
            <p className="text-xs font-medium text-[var(--brand-mint-ink)]">Learner showcase</p>
            <h1
              className="mt-1.5 font-serif-display font-semibold leading-[1.06] tracking-[-0.035em] text-[var(--text-espresso)]"
              style={{ fontSize: 'clamp(2.1rem, 4.5vw, 3.25rem)' }}
            >
              {portfolio.displayName}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-[var(--text-muted)]">
              {portfolio.username && <span>@{portfolio.username}</span>}
              {portfolio.username && portfolio.location && <span aria-hidden="true">·</span>}
              {portfolio.location && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5" />
                  {portfolio.location}
                </span>
              )}
            </div>
            {portfolio.headline && (
              <p className="mt-3 max-w-xl text-base leading-snug text-[var(--text-umber)]">
                {portfolio.headline}
              </p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          {portfolio.profileAnimation && portfolio.profileAnimation !== 'none' && (
            <button
              type="button"
              onClick={() => {
                setAnimForce(true);
                setAnimPlayKey((k) => k + 1);
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--lg-border)] px-4 py-2 text-xs font-medium text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)]"
            >
              <Sparkles className="h-3.5 w-3.5 text-[var(--brand-mint-ink)]" />
              Replay {getProfileAnimationDef(portfolio.profileAnimation).name}
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleCopyShareLink()}
            className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--lg-border)] px-4 py-2 text-xs font-medium text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)]"
          >
            {copiedLink ? <Check className="h-3.5 w-3.5 text-[var(--brand-mint-ink)]" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedLink ? 'Copied' : 'Copy link'}
          </button>
          {user?.uid === effectiveUid && (
            <button
              type="button"
              onClick={() => onNavigate('profile')}
              className="inline-flex min-h-[40px] items-center whitespace-nowrap rounded-full bg-[var(--lg-cta-bg)] px-5 py-2 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)]"
            >
              Edit portfolio
            </button>
          )}
        </div>
      </header>

      {portfolio.profileAnimation && portfolio.profileAnimation !== 'none' && (
        <ProfileAnimationOverlay
          animationId={portfolio.profileAnimation}
          playKey={animPlayKey}
          mode="viewport"
          forcePlay={animForce}
        />
      )}

      {/* Open Hairline 3-Column Metrics Strip (matches WalletRewardsPage) */}
      <section className="grid grid-cols-1 divide-y divide-[var(--lg-border)] border-b border-[var(--lg-border)] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="py-6 sm:pr-8">
          <p className="text-xs text-[var(--text-muted)]">Completed swaps</p>
          <p className="font-mono-tabular mt-2 text-4xl font-semibold tracking-[-0.03em] text-[var(--text-espresso)]">
            {portfolio.swapsCompleted}
          </p>
        </div>
        <div className="py-6 sm:px-8">
          <p className="text-xs text-[var(--text-muted)]">Courses finished</p>
          <p className="font-mono-tabular mt-2 text-4xl font-semibold tracking-[-0.03em] text-[var(--text-espresso)]">
            {portfolio.coursesCompleted}
          </p>
        </div>
        <div className="py-6 sm:pl-8">
          <p className="text-xs text-[var(--text-muted)]">Verified certificates</p>
          <p className="font-mono-tabular mt-2 text-4xl font-semibold tracking-[-0.03em] text-[var(--text-espresso)]">
            {portfolio.certificates.length}
          </p>
        </div>
      </section>

      {/* Open About & Skills */}
      {(portfolio.bio || portfolio.skillsOffered.length > 0 || portfolio.skillsWanted.length > 0) && (
        <section className="grid gap-10 border-b border-[var(--lg-border)] py-10 lg:grid-cols-12">
          {portfolio.bio && (
            <div className="lg:col-span-7">
              <h2 className="font-serif-display text-xl font-semibold text-[var(--text-espresso)]">
                About
              </h2>
              <p className="mt-3 max-w-prose whitespace-pre-line text-[15px] leading-relaxed text-[var(--text-umber)]">
                {portfolio.bio}
              </p>
            </div>
          )}

          {(portfolio.skillsOffered.length > 0 || portfolio.skillsWanted.length > 0) && (
            <div className={`space-y-6 ${portfolio.bio ? 'lg:col-span-5' : 'lg:col-span-12'}`}>
              {portfolio.skillsOffered.length > 0 && (
                <div>
                  <h3 className="text-xs font-medium text-[var(--text-muted)]">Skills offered</h3>
                  <p className="mt-2 text-sm leading-relaxed text-[var(--text-espresso)]">
                    {portfolio.skillsOffered.join(' · ')}
                  </p>
                </div>
              )}
              {portfolio.skillsWanted.length > 0 && (
                <div>
                  <h3 className="text-xs font-medium text-[var(--text-muted)]">Learning next</h3>
                  <p className="mt-2 text-sm leading-relaxed text-[var(--text-umber)]">
                    {portfolio.skillsWanted.join(' · ')}
                  </p>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Hairline-Divided Verified Certificates (matches ProfilePage) */}
      <section className="pt-10">
        <div className="flex items-baseline justify-between gap-3 pb-4">
          <h2 className="font-serif-display text-2xl font-semibold text-[var(--text-espresso)]">
            Verified certificates
          </h2>
          <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
            {portfolio.certificates.length} issued
          </span>
        </div>

        {portfolio.certificates.length === 0 ? (
          <p className="py-6 text-sm text-[var(--text-muted)]">No certificates added yet.</p>
        ) : (
          <div className="divide-y divide-[var(--lg-border)] border-t border-[var(--lg-border)]">
            {portfolio.certificates.map((cert) => (
              <div
                key={cert.certificateCode}
                className="flex flex-col justify-between gap-4 py-6 sm:flex-row sm:items-center"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 text-xs text-[var(--text-muted)]">
                    <span className="font-medium text-[var(--brand-mint-ink)]">
                      {cert.courseCategory || 'Course certificate'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Verified</span>
                  </div>
                  <h3 className="mt-1 font-serif-display text-xl font-semibold tracking-tight text-[var(--text-espresso)]">
                    {cert.courseTitle}
                  </h3>
                  <p className="font-mono-tabular mt-1 text-xs text-[var(--text-muted)]">
                    {formatCertificateDate(cert.completionDate)} · {cert.creatorName} · {cert.certificateCode}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => openVerify(cert.certificateCode)}
                  className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--lg-border)] px-4 py-1.5 text-xs font-medium text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)]"
                >
                  Verify credential
                  <ExternalLink className="h-3.5 w-3.5 text-[var(--brand-pine)]" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
