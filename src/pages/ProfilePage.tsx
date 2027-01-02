import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  Globe,
  LogOut,
  Shield,
  ShieldAlert,
  Sparkles,
  Upload,
  Video,
} from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import { useToast } from '@/src/components/ui/Toast';
import { DisplaySettingsPanel } from '@/src/components/ui/DisplaySettingsPanel';
import { SkillDemoVerificationModal } from '@/src/components/skills/SkillDemoVerificationModal';
import { ProtectedVideoPlayer } from '@/src/components/ui/ProtectedVideoPlayer';
import { ProfileAnimationOverlay } from '@/src/components/profile/ProfileAnimationOverlay';
import { ProfileAvatarEffect } from '@/src/components/profile/ProfileAvatarEffect';
import { getProfileAnimationDef } from '@/src/lib/profileAnimations';
import {
  MemberAvatar,
  WINKFOLD_PALETTES,
  WINKFOLD_STYLES,
  encodeWinkfoldAvatar,
  parseMemberAvatarUrl,
} from '@/src/components/ui/MemberAvatar';
import {
  MemberNameBadges,
  MemberRoleBioTags,
  resolveMemberBadgeState,
} from '@/src/components/ui/MemberBadges';
import { StarRatingBadge } from '@/src/components/ratings/StarRating';
import { summarizeRatings } from '@/src/lib/ratingsAndQuota';
import { formatFirestoreErrorMessage } from '@/src/lib/firebase';
import { uploadPublicImageToSkillswpa } from '@/src/services/courseFilesService';
import {
  listRatingsForTarget,
  listUserCertificates,
  listUserCourseProgress,
  listVerifiedMemberBadges,
  subscribeToMySkillVerification,
  updateOwnProfile,
} from '@/src/services/firestoreService';
import { getPublicPortfolio, savePublicPortfolio } from '@/src/services/growthService';
import type { AppPage } from '@/src/components/layout/TopNav';
import type { Certificate, CourseProgress, RatingSummary, SkillDemoVerification, VerifiedMember } from '@/src/types';

interface ProfilePageProps {
  onNavigate: (page: AppPage) => void;
  onOpenAuth: () => void;
  onOpenCredits?: () => void;
}

