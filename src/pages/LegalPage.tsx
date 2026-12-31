import React from 'react';
import { ArrowLeft, Check } from 'lucide-react';
import type { AppPage } from '@/src/components/layout/TopNav';

interface LegalPageProps {
  section: 'privacy' | 'terms';
  onNavigate: (page: AppPage) => void;
  legalAccepted: boolean;
  onAcceptLegal: () => void;
}

export function LegalPage({
  section,
  onNavigate,
  legalAccepted,
  onAcceptLegal,
}: LegalPageProps) {
  const isPrivacy = section === 'privacy';

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10 pb-24 sm:px-6 sm:py-14 sm:pb-16">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <a
          href="/"
          onClick={(e) => {
            if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
              e.preventDefault();
              onNavigate('landing');
            }
          }}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#5E5044] transition-colors hover:text-[#231B15]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to SkillSwap
        </a>

        <div
          role="tablist"
          aria-label="Legal documents"
          className="flex items-center gap-1 rounded-lg bg-[#F3EDE2] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={isPrivacy}
            onClick={() => onNavigate('privacy')}
            className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              isPrivacy
                ? 'bg-[#FFFDF9] text-[#231B15] shadow-xs'
                : 'text-[#5E5044] hover:text-[#231B15]'
            }`}
          >
            Privacy Policy
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={!isPrivacy}
            onClick={() => onNavigate('terms')}
            className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              !isPrivacy
                ? 'bg-[#FFFDF9] text-[#231B15] shadow-xs'
                : 'text-[#5E5044] hover:text-[#231B15]'
            }`}
          >
            Terms of Service
          </button>
        </div>
      </div>

      <header className="mt-8 border-b border-[#E2D8C8] pb-6">
        <p className="text-xs text-[#847566]">
          <span>skillswap.is-a.dev</span>
          <span aria-hidden="true"> · </span>
          <span>Updated November 2026</span>
        </p>
        <h1 className="font-serif-display mt-2 text-3xl font-semibold tracking-tight text-[#231B15] sm:text-4xl">
          {isPrivacy ? 'Privacy Policy' : 'Terms of Service'}
        </h1>
        <p className="mt-2.5 text-sm leading-relaxed text-[#5E5044]">
          {isPrivacy
            ? 'How SkillSwap collects, uses, and protects your information on skillswap.is-a.dev and the Android app.'
            : 'Simple rules for learning, swapping skills, publishing courses, and using SkillCoins on skillswap.is-a.dev.'}
        </p>
      </header>

      {isPrivacy ? (
        <article className="mt-8 space-y-8 text-sm leading-relaxed text-[#5E5044]">
          <section>
            <h2 className="font-serif-display text-xl font-semibold text-[#231B15]">
              1. Information We Collect
            </h2>
            <p className="mt-2">
              When you sign in or create an account on <span className="font-medium text-[#231B15]">skillswap.is-a.dev</span>, we store your display name, email address, username, optional bio/location, avatar image, skills offered and wanted, course enrollments, swap requests, and direct messages with swap partners.
            </p>
          </section>

          <section className="border-t border-[#E2D8C8]/70 pt-6">
            <h2 className="font-serif-display text-xl font-semibold text-[#231B15]">
              2. How We Use Your Data
            </h2>
            <ul className="mt-2 list-disc space-y-1.5 pl-5">
              <li>Authenticate your session via Google Sign-In or email authentication.</li>
              <li>Connect learners and mentors through skill discovery, swaps, and peer messaging.</li>
              <li>Deliver uploaded course media, track enrollments, and manage your SkillCoins ledger.</li>
              <li>Review reported content and keep community spaces safe.</li>
            </ul>
          </section>

          <section className="border-t border-[#E2D8C8]/70 pt-6">
            <h2 className="font-serif-display text-xl font-semibold text-[#231B15]">
              3. Browser Storage &amp; Preferences
            </h2>
            <p className="mt-2">
              We use browser <code className="font-mono-tabular text-xs text-[#231B15]">localStorage</code> and{' '}
              <code className="font-mono-tabular text-xs text-[#231B15]">sessionStorage</code> strictly for essential functionality: theme mode, low-animation accessibility mode, dismissed announcement states, and remembering that you viewed this policy. We do not sell your personal data or serve third-party ad trackers.
            </p>
          </section>

          <section className="border-t border-[#E2D8C8]/70 pt-6">
            <h2 className="font-serif-display text-xl font-semibold text-[#231B15]">
              4. Infrastructure &amp; Third-Party Services
            </h2>
            <p className="mt-2">
              SkillSwap uses Google Firebase (Authentication and Cloud Firestore) for real-time database persistence and access rules, along with hosted media storage for course materials and avatars.
            </p>
          </section>

          <section className="border-t border-[#E2D8C8]/70 pt-6">
            <h2 className="font-serif-display text-xl font-semibold text-[#231B15]">
              5. Your Choices &amp; Controls
            </h2>
            <p className="mt-2">
              You can update your profile details anytime from your Profile page or adjust visual preferences in Settings. To request account or data removal, contact a platform administrator through your profile support channels on{' '}
              <span className="font-medium text-[#231B15]">skillswap.is-a.dev</span>.
            </p>
          </section>
        </article>
      ) : (
        <article className="mt-8 space-y-8 text-sm leading-relaxed text-[#5E5044]">
          <section>
            <h2 className="font-serif-display text-xl font-semibold text-[#231B15]">
              1. Acceptance of Terms
            </h2>
            <p className="mt-2">
              By accessing <span className="font-medium text-[#231B15]">skillswap.is-a.dev</span> or installing the SkillSwap Android APK, you agree to these Terms of Service and our{' '}
              <a
                href="/privacy"
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    onNavigate('privacy');
                  }
                }}
                className="font-medium text-[#8C6239] underline underline-offset-2 hover:text-[#231B15]"
              >
                Privacy Policy
              </a>
              .
            </p>
          </section>

          <section className="border-t border-[#E2D8C8]/70 pt-6">
            <h2 className="font-serif-display text-xl font-semibold text-[#231B15]">
              2. Community &amp; Skill Swaps
            </h2>
            <ul className="mt-2 list-disc space-y-1.5 pl-5">
              <li>Direct peer-to-peer skill swaps and messages are free of platform fees.</li>
              <li>Treat fellow learners and mentors respectfully; harassment, spam, or impersonation is prohibited.</li>
              <li>Do not upload malicious files, illegal material, or content you do not have rights to share.</li>
            </ul>
          </section>

          <section className="border-t border-[#E2D8C8]/70 pt-6">
            <h2 className="font-serif-display text-xl font-semibold text-[#231B15]">
              3. Published Courses &amp; Ownership
            </h2>
            <p className="mt-2">
              Creators retain ownership of the original lessons and materials they publish. By uploading a course, you grant SkillSwap permission to display and stream it to enrolled users on the platform. Submitted courses may be reviewed by moderators before appearing publicly.
            </p>
          </section>

          <section className="border-t border-[#E2D8C8]/70 pt-6">
            <h2 className="font-serif-display text-xl font-semibold text-[#231B15]">
              4. SkillCoins Economy
            </h2>
            <p className="mt-2">
              SkillCoins (SC) are virtual in-app learning credits used solely within SkillSwap to unlock community courses and reward participation. SkillCoins have no monetary or cash value and cannot be exchanged for legal tender. Administrators may reverse or adjust balances in cases of abuse or technical error.
            </p>
          </section>

          <section className="border-t border-[#E2D8C8]/70 pt-6">
            <h2 className="font-serif-display text-xl font-semibold text-[#231B15]">
              5. Moderation &amp; Availability
            </h2>
            <p className="mt-2">
              SkillSwap is provided on an &ldquo;as is&rdquo; basis. Accounts or courses that violate these terms may be suspended or removed. Updates to these terms take effect when posted at{' '}
              <span className="font-medium text-[#231B15]">skillswap.is-a.dev/terms</span>.
            </p>
          </section>
        </article>
      )}

      <div className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-[#E2D8C8] pt-6">
        <a
          href={isPrivacy ? '/terms' : '/privacy'}
          onClick={(e) => {
            if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
              e.preventDefault();
              onNavigate(isPrivacy ? 'terms' : 'privacy');
            }
          }}
          className="inline-flex min-h-[40px] items-center rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-5 py-2 text-xs font-medium text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)]"
        >
          {isPrivacy ? 'Read Terms of Service' : 'Read Privacy Policy'}
        </a>

        {!legalAccepted ? (
          <button
            type="button"
            onClick={() => {
              onAcceptLegal();
              onNavigate('landing');
            }}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[var(--lg-cta-bg)] px-5 py-2 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)]"
          >
            <Check className="h-3.5 w-3.5" />
            Accept &amp; Continue
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onNavigate('landing')}
            className="inline-flex min-h-[40px] items-center rounded-full bg-[var(--lg-cta-bg)] px-5 py-2 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)]"
          >
            Done Reading
          </button>
        )}
      </div>
    </div>
  );
}