export function ProfilePage({ onNavigate, onOpenAuth, onOpenCredits }: ProfilePageProps) {
  const { user, profile, wallet, streak, isDemo, isAdmin, isOwner, logout, refreshUserData } = useAuth();
  const { showToast } = useToast();

  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');
  const [location, setLocation] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [learningGoals, setLearningGoals] = useState('');
  const [interestsText, setInterestsText] = useState('');
  const [skillsOfferedText, setSkillsOfferedText] = useState('');
  const [skillsWantedText, setSkillsWantedText] = useState('');
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [avatarPct, setAvatarPct] = useState(0);
  const [saving, setSaving] = useState(false);

  const [myVerification, setMyVerification] = useState<SkillDemoVerification | null>(null);
  const [myVerifiedBadge, setMyVerifiedBadge] = useState<VerifiedMember | null>(null);
  const [myRatingSummary, setMyRatingSummary] = useState<RatingSummary | null>(null);
  const [showDemoModal, setShowDemoModal] = useState(false);
  const [showDemoVideoPreview, setShowDemoVideoPreview] = useState(false);

  const [certificates, setCertificates] = useState<Certificate[]>([]);
  const [courseProgressList, setCourseProgressList] = useState<CourseProgress[]>([]);

  const [portfolioEnabled, setPortfolioEnabled] = useState(false);
  const [portfolioHeadline, setPortfolioHeadline] = useState('');
  const [savingPortfolio, setSavingPortfolio] = useState(false);
  const [copiedPortfolioUrl, setCopiedPortfolioUrl] = useState(false);
  const [animOverlay, setAnimOverlay] = useState<{ id: string; key: number; force: boolean } | null>(null);

  const autoPlayedRef = React.useRef<string | null>(null);

  useEffect(() => {
    const anim = profile?.profileAnimation;
    if (!profile?.uid || !anim || anim === 'none') return;
    if (autoPlayedRef.current === profile.uid) return;
    autoPlayedRef.current = profile.uid;
    setAnimOverlay({ id: anim, key: Date.now(), force: false });
  }, [profile?.uid, profile?.profileAnimation]);

  const handlePreviewAnimation = (animationId: string) => {
    setAnimOverlay((prev) => ({
      id: animationId,
      key: (prev?.key ?? 0) + 1,
      force: true,
    }));
  };

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName || '');
      setUsername(profile.username || '');
      setBio(profile.bio || '');
      setLocation(profile.location || '');
      setAvatarUrl(profile.avatarUrl || '');
      setLearningGoals(profile.learningGoals || '');
      setInterestsText((profile.interests || []).join(', '));
      setSkillsOfferedText((profile.skillsOffered || []).join(', '));
      setSkillsWantedText((profile.skillsWanted || []).join(', '));
    }
  }, [profile]);

  useEffect(() => {
    if (!user || isDemo) {
      setCertificates([]);
      setCourseProgressList([]);
      setMyVerification(null);
      return;
    }
    let cancelled = false;
    Promise.all([
      listUserCertificates(user.uid).catch(() => []),
      listUserCourseProgress(user.uid).catch(() => []),
      listVerifiedMemberBadges().catch(() => new Map<string, VerifiedMember>()),
      listRatingsForTarget('user', user.uid).catch(() => []),
      getPublicPortfolio(user.uid).catch(() => null),
    ])
      .then(([certs, progressRows, badges, myRatings, existingPortfolio]) => {
        if (cancelled) return;
        setCertificates(certs);
        setCourseProgressList(progressRows);
        setMyVerifiedBadge(badges.get(user.uid) || null);
        setMyRatingSummary(summarizeRatings(myRatings));
        if (existingPortfolio) {
          setPortfolioEnabled(Boolean(existingPortfolio.enabled));
          setPortfolioHeadline(existingPortfolio.headline || '');
        }
      });

    const unsubVerification = subscribeToMySkillVerification(user.uid, setMyVerification);
    return () => {
      cancelled = true;
      unsubVerification();
    };
  }, [user?.uid, isDemo]);

  const openPortfolioRoute = () => {
    const targetPath = `/portfolio/${encodeURIComponent(user?.uid || '')}`;
    try {
      window.history.pushState(null, '', targetPath);
      window.dispatchEvent(new PopStateEvent('popstate'));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      onNavigate('portfolio');
    }
  };

  const handleSavePortfolio = async () => {
    if (!user) return;
    setSavingPortfolio(true);
    try {
      const completedCount = courseProgressList.filter((p) => p.completed).length;
      await savePublicPortfolio({
        userId: user.uid,
        profile,
        fallbackName: displayName || user.displayName || 'SkillSwap Learner',
        headline: portfolioHeadline,
        bio,
        enabled: portfolioEnabled,
        certificates,
        coursesCompleted: Math.max(completedCount, certificates.length),
      });
      showToast(
        portfolioEnabled
          ? 'Public portfolio saved & synced with your latest certificates!'
          : 'Portfolio saved as private.',
        'success'
      );
    } catch (err) {
      showToast(formatFirestoreErrorMessage(err, 'Unable to save public portfolio.'), 'error');
    } finally {
      setSavingPortfolio(false);
    }
  };

  const handleCopyPortfolioLink = async () => {
    if (!user || typeof window === 'undefined') return;
    const url = `${window.location.origin}/portfolio/${encodeURIComponent(user.uid)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedPortfolioUrl(true);
      showToast('Public portfolio link copied!', 'success');
      setTimeout(() => setCopiedPortfolioUrl(false), 2000);
    } catch {
      showToast(url, 'info');
    }
  };

  if (!user || isDemo) {
    return (
      <div className="mx-auto w-full max-w-4xl min-w-0 px-4 py-14 pb-24 sm:px-6 sm:py-20 md:pb-16">
        <div className="border-b border-[#E2D8C8] pb-12 text-center">
          <h1 className="text-4xl font-semibold tracking-[-0.03em] text-[#231B15] sm:text-5xl">
            Your Profile
          </h1>
          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-[#5E5044]">
            Sign in to customize your Winkfold avatar, verify a SkillSwapper demo video, and manage your public profile.
          </p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="mt-7 rounded-full bg-[#231B15] px-7 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90"
          >
            Sign In
          </button>
        </div>

        <div className="pt-10">
          <DisplaySettingsPanel onNavigate={onNavigate} />
        </div>

        <div className="mt-10 border-t border-[var(--lg-border)] pt-6 text-center">
          <button
            type="button"
            onClick={() => onOpenCredits?.()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[var(--lg-border)] px-4 py-1.5 text-xs font-medium text-[var(--text-umber)] transition-colors hover:bg-[var(--lg-surface-hover)] hover:text-[var(--text-espresso)]"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#8C6239]" />
            Credits
          </button>
        </div>
      </div>
    );
  }

  const splitCommaList = (raw: string) =>
    raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateOwnProfile(user.uid, {
        username,
        displayName,
        bio,
        location,
        avatarUrl,
        learningGoals,
        interests: splitCommaList(interestsText),
        skillsOffered: splitCommaList(skillsOfferedText),
        skillsWanted: splitCommaList(skillsWantedText),
      });
      await refreshUserData();
      showToast('Profile and skills saved.', 'success');
    } catch (err) {
      showToast(formatFirestoreErrorMessage(err, 'Unable to save profile.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-6xl min-w-0 px-4 py-10 pb-28 sm:px-6 sm:py-14 md:pb-16 lg:px-8">
      <div className="grid gap-12 lg:grid-cols-12 lg:gap-16">
        {/* Left Sticky Identity Rail (macOS System Settings style) */}
        <aside className="lg:col-span-4">
          <div className="lg:sticky lg:top-24">
            <div className="flex flex-col items-start">
              <ProfileAvatarEffect
                animationId={profile?.profileAnimation}
                playKey={animOverlay?.key ?? 0}
                size={76}
              >
                <MemberAvatar
                  name={displayName || user.displayName || 'Member'}
                  seed={user.uid}
                  src={avatarUrl}
                  size={76}
                  className="ring-1 ring-[#E2D8C8]"
                />
              </ProfileAvatarEffect>
              <h1 className="mt-5 flex flex-wrap items-center gap-2 text-3xl font-semibold tracking-[-0.03em] text-[#231B15]">
                <span>{profile?.displayName || user.displayName || 'Member'}</span>
                {(() => {
                  const badge = resolveMemberBadgeState(myVerifiedBadge, {
                    isOwner,
                    isAdmin,
                    isVerified: myVerification?.status === 'approved',
                  });
                  return (
                    <MemberNameBadges
                      roleBadge={badge.roleBadge}
                      isVerified={badge.isVerified}
                      size="md"
                    />
                  );
                })()}
              </h1>
              <p className="mt-1 text-sm text-[#847566]">@{profile?.username || 'member'}</p>

              {(() => {
                const badge = resolveMemberBadgeState(myVerifiedBadge, {
                  isOwner,
                  isAdmin,
                  isVerified: myVerification?.status === 'approved',
                });
                return (
                  <MemberRoleBioTags
                    roleBadge={badge.roleBadge}
                    isVerified={badge.isVerified}
                    className="mt-3"
                  />
                );
              })()}

              <StarRatingBadge summary={myRatingSummary} className="mt-2.5" />

              {profile?.profileAnimation && profile.profileAnimation !== 'none' && (
                <button
                  type="button"
                  onClick={() => handlePreviewAnimation(profile.profileAnimation!)}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-3 py-1 text-[11px] font-medium text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)]"
                >
                  <Sparkles className="h-3 w-3 text-[var(--brand-mint-ink)]" />
                  Replay {getProfileAnimationDef(profile.profileAnimation).name}
                </button>
              )}
            </div>

            <div className="mt-8 grid grid-cols-2 gap-6 border-y border-[#E2D8C8] py-5">
              <div>
                <p className="font-mono-tabular text-2xl font-semibold tracking-tight text-[#231B15]">
                  {wallet?.balance ?? 0}
                </p>
                <p className="mt-0.5 text-xs text-[#847566]">SkillCoins</p>
              </div>
              <div>
                <p className="font-mono-tabular text-2xl font-semibold tracking-tight text-[#231B15]">
                  {streak?.currentStreak ?? 0}d
                </p>
                <p className="mt-0.5 text-xs text-[#847566]">Daily streak</p>
              </div>
            </div>

            <nav aria-label="Profile sections" className="mt-6 hidden flex-col space-y-1 text-sm lg:flex">
              <a href="#verification" className="rounded-lg px-2.5 py-2 text-[#5E5044] transition-colors hover:bg-[#F3EDE2] hover:text-[#231B15]">
                Skill Verification
              </a>
              <a href="#identity" className="rounded-lg px-2.5 py-2 text-[#5E5044] transition-colors hover:bg-[#F3EDE2] hover:text-[#231B15]">
                Avatar &amp; Profile
              </a>
              <a href="#appearance" className="rounded-lg px-2.5 py-2 text-[#5E5044] transition-colors hover:bg-[#F3EDE2] hover:text-[#231B15]">
                Appearance
              </a>
              <a href="#portfolio" className="rounded-lg px-2.5 py-2 text-[#5E5044] transition-colors hover:bg-[#F3EDE2] hover:text-[#231B15]">
                Public Portfolio
              </a>
            </nav>

            <div className="mt-8 flex flex-wrap items-center gap-2.5 border-t border-[#E2D8C8] pt-6 lg:flex-col lg:items-stretch">
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => onNavigate('admin')}
                  className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-full border border-[#E2D8C8] bg-[#F3EDE2] px-4 py-2 text-xs font-medium text-[#231B15] transition-colors hover:bg-[#EAE1D2]"
                >
                  <Shield className="h-3.5 w-3.5 text-[#8C6239]" />
                  {isOwner ? 'Owner Console' : 'Admin Console'}
                </button>
              )}
              <button
                type="button"
                onClick={() => void logout()}
                className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-full border border-[#E2D8C8] px-4 py-2 text-xs font-medium text-[#A1452C] transition-colors hover:bg-[#FDF3EF]"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </div>
          </div>
        </aside>

        {/* Right Open Hairline Settings Canvas */}
        <div className="min-w-0 divide-y divide-[#E2D8C8] lg:col-span-8">
          {/* 1. SkillSwapper Demo Verification */}
          <section id="verification" className="scroll-mt-24 pb-10">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
              <div>
                <div className="flex items-center gap-2">
                  <Video className="h-4 w-4 text-[#8C6239]" />
                  <h2 className="text-xl font-semibold tracking-[-0.02em] text-[#231B15]">
                    SkillSwapper Verification
                  </h2>
                </div>
                <p className="mt-2 max-w-xl text-sm leading-relaxed text-[#5E5044]">
                  {myVerification?.status === 'approved' ? (
                    <span className="inline-flex flex-wrap items-center gap-1.5 font-medium text-[#4E5D42]">
                      <CheckCircle2 className="h-4 w-4" />
                      Verified · Skills demonstrated: {myVerification.claimedSkills.join(', ')}
                    </span>
                  ) : myVerification?.status === 'pending' ? (
                    <span className="inline-flex flex-wrap items-center gap-1.5 text-[#8C6239]">
                      <Clock className="h-4 w-4" />
                      Pending moderator review · {myVerification.videoFilename}
                    </span>
                  ) : myVerification?.status === 'rejected' ? (
                    <span className="inline-flex flex-wrap items-center gap-1.5 text-[#A1452C]">
                      <ShieldAlert className="h-4 w-4" />
                      Revision requested: {myVerification.reviewNote || 'Please upload a clearer skill demo.'}
                    </span>
                  ) : (
                    'Upload a short demo video saved to the server for moderator review to unlock verified skill listings.'
                  )}
                </p>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {myVerification?.videoUrl && (
                  <button
                    type="button"
                    onClick={() => setShowDemoVideoPreview((v) => !v)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[#E2D8C8] px-4 py-1.5 text-xs font-medium text-[#231B15] transition-colors hover:bg-[#F3EDE2]"
                  >
                    <Eye className="h-3.5 w-3.5 text-[#8C6239]" />
                    {showDemoVideoPreview ? 'Hide Demo' : 'Watch Demo'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowDemoModal(true)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#231B15] px-5 py-1.5 text-xs font-medium text-[#FAF7F2] transition-opacity hover:opacity-90"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {myVerification ? 'Update Demo' : 'Upload Demo'}
                </button>
              </div>
            </div>

            {showDemoVideoPreview && myVerification?.videoUrl && (
              <div className="mt-6">
                <ProtectedVideoPlayer
                  src={myVerification.videoUrl}
                  title={myVerification.videoFilename || 'My Skill Demo'}
                  compact
                />
              </div>
            )}
          </section>

          {/* 2. Winkfold Avatar Studio + Profile Form */}
          <section id="identity" className="scroll-mt-24 py-10">
            <h2 className="text-xl font-semibold tracking-[-0.02em] text-[#231B15]">
              Avatar &amp; Profile
            </h2>
            <p className="mt-1 text-sm text-[#5E5044]">
              Personalize your interactive Winkfold avatar or upload a custom photo.
            </p>

            <form onSubmit={handleSaveProfile} className="mt-7 space-y-6">
              {/* Winkfold Studio */}
              {(() => {
                const parsed = parseMemberAvatarUrl(avatarUrl);
                const activeVariant = parsed.variant === 'all' ? 'profiles' : parsed.variant;
                return (
                  <div className="rounded-2xl border border-[#E2D8C8] bg-[#F3EDE2]/75 p-5 sm:p-6">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-center gap-3.5">
                        <MemberAvatar
                          name={displayName || user.displayName || 'Member'}
                          seed={user.uid}
                          src={avatarUrl}
                          size={52}
                          interactive={false}
                        />
                        <div>
                          <p className="text-sm font-semibold text-[#231B15]">Winkfold Studio</p>
                          <p className="text-xs text-[#5E5044]">
                            Choose a character pack &amp; palette, or upload an image.
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] px-4 py-1.5 text-xs font-medium text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)]">
                          <Upload className="h-3.5 w-3.5 text-[#8C6239]" />
                          <span>{uploadingAvatar ? `Uploading ${avatarPct}%` : 'Upload Photo'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            disabled={uploadingAvatar}
                            className="hidden"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (!file) return;
                              setUploadingAvatar(true);
                              setAvatarPct(2);
                              try {
                                const res = await uploadPublicImageToSkillswpa('avatar', file, {
                                  onProgress: setAvatarPct,
                                });
                                setAvatarUrl(res.url);
                                showToast('Profile photo uploaded. Save profile to apply.', 'success');
                              } catch (err) {
                                showToast(err instanceof Error ? err.message : 'Photo upload failed.', 'error');
                              } finally {
                                setUploadingAvatar(false);
                                setAvatarPct(0);
                              }
                            }}
                          />
                        </label>
                        {avatarUrl && !avatarUrl.startsWith('winkfold:') && (
                          <button
                            type="button"
                            onClick={() => setAvatarUrl(encodeWinkfoldAvatar('profiles', 'ocean'))}
                            className="rounded-full px-3 py-1.5 text-xs font-medium text-[#8C6239] hover:bg-[#FFFDF9]/70"
                          >
                            Use Winkfold
                          </button>
                        )}
                      </div>
                    </div>

                    {uploadingAvatar && (
                      <div className="mt-4 h-1 w-full overflow-hidden rounded-full bg-[#E2D8C8]">
                        <div
                          className="h-full rounded-full bg-[#8C6239] transition-all duration-200"
                          style={{ width: `${avatarPct}%` }}
                        />
                      </div>
                    )}

                    <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#E2D8C8] pt-4">
                      <span className="text-xs font-medium text-[#5E5044]">Color Palette</span>
                      <div className="flex items-center gap-2">
                        {WINKFOLD_PALETTES.map((p) => {
                          const active = parsed.isWinkfold && parsed.palette === p.id;
                          return (
                            <button
                              key={p.id}
                              type="button"
                              title={p.label}
                              aria-label={`${p.label} palette`}
                              onClick={() => setAvatarUrl(encodeWinkfoldAvatar(activeVariant, p.id))}
                              className={`h-5 w-5 rounded-full transition-transform ${
                                active
                                  ? 'scale-110 ring-2 ring-[#008A5B] ring-offset-2 ring-offset-[var(--lg-surface-subtle)]'
                                  : 'opacity-80 hover:opacity-100'
                              }`}
                              style={{ backgroundColor: p.swatch }}
                            />
                          );
                        })}
                      </div>
                    </div>

                    <div className="mt-4 grid grid-cols-5 gap-2 sm:grid-cols-10">
                      {WINKFOLD_STYLES.map((style) => {
                        const active = parsed.isWinkfold && activeVariant === style.id;
                        return (
                          <button
                            key={style.id}
                            type="button"
                            onClick={() => setAvatarUrl(encodeWinkfoldAvatar(style.id, parsed.palette))}
                            title={style.label}
                            className={`flex flex-col items-center gap-1.5 rounded-xl border p-2 transition-colors ${
                              active
                                ? 'border-[var(--brand-pine)] bg-[#FFFDF9]'
                                : 'border-transparent hover:bg-[#FFFDF9]/75'
                            }`}
                          >
                            <MemberAvatar
                              name={displayName || user.displayName || 'Member'}
                              seed={user.uid}
                              src={encodeWinkfoldAvatar(style.id, parsed.palette)}
                              size={34}
                              interactive={false}
                            />
                            <span className="max-w-full truncate text-[10px] font-medium text-[#5E5044]">
                              {style.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-[#5E5044]">Display Name</label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#231B15] focus:border-[#8C6239] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5E5044]">Username</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={40}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#231B15] focus:border-[#8C6239] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-[#5E5044]">Location (optional)</label>
                  <input
                    type="text"
                    maxLength={100}
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="e.g. Kyoto, Japan"
                    className="mt-1.5 w-full rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#231B15] focus:border-[#8C6239] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5E5044]">Learning Goals</label>
                  <input
                    type="text"
                    maxLength={400}
                    value={learningGoals}
                    onChange={(e) => setLearningGoals(e.target.value)}
                    placeholder="What are you working toward?"
                    className="mt-1.5 w-full rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#231B15] focus:border-[#8C6239] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#5E5044]">Bio</label>
                <textarea
                  rows={3}
                  maxLength={600}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#231B15] focus:border-[#8C6239] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-medium text-[#5E5044]">Skills Offered</label>
                  <input
                    type="text"
                    value={skillsOfferedText}
                    onChange={(e) => setSkillsOfferedText(e.target.value)}
                    placeholder="Typography, React"
                    className="mt-1.5 w-full rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#231B15] focus:border-[#8C6239] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5E5044]">Skills Wanted</label>
                  <input
                    type="text"
                    value={skillsWantedText}
                    onChange={(e) => setSkillsWantedText(e.target.value)}
                    placeholder="Ceramics, French"
                    className="mt-1.5 w-full rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#231B15] focus:border-[#8C6239] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5E5044]">Interests</label>
                  <input
                    type="text"
                    value={interestsText}
                    onChange={(e) => setInterestsText(e.target.value)}
                    placeholder="Design, Music"
                    className="mt-1.5 w-full rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#231B15] focus:border-[#8C6239] focus:outline-none"
                  />
                </div>
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-full bg-[#231B15] px-6 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </section>

          {/* 3. Appearance & Display */}
          <section id="appearance" className="scroll-mt-24 py-10">
            <DisplaySettingsPanel
              onNavigate={onNavigate}
              onPreviewAnimation={handlePreviewAnimation}
            />
          </section>

          {/* 4. Public Learner Showcase / Portfolio */}
          <section id="portfolio" className="scroll-mt-24 pt-10">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
              <div>
                <div className="flex items-center gap-2">
                  <Globe className="h-4 w-4 text-[var(--brand-pine)]" />
                  <h2 className="text-xl font-semibold tracking-[-0.02em] text-[var(--text-espresso)]">
                    Public Portfolio
                  </h2>
                </div>
                <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-[var(--text-umber)]">
                  Share an opt-in page showing your skills, completed swaps, and verified certificates. Your email and private details stay hidden.
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyPortfolioLink()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--lg-border)] px-4 py-1.5 text-xs font-medium text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)]"
                >
                  {copiedPortfolioUrl ? <Check className="h-3.5 w-3.5 text-[var(--brand-mint-ink)]" /> : <Copy className="h-3.5 w-3.5 text-[var(--brand-pine)]" />}
                  {copiedPortfolioUrl ? 'Copied' : 'Copy Link'}
                </button>
                <button
                  type="button"
                  onClick={openPortfolioRoute}
                  className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--lg-border)] px-4 py-1.5 text-xs font-medium text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)]"
                >
                  <ExternalLink className="h-3.5 w-3.5 text-[var(--brand-pine)]" />
                  Preview
                </button>
              </div>
            </div>

            <div className="mt-6 space-y-6 border-t border-[var(--lg-border)] pt-6">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold text-[var(--text-espresso)]">
                    Make portfolio public
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--text-umber)]">
                    Anyone with your link can view your showcase and verify earned certificates.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={portfolioEnabled}
                  aria-label="Make portfolio public"
                  onClick={() => setPortfolioEnabled((prev) => !prev)}
                  className={`lg-switch relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors duration-200 ${
                    portfolioEnabled ? 'lg-switch-track-emerald' : 'lg-switch-track-off'
                  }`}
                >
                  <span
                    className={`lg-droplet-thumb h-6 w-6 rounded-full transition-transform duration-200 ${
                      portfolioEnabled ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-umber)]">
                  Headline (optional)
                </label>
                <input
                  type="text"
                  maxLength={140}
                  value={portfolioHeadline}
                  onChange={(e) => setPortfolioHeadline(e.target.value)}
                  placeholder="Frontend builder trading React for ceramics"
                  className="mt-1.5 min-h-[42px] w-full rounded-xl border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] px-3.5 py-2 text-sm text-[var(--text-espresso)] focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
                  /portfolio/{user.uid}
                </span>
                <button
                  type="button"
                  disabled={savingPortfolio}
                  onClick={() => void handleSavePortfolio()}
                  className="min-h-[40px] whitespace-nowrap rounded-full bg-[var(--lg-cta-bg)] px-5 py-2 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)] disabled:opacity-50"
                >
                  {savingPortfolio ? 'Syncing...' : 'Save & Sync Certificates'}
                </button>
              </div>
            </div>
          </section>

          {/* 7. Credits */}
          <div className="border-t border-[var(--lg-border)] pt-8 pb-2 text-center sm:text-left">
            <button
              type="button"
              onClick={() => onOpenCredits?.()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[var(--lg-border)] px-4 py-1.5 text-xs font-medium text-[var(--text-umber)] transition-colors hover:bg-[var(--lg-surface-hover)] hover:text-[var(--text-espresso)]"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#8C6239]" />
              Credits
            </button>
          </div>
        </div>
      </div>

      <SkillDemoVerificationModal
        open={showDemoModal}
        existingVerification={myVerification}
        onClose={() => setShowDemoModal(false)}
      />

      {animOverlay && animOverlay.id !== 'none' && (
        <ProfileAnimationOverlay
          animationId={animOverlay.id}
          playKey={animOverlay.key}
          mode="viewport"
          forcePlay={animOverlay.force}
        />
      )}
    </div>
  );
}
