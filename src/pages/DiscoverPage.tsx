import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CalendarClock,
  CheckCircle2,
  Clock,
  MessageSquare,
  Plus,
  Repeat,
  Search,
  Shield,
  ShieldAlert,
  Sparkles,
  Star,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import { navigateSpaLink } from '@/src/lib/appRoutes';
import { useToast } from '@/src/components/ui/Toast';
import { SkillDemoVerificationModal } from '@/src/components/skills/SkillDemoVerificationModal';
import { MemberAvatar } from '@/src/components/ui/MemberAvatar';
import {
  MemberNameBadges,
  MemberRoleBioTags,
  resolveMemberBadgeState,
} from '@/src/components/ui/MemberBadges';
import { RateTargetPanel, StarRatingBadge } from '@/src/components/ratings/StarRating';
import { ProfileAnimationOverlay } from '@/src/components/profile/ProfileAnimationOverlay';
import { ProfileAvatarEffect } from '@/src/components/profile/ProfileAvatarEffect';
import { getProfileAnimationDef } from '@/src/lib/profileAnimations';
import { buildRatingSummaryMap, makeRatingTargetKey } from '@/src/lib/ratingsAndQuota';
import { useBodyScrollLock } from '@/src/hooks/useBodyScrollLock';
import {
  DEFAULT_CATEGORIES,
  SHOWCASE_PROFILES,
  SHOWCASE_SKILLS,
} from '@/src/lib/constants';
import {
  createSkillListing,
  deleteSkillListing,
  getOrCreateConversation,
  listApprovedSkills,
  listCategories,
  listPublicProfiles,
  listPublicRatings,
  listVerifiedMemberBadges,
  sendMessage,
  setMemberRoleBadge,
  subscribeToMySkillVerification,
} from '@/src/services/firestoreService';
import {
  BookMentorSlotModal,
  MentorAvailabilityEditorModal,
} from '@/src/components/community/MentorAvailabilityModal';
import { listEnabledMentorAvailabilities } from '@/src/services/communityService';
import type {
  MentorAvailability,
  PublicProfile,
  RatingSummary,
  RatingTargetType,
  SkillCategory,
  SkillDemoVerification,
  SkillLevel,
  SkillListing,
  VerifiedMember,
} from '@/src/types';

interface DiscoverPageProps {
  onOpenAuth: () => void;
  onOpenConversation: (convId: string) => void;
}

export function DiscoverPage({ onOpenAuth, onOpenConversation }: DiscoverPageProps) {
  const { user, profile, isDemo, isAdmin } = useAuth();
  const { showToast } = useToast();

  const [skills, setSkills] = useState<SkillListing[]>([]);
  const [profiles, setProfiles] = useState<PublicProfile[]>([]);
  const [categories, setCategories] = useState<SkillCategory[]>([]);
  const [badgesMap, setBadgesMap] = useState<Map<string, VerifiedMember>>(new Map());
  const [availabilityMap, setAvailabilityMap] = useState<Map<string, MentorAvailability>>(new Map());
  const [ratingSummaries, setRatingSummaries] = useState<Map<string, RatingSummary>>(new Map());
  const [myVerification, setMyVerification] = useState<SkillDemoVerification | null>(null);
  const [showMyAvailability, setShowMyAvailability] = useState(false);
  const [bookingTarget, setBookingTarget] = useState<MentorAvailability | null>(null);
  const [viewedMember, setViewedMember] = useState<PublicProfile | null>(null);
  const [memberAnimKey, setMemberAnimKey] = useState(1);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [viewMode, setViewMode] = useState<'skills' | 'mentors'>('skills');

  // Modals
  const [showDemoModal, setShowDemoModal] = useState(false);
  const [showAddSkill, setShowAddSkill] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCat, setNewCat] = useState(DEFAULT_CATEGORIES[0].name);
  const [newLevel, setNewLevel] = useState<SkillLevel>('Intermediate');
  const [newDesc, setNewDesc] = useState('');
  const [submittingSkill, setSubmittingSkill] = useState(false);

  // Swap Request Modal
  const [swapTarget, setSwapTarget] = useState<{ uid: string; name: string; skill: string } | null>(null);
  const [offeredSkill, setOfferedSkill] = useState('');
  const [swapNote, setSwapNote] = useState('');
  const [submittingSwap, setSubmittingSwap] = useState(false);

  // Rating Modal
  const [ratingTarget, setRatingTarget] = useState<{
    targetType: RatingTargetType;
    targetId: string;
    targetOwnerId: string;
    targetLabel: string;
  } | null>(null);

  useBodyScrollLock(Boolean(showAddSkill || swapTarget || ratingTarget), () => {
    if (ratingTarget) setRatingTarget(null);
    else if (swapTarget) setSwapTarget(null);
    else if (showAddSkill) setShowAddSkill(false);
  });

  const loadData = async () => {
    setLoading(true);
    try {
      const [sList, pList, cList, badges, ratings, availList] = await Promise.all([
        listApprovedSkills(user?.uid),
        listPublicProfiles(),
        listCategories(),
        listVerifiedMemberBadges(),
        listPublicRatings(),
        listEnabledMentorAvailabilities().catch(() => []),
      ]);
      setSkills(sList);
      setProfiles(pList);
      setCategories(cList);
      setBadgesMap(badges);
      setRatingSummaries(buildRatingSummaryMap(ratings));
      setAvailabilityMap(new Map(availList.map((a) => [a.userId, a])));
    } catch {
      setSkills([]);
      setProfiles([]);
      setCategories(DEFAULT_CATEGORIES.map((c) => ({ ...c, createdAt: null, updatedAt: null })));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [user?.uid]);

  useEffect(() => {
    if (!user || isDemo) {
      setMyVerification(null);
      return;
    }
    return subscribeToMySkillVerification(user.uid, setMyVerification);
  }, [user?.uid, isDemo]);

  const isSkillSwapperVerified = isAdmin || myVerification?.status === 'approved';

  const handleOfferSkillClick = () => {
    if (!user || isDemo) {
      onOpenAuth();
      return;
    }
    if (!isSkillSwapperVerified) {
      setShowDemoModal(true);
      return;
    }
    setShowAddSkill(true);
  };

  const combinedSkills = [...skills, ...SHOWCASE_SKILLS.filter((s) => !skills.some((r) => r.id === s.id))];
  const combinedProfiles = [
    ...profiles,
    ...SHOWCASE_PROFILES.filter((p) => !profiles.some((r) => r.uid === p.uid)),
  ];

  const filteredSkills = combinedSkills.filter((s) => {
    const matchesCat = categoryFilter === 'All' || s.category === categoryFilter;
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      s.title.toLowerCase().includes(q) ||
      s.description.toLowerCase().includes(q) ||
      s.ownerName.toLowerCase().includes(q) ||
      s.category.toLowerCase().includes(q);
    return matchesCat && matchesSearch;
  });

  const filteredProfiles = combinedProfiles.filter((p) => {
    const q = search.trim().toLowerCase();
    return (
      !q ||
      p.displayName.toLowerCase().includes(q) ||
      p.bio.toLowerCase().includes(q) ||
      p.skillsOffered.some((sk) => sk.toLowerCase().includes(q)) ||
      p.skillsWanted.some((sk) => sk.toLowerCase().includes(q))
    );
  });

  const handleAddSkill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    if (isDemo) {
      showToast('Demo Explorer cannot publish skill listings. Sign in to contribute.', 'error');
      return;
    }
    if (!isSkillSwapperVerified) {
      setShowAddSkill(false);
      setShowDemoModal(true);
      return;
    }
    setSubmittingSkill(true);
    try {
      await createSkillListing({
        ownerId: user.uid,
        ownerName: profile?.displayName || user.displayName || 'Member',
        title: newTitle,
        category: newCat,
        description: newDesc,
        level: newLevel,
        isAdmin,
      });
      showToast(
        isAdmin
          ? 'Skill listing published and approved.'
          : 'Skill listing submitted for moderation review.',
        'success'
      );
      setNewTitle('');
      setNewDesc('');
      setShowAddSkill(false);
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to submit skill.', 'error');
    } finally {
      setSubmittingSkill(false);
    }
  };

  const handleSendSwap = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    if (isDemo) {
      showToast('Demo Explorer cannot send swap requests.', 'error');
      return;
    }
    if (!swapTarget) return;
    if (swapTarget.uid === user.uid) {
      showToast('That is your own listing.', 'info');
      return;
    }
    if (swapTarget.uid.startsWith('showcase-')) {
      showToast('Showcase mentors are read-only examples. Try proposing a swap with a live registered member.', 'info');
      return;
    }
    setSubmittingSwap(true);
    try {
      const senderName = profile?.displayName || user.displayName || 'Member';
      const conv = await getOrCreateConversation({
        myUid: user.uid,
        myName: senderName,
        otherUid: swapTarget.uid,
        otherName: swapTarget.name,
      });
      const noteText = swapNote.trim() ? `\nNote: ${swapNote.trim()}` : '';
      await sendMessage({
        conversationId: conv.id,
        senderId: user.uid,
        senderName,
        recipientId: swapTarget.uid,
        text: `Skill Swap Proposal: Offering "${offeredSkill.trim()}" in exchange for "${swapTarget.skill}".${noteText}`,
      });
      showToast('Swap proposal sent in Messages.', 'success');
      setSwapTarget(null);
      setOfferedSkill('');
      setSwapNote('');
      onOpenConversation(conv.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to send swap proposal in Messages.', 'error');
    } finally {
      setSubmittingSwap(false);
    }
  };

  const handleMessageUser = async (targetUid: string, targetName: string) => {
    if (!user) {
      onOpenAuth();
      return;
    }
    if (isDemo) {
      showToast('Demo Explorer cannot send direct messages.', 'error');
      return;
    }
    if (targetUid === user.uid) {
      showToast('That is your own listing.', 'info');
      return;
    }
    if (targetUid.startsWith('showcase-')) {
      showToast('Showcase mentors are read-only examples. Message any live registered member.', 'info');
      return;
    }
    try {
      const conv = await getOrCreateConversation({
        myUid: user.uid,
        myName: profile?.displayName || user.displayName || 'Member',
        otherUid: targetUid,
        otherName: targetName,
      });
      onOpenConversation(conv.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not open conversation.', 'error');
    }
  };

  return (
    <div className="mx-auto w-full max-w-6xl min-w-0 px-5 py-12 pb-28 sm:px-8 sm:py-16">
      {/* Editorial Masthead */}
      <header className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
        <div>
          <p className="text-xs font-semibold text-[var(--brand-mint-ink)]">Directory</p>
          <h1
            className="font-brand-display mt-2 font-extrabold leading-[1.04] tracking-[-0.04em] text-[#231B15]"
            style={{ fontSize: 'clamp(2.25rem, 4.6vw, 3.4rem)' }}
          >
            Discover skills.
          </h1>
          <p className="mt-2 max-w-lg text-[15px] text-[#5E5044]">
            Direct peer-to-peer exchanges with zero platform fees — or{' '}
            <a
              href="/courses"
              onClick={(e) => navigateSpaLink(e, '/courses')}
              className="font-medium text-[#8C6239] underline-offset-4 hover:underline"
            >
              browse structured courses
            </a>
            {' '}or join{' '}
            <a
              href="/community"
              onClick={(e) => navigateSpaLink(e, '/community')}
              className="font-medium text-[#8C6239] underline-offset-4 hover:underline"
            >
              bounties, challenges &amp; study groups
            </a>
            .
          </p>
        </div>

        <button
          type="button"
          onClick={handleOfferSkillClick}
          className="inline-flex min-h-[42px] w-full shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-[#231B15] px-6 py-2 text-xs font-medium text-[#FAF7F2] transition-colors hover:bg-[#3A2E25] sm:w-auto"
        >
          {user && !isDemo && !isSkillSwapperVerified ? (
            <>
              <Video className="h-3.5 w-3.5" />
              Verify demo to offer skill
            </>
          ) : (
            <>
              <Plus className="h-3.5 w-3.5" />
              Offer a skill
            </>
          )}
        </button>
      </header>

      {/* Open Verification Notice (Hairline Strip, No Card Box) */}
      {user && !isDemo && !isAdmin && myVerification?.status !== 'approved' && (
        <div className="mt-8 flex flex-col justify-between gap-3 border-y border-[#E2D8C8] py-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3 text-xs text-[#5E5044]">
            {myVerification?.status === 'pending' ? (
              <Clock className="h-4 w-4 shrink-0 text-[#8C6239]" />
            ) : myVerification?.status === 'rejected' ? (
              <ShieldAlert className="h-4 w-4 shrink-0 text-[#A1452C]" />
            ) : (
              <Video className="h-4 w-4 shrink-0 text-[#8C6239]" />
            )}
            <span>
              {myVerification?.status === 'pending' ? (
                <>
                  <span className="font-semibold text-[#231B15]">Demo under review.</span>{' '}
                  Moderators are checking your video before unlocking skill listings.
                </>
              ) : myVerification?.status === 'rejected' ? (
                <>
                  <span className="font-semibold text-[#A1452C]">Update requested:</span>{' '}
                  {myVerification.reviewNote || 'Upload a clearer short demo of your skill.'}
                </>
              ) : (
                <>
                  <span className="font-semibold text-[#231B15]">Verify your craft first.</span>{' '}
                  Upload a short skill demo video for moderator review before offering skills.
                </>
              )}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowDemoModal(true)}
            className="shrink-0 self-start rounded-full border border-[#E2D8C8] px-4 py-1.5 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2] sm:self-center"
          >
            {myVerification ? 'Update demo' : 'Upload demo'}
          </button>
        </div>
      )}

      {user && !isDemo && myVerification?.status === 'approved' && !isAdmin && (
        <div className="mt-6 flex items-center justify-between gap-2 text-xs text-[#4E5D42]">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Verified SkillSwapper
          </span>
          <button
            type="button"
            onClick={() => setShowDemoModal(true)}
            className="text-[#847566] hover:text-[#231B15] hover:underline"
          >
            View demo
          </button>
        </div>
      )}

      {/* Clean Underline Tabs & Inline Search Bar */}
      <div className="mt-10 flex flex-col gap-5 border-b border-[#E2D8C8] pb-4 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-6">
          <button
            type="button"
            onClick={() => setViewMode('skills')}
            className={`relative whitespace-nowrap pb-1 text-sm font-medium transition-colors ${
              viewMode === 'skills' ? 'text-[#231B15]' : 'text-[#847566] hover:text-[#231B15]'
            }`}
          >
            Skill Listings
            {viewMode === 'skills' && (
              <span className="absolute -bottom-[17px] left-0 right-0 h-[2.5px] rounded-full bg-[#00D68F]" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setViewMode('mentors')}
            className={`relative whitespace-nowrap pb-1 text-sm font-medium transition-colors ${
              viewMode === 'mentors' ? 'text-[#231B15]' : 'text-[#847566] hover:text-[#231B15]'
            }`}
          >
            People
            {viewMode === 'mentors' && (
              <span className="absolute -bottom-[17px] left-0 right-0 h-[2.5px] rounded-full bg-[#FF5A36]" />
            )}
          </button>
        </div>

        <div className="relative w-full md:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#847566]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search skills or people"
            aria-label="Search skills and mentors"
            className="min-h-[38px] w-full rounded-full border border-[#E2D8C8] bg-[#FAF7F2] py-1.5 pl-9 pr-4 text-sm text-[#231B15] focus:outline-none"
          />
        </div>
      </div>

      {/* Text-only Category Strip */}
      {viewMode === 'skills' && (
        <div className="mt-5 flex items-center gap-5 overflow-x-auto pb-1 text-xs">
          {['All', ...categories.map((c) => c.name)].map((cat) => {
            const active = categoryFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`shrink-0 whitespace-nowrap py-1 font-medium transition-colors ${
                  active ? 'text-[#231B15] underline decoration-[#231B15] underline-offset-[6px]' : 'text-[#847566] hover:text-[#231B15]'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      )}

      {viewMode === 'mentors' && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <p className="text-[#847566]">
            Book recurring 1-on-1 office hours directly with mentors who have open slots.
          </p>
          <button
            type="button"
            onClick={() => {
              if (!user || isDemo) {
                onOpenAuth();
                return;
              }
              setShowMyAvailability(true);
            }}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[#E2D8C8] bg-[#FFFDF9] px-4 py-1.5 font-medium text-[#231B15] transition-colors hover:bg-[#F3EDE2]"
          >
            <CalendarClock className="h-3.5 w-3.5 text-[var(--brand-mint-ink)]" />
            My office hours
          </button>
        </div>
      )}

      {/* Open Content Directory */}
      {loading ? (
        <div className="mt-10 grid grid-cols-1 gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-40 animate-pulse border-t border-[#E2D8C8] pt-6">
              <div className="h-3 w-24 rounded bg-[#F3EDE2]" />
              <div className="mt-3 h-5 w-3/4 rounded bg-[#F3EDE2]" />
              <div className="mt-3 h-3 w-full rounded bg-[#F3EDE2]" />
            </div>
          ))}
        </div>
      ) : viewMode === 'skills' ? (
        filteredSkills.length === 0 ? (
          <div className="py-20 text-center">
            <p className="text-xl font-semibold text-[#231B15]">No matching skills found.</p>
            <p className="mt-1 text-sm text-[#5E5044]">Try another search term or offer a skill after verification.</p>
          </div>
        ) : (
          <div className="mt-10 grid grid-cols-1 gap-x-10 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
            {filteredSkills.map((skill) => {
              const isOwn = user?.uid === skill.ownerId;
              const isShowcase = skill.ownerId.startsWith('showcase-') || skill.id.startsWith('showcase-');
              const ownerBadge = resolveMemberBadgeState(badgesMap.get(skill.ownerId));
              const skillRating = ratingSummaries.get(makeRatingTargetKey('skill', skill.id)) || null;
              return (
                <article
                  key={skill.id}
                  className="flex flex-col justify-between border-t border-[#E2D8C8] pt-6"
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#847566]">
                      <p>
                        <span>{skill.category}</span>
                        <span aria-hidden="true"> · </span>
                        <span>{skill.level}</span>
                        {skill.status !== 'approved' && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span className="font-medium text-[#8C6239]">{skill.status}</span>
                          </>
                        )}
                      </p>
                      <StarRatingBadge summary={skillRating} />
                    </div>
                    <h2 className="mt-2 text-lg font-semibold leading-snug tracking-tight text-[#231B15]">
                      {skill.title}
                    </h2>
                    <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-[#5E5044]">
                      {skill.description}
                    </p>
                  </div>

                  <div className="mt-6 flex items-center justify-between gap-2">
                    <span className="inline-flex min-w-0 items-center gap-2 text-xs font-medium text-[#231B15]">
                      <MemberAvatar
                        name={skill.ownerName}
                        seed={skill.ownerId}
                        size={26}
                        interactive={false}
                      />
                      <span className="truncate">{skill.ownerName}</span>
                      <MemberNameBadges
                        roleBadge={ownerBadge.roleBadge}
                        isVerified={ownerBadge.isVerified}
                      />
                    </span>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {isOwn ? (
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteSkillListing(skill.id);
                            showToast('Skill listing removed.', 'success');
                            await loadData();
                          }}
                          className="inline-flex items-center gap-1 rounded-full border border-[#E2D8C8] px-3 py-1.5 text-xs text-[#A1452C] hover:bg-[#FDF3EF]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Remove
                        </button>
                      ) : (
                        <>
                          {!isShowcase && (
                            <button
                              type="button"
                              aria-label={`Rate ${skill.title}`}
                              onClick={() =>
                                setRatingTarget({
                                  targetType: 'skill',
                                  targetId: skill.id,
                                  targetOwnerId: skill.ownerId,
                                  targetLabel: skill.title,
                                })
                              }
                              className="ss-star-color inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#E2D8C8] transition-colors hover:bg-[#F3EDE2]"
                            >
                              <Star className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleMessageUser(skill.ownerId, skill.ownerName)}
                            aria-label={`Message ${skill.ownerName}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#E2D8C8] text-[#5E5044] transition-colors hover:bg-[#F3EDE2] hover:text-[#231B15]"
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setSwapTarget({ uid: skill.ownerId, name: skill.ownerName, skill: skill.title })
                            }
                            className="inline-flex min-h-[32px] items-center gap-1.5 rounded-full bg-[#231B15] px-3.5 py-1 text-xs font-medium text-[#FAF7F2] hover:bg-[#3A2E25]"
                          >
                            <Repeat className="h-3 w-3" />
                            Swap
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )
      ) : (
        <div className="mt-6 divide-y divide-[#E2D8C8] border-b border-[#E2D8C8]">
          {filteredProfiles.map((member) => {
            const isShowcaseMember = member.uid.startsWith('showcase-');
            const badge = resolveMemberBadgeState(badgesMap.get(member.uid));
            const memberRating = ratingSummaries.get(makeRatingTargetKey('user', member.uid)) || null;
            const mentorAvail = availabilityMap.get(member.uid);
            const hasBookableSlots = Boolean(mentorAvail && mentorAvail.enabled && mentorAvail.slots.length > 0);
            const canToggleMod =
              isAdmin &&
              !isShowcaseMember &&
              badge.roleBadge !== 'owner' &&
              badge.roleBadge !== 'admin' &&
              member.uid !== user?.uid;
            return (
              <article
                key={member.uid}
                className="grid grid-cols-1 items-center gap-5 py-7 md:grid-cols-12"
              >
                <button
                  type="button"
                  onClick={() => {
                    setViewedMember(member);
                    setMemberAnimKey((k) => k + 1);
                  }}
                  className="flex items-start gap-4 text-left transition-opacity hover:opacity-90 md:col-span-5"
                >
                  <MemberAvatar
                    name={member.displayName}
                    seed={member.uid}
                    src={member.avatarUrl}
                    size={52}
                    interactive={false}
                    className="shrink-0 border border-[#E2D8C8]"
                  />
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h2 className="truncate text-base font-semibold tracking-tight text-[#231B15]">
                        {member.displayName}
                      </h2>
                      <MemberNameBadges
                        roleBadge={badge.roleBadge}
                        isVerified={badge.isVerified}
                      />
                      <StarRatingBadge summary={memberRating} />
                    </div>
                    <p className="truncate text-xs text-[#847566]">
                      @{member.username}
                      {member.location ? ` · ${member.location}` : ''}
                    </p>
                    <MemberRoleBioTags
                      roleBadge={badge.roleBadge}
                      isVerified={badge.isVerified}
                      className="pt-0.5"
                    />
                    {hasBookableSlots && mentorAvail && (
                      <p className="inline-flex items-center gap-1.5 pt-1 text-xs font-medium text-[var(--brand-mint-ink)]">
                        <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                        <span className="font-mono-tabular">
                          {mentorAvail.sessionMinutes} min · {mentorAvail.slots.length}{' '}
                          {mentorAvail.slots.length === 1 ? 'weekly slot' : 'weekly slots'}
                        </span>
                      </p>
                    )}
                  </div>
                </button>

                <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 md:col-span-4">
                  <div>
                    <span className="font-semibold text-[var(--brand-mint-ink)]">Teaches</span>
                    <p className="mt-0.5 text-sm font-medium text-[#231B15]">
                      {member.skillsOffered.length > 0 ? member.skillsOffered.slice(0, 3).join(', ') : 'Exploring offerings'}
                    </p>
                  </div>
                  <div>
                    <span className="font-semibold text-[var(--brand-coral-ink)]">Wants</span>
                    <p className="mt-0.5 text-sm font-medium text-[#5E5044]">
                      {member.skillsWanted.length > 0 ? member.skillsWanted.slice(0, 3).join(', ') : 'Open to ideas'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 md:col-span-3 md:justify-end">
                  <span className="font-mono-tabular text-xs text-[#847566] md:hidden">
                    {member.league} · {member.swapsCompleted} swaps
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {canToggleMod && (
                      <button
                        type="button"
                        onClick={async () => {
                          const nextRole = badge.roleBadge === 'moderator' ? 'member' : 'moderator';
                          try {
                            await setMemberRoleBadge(member.uid, nextRole);
                            showToast(
                              nextRole === 'moderator'
                                ? `${member.displayName} assigned Moderator badge.`
                                : `${member.displayName} Moderator badge removed.`,
                              'success'
                            );
                            await loadData();
                          } catch (err) {
                            showToast(err instanceof Error ? err.message : 'Unable to update role badge.', 'error');
                          }
                        }}
                        title={badge.roleBadge === 'moderator' ? 'Remove Moderator badge' : 'Grant Moderator badge'}
                        className="ss-role-mod-btn inline-flex min-h-[36px] items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors"
                      >
                        <Shield className="h-3.5 w-3.5" />
                        {badge.roleBadge === 'moderator' ? 'Unmod' : 'Mod'}
                      </button>
                    )}
                    {user?.uid !== member.uid && !isShowcaseMember && (
                      <button
                        type="button"
                        onClick={() =>
                          setRatingTarget({
                            targetType: 'user',
                            targetId: member.uid,
                            targetOwnerId: member.uid,
                            targetLabel: member.displayName,
                          })
                        }
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-full border border-[#E2D8C8] px-3 py-1.5 text-xs font-medium text-[#231B15] transition-colors hover:bg-[#F3EDE2]"
                      >
                        <Star className="ss-star-color h-3.5 w-3.5" />
                        Rate
                      </button>
                    )}
                    {user?.uid !== member.uid && hasBookableSlots && mentorAvail && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!user || isDemo) {
                            onOpenAuth();
                            return;
                          }
                          setBookingTarget(mentorAvail);
                        }}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#231B15] px-4 py-1.5 text-xs font-medium text-[#FAF7F2] transition-colors hover:bg-[#3A2E25]"
                      >
                        <CalendarClock className="h-3.5 w-3.5" />
                        Book slot
                      </button>
                    )}
                    {user?.uid !== member.uid && (
                      <button
                        type="button"
                        onClick={() => handleMessageUser(member.uid, member.displayName)}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[#E2D8C8] px-4 py-1.5 text-xs font-medium text-[#231B15] transition-colors hover:bg-[#F3EDE2]"
                      >
                        <MessageSquare className="h-3.5 w-3.5" />
                        Message
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Skill Demo Verification Modal */}
      <SkillDemoVerificationModal
        open={showDemoModal}
        existingVerification={myVerification}
        onClose={() => setShowDemoModal(false)}
      />

      {/* Add Skill Modal */}
      {showAddSkill && (() => {
        const modal = (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Offer a skill"
            onClick={() => setShowAddSkill(false)}
            className="ss-modal-overlay"
          >
          <div
            onClick={(e) => e.stopPropagation()}
            className="lg-modal ss-modal-card max-w-lg rounded-[24px] p-5 sm:p-6"
          >
            <button
              type="button"
              onClick={() => setShowAddSkill(false)}
              aria-label="Close skill dialog"
              className="absolute right-4 top-4 inline-flex h-8 w-8 items-center justify-center rounded-full text-[#5E5044] transition-colors hover:bg-[#F3EDE2] hover:text-[#231B15]"
            >
              <X className="h-4 w-4" />
            </button>
            <div className="pr-10">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--brand-mint-ink)]">
                <Plus className="h-3.5 w-3.5" />
                <span>Verified Listing</span>
              </div>
              <h2 className="mt-1.5 font-serif-display text-xl font-semibold tracking-tight text-[#231B15] sm:text-2xl">
                Offer a skill
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#5E5044]">
                Your demo verification is approved. Listings are reviewed briefly before going live.
              </p>
            </div>
            <form onSubmit={handleAddSkill} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#5E5044]">Skill Title</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. Portfolio Critique & Layout Coaching"
                  className="mt-1 w-full rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] px-3.5 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#5E5044]">Category</label>
                  <select
                    value={newCat}
                    onChange={(e) => setNewCat(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-sm"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.name}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5E5044]">Proficiency</label>
                  <select
                    value={newLevel}
                    onChange={(e) => setNewLevel(e.target.value as SkillLevel)}
                    className="mt-1 w-full rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-sm"
                  >
                    <option value="Beginner">Beginner</option>
                    <option value="Intermediate">Intermediate</option>
                    <option value="Advanced">Advanced</option>
                    <option value="Master">Master</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5E5044]">Description &amp; What You Want to Trade</label>
                <textarea
                  required
                  minLength={5}
                  maxLength={800}
                  rows={3}
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Describe how you teach and what skills you'd enjoy learning in return."
                  className="mt-1 w-full rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] px-3.5 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddSkill(false)}
                  className="rounded-full border border-[#E2D8C8] px-4 py-2 text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingSkill}
                  className="rounded-full bg-[#231B15] px-5 py-2 text-xs font-medium text-white disabled:opacity-50"
                >
                  {submittingSkill ? 'Submitting...' : 'Submit Skill'}
                </button>
              </div>
            </form>
          </div>
        </div>
        );
        return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
      })()}

      {/* Propose Swap Modal */}
      {swapTarget && (() => {
        const modal = (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Propose free swap"
            onClick={() => setSwapTarget(null)}
            className="ss-modal-overlay"
          >
          <div
            onClick={(e) => e.stopPropagation()}
            className="lg-modal ss-modal-card max-w-md rounded-[24px] p-5 sm:p-6"
          >
            <button
              type="button"
              onClick={() => setSwapTarget(null)}
              aria-label="Close swap dialog"
              className="absolute right-4 top-4 inline-flex h-8 w-8 items-center justify-center rounded-full text-[#5E5044] transition-colors hover:bg-[#F3EDE2] hover:text-[#231B15]"
            >
              <X className="h-4 w-4" />
            </button>
            <div className="pr-10">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--brand-mint-ink)]">
                <Repeat className="h-3.5 w-3.5" />
                <span>Direct Skill Exchange</span>
              </div>
              <h2 className="mt-1.5 font-serif-display text-xl font-semibold tracking-tight text-[#231B15] sm:text-2xl">
                Propose free swap
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#5E5044]">
                Requesting <span className="font-semibold text-[#231B15]">{swapTarget.skill}</span> from {swapTarget.name}. This sends directly into Messages where you can chat and schedule lessons.
              </p>
            </div>
            <form onSubmit={handleSendSwap} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#5E5044]">Skill You Offer in Exchange</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={offeredSkill}
                  onChange={(e) => setOfferedSkill(e.target.value)}
                  placeholder="e.g. React Architecture or Conversational Spanish"
                  className="mt-1 w-full rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5E5044]">Note / Proposed Schedule</label>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={swapNote}
                  onChange={(e) => setSwapNote(e.target.value)}
                  placeholder="Share your availability or learning goal..."
                  className="mt-1 w-full rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] px-3.5 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSwapTarget(null)}
                  className="rounded-full border border-[#E2D8C8] px-4 py-2 text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingSwap}
                  className="rounded-full bg-[#231B15] px-5 py-2 text-xs font-medium text-white disabled:opacity-50"
                >
                  {submittingSwap ? 'Sending...' : 'Send in Messages'}
                </button>
              </div>
            </form>
          </div>
        </div>
        );
        return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
      })()}

      {/* Rating Modal */}
      {ratingTarget && (() => {
        const modal = (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Ratings for ${ratingTarget.targetLabel}`}
            onClick={() => setRatingTarget(null)}
            className="ss-modal-overlay"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="lg-modal ss-modal-card max-w-md rounded-[24px] p-5 sm:p-6"
            >
              <button
                type="button"
                onClick={() => setRatingTarget(null)}
                aria-label="Close rating dialog"
                className="absolute right-4 top-4 inline-flex h-8 w-8 items-center justify-center rounded-full text-[#5E5044] transition-colors hover:bg-[#F3EDE2] hover:text-[#231B15]"
              >
                <X className="h-4 w-4" />
              </button>
              <div className="pr-8">
                <RateTargetPanel
                targetType={ratingTarget.targetType}
                targetId={ratingTarget.targetId}
                targetOwnerId={ratingTarget.targetOwnerId}
                targetLabel={ratingTarget.targetLabel}
                onUpdated={(summary) => {
                  setRatingSummaries((prev) => {
                    const next = new Map(prev);
                    next.set(makeRatingTargetKey(ratingTarget.targetType, ratingTarget.targetId), summary);
                    return next;
                  });
                }}
              />
              </div>
            </div>
          </div>
        );
        return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
      })()}

      {/* Mentor Availability Editor Modal */}
      <MentorAvailabilityEditorModal
        open={showMyAvailability}
        onClose={() => setShowMyAvailability(false)}
        onOpenConversation={onOpenConversation}
        onSaved={(saved) => {
          setAvailabilityMap((prev) => {
            const next = new Map(prev);
            if (saved.enabled && saved.slots.length > 0) {
              next.set(saved.userId, saved);
            } else {
              next.delete(saved.userId);
            }
            return next;
          });
        }}
      />

      {/* Book Mentor Slot Modal */}
      <BookMentorSlotModal
        availability={bookingTarget}
        onClose={() => setBookingTarget(null)}
        onBooked={onOpenConversation}
        onOpenAuth={onOpenAuth}
      />

      {/* Discord-style Member Profile Modal with Entrance Animation */}
      {viewedMember && (() => {
        const badge = resolveMemberBadgeState(badgesMap.get(viewedMember.uid));
        const memberRating = ratingSummaries.get(makeRatingTargetKey('user', viewedMember.uid)) || null;
        const animDef = getProfileAnimationDef(viewedMember.profileAnimation);
        const isOwnCard = user?.uid === viewedMember.uid;
        const modal = (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${viewedMember.displayName} profile`}
            onClick={() => setViewedMember(null)}
            className="ss-modal-overlay"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="ss-modal-card relative max-w-md overflow-hidden rounded-[24px] p-0 shadow-2xl"
            >
              {/* Banner + Animation Stage */}
              <div
                className="relative h-28 w-full overflow-hidden"
                style={{
                  background:
                    animDef.id !== 'none'
                      ? animDef.swatchGradient
                      : 'linear-gradient(135deg, var(--brand-pine) 0%, #0A1F1B 100%)',
                }}
              >
                {animDef.id !== 'none' && (
                  <ProfileAnimationOverlay
                    animationId={animDef.id}
                    playKey={memberAnimKey}
                    mode="card"
                    loop={true}
                    forcePlay={true}
                  />
                )}
                <button
                  type="button"
                  onClick={() => setViewedMember(null)}
                  aria-label="Close profile"
                  className="absolute right-3 top-3 inline-flex h-8 w-8 items-center justify-center rounded-full bg-black/45 text-white transition-colors hover:bg-black/65"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Body */}
              <div className="relative px-6 pb-6 pt-0">
                <div className="-mt-10 flex items-end justify-between gap-3">
                  <ProfileAvatarEffect
                    animationId={animDef.id}
                    playKey={memberAnimKey}
                    size={76}
                    className="shrink-0"
                  >
                    <MemberAvatar
                      name={viewedMember.displayName}
                      seed={viewedMember.uid}
                      src={viewedMember.avatarUrl}
                      size={76}
                      interactive={false}
                      className="shrink-0 ring-4 ring-[var(--lg-surface-elevated)]"
                    />
                  </ProfileAvatarEffect>
                  {animDef.id !== 'none' && (
                    <button
                      type="button"
                      onClick={() => setMemberAnimKey((k) => k + 1)}
                      className="inline-flex items-center gap-1 rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-3 py-1 text-[11px] font-medium text-[var(--text-espresso)] hover:bg-[var(--lg-surface-hover)]"
                    >
                      <Sparkles className="h-3 w-3 text-[var(--brand-mint-ink)]" />
                      Replay {animDef.name}
                    </button>
                  )}
                </div>

                <div className="mt-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className="text-xl font-semibold tracking-tight text-[var(--text-espresso)]">
                      {viewedMember.displayName}
                    </h3>
                    <MemberNameBadges roleBadge={badge.roleBadge} isVerified={badge.isVerified} />
                    <StarRatingBadge summary={memberRating} />
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                    @{viewedMember.username}
                    {viewedMember.location ? ` · ${viewedMember.location}` : ''}
                    {` · ${viewedMember.league}`}
                  </p>
                  <MemberRoleBioTags
                    roleBadge={badge.roleBadge}
                    isVerified={badge.isVerified}
                    className="mt-2"
                  />
                  {viewedMember.bio && (
                    <p className="mt-3 text-sm leading-relaxed text-[var(--text-umber)]">
                      {viewedMember.bio}
                    </p>
                  )}
                </div>

                <div className="mt-5 grid grid-cols-2 gap-3 border-y border-[var(--lg-border)] py-4 text-xs">
                  <div>
                    <span className="font-semibold text-[var(--brand-mint-ink)]">Teaches</span>
                    <p className="mt-1 font-medium text-[var(--text-espresso)]">
                      {viewedMember.skillsOffered.length > 0
                        ? viewedMember.skillsOffered.join(', ')
                        : 'Exploring offerings'}
                    </p>
                  </div>
                  <div>
                    <span className="font-semibold text-[var(--brand-coral-ink)]">Wants</span>
                    <p className="mt-1 font-medium text-[var(--text-umber)]">
                      {viewedMember.skillsWanted.length > 0
                        ? viewedMember.skillsWanted.join(', ')
                        : 'Open to ideas'}
                    </p>
                  </div>
                </div>

                {!isOwnCard && !viewedMember.uid.startsWith('showcase-') && (
                  <div className="mt-5 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const target = viewedMember;
                        setViewedMember(null);
                        void handleMessageUser(target.uid, target.displayName);
                      }}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full border border-[var(--lg-border)] py-2 text-xs font-medium text-[var(--text-espresso)] hover:bg-[var(--lg-surface-hover)]"
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      Message
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const target = viewedMember;
                        setViewedMember(null);
                        setSwapTarget({
                          uid: target.uid,
                          name: target.displayName,
                          skill: target.skillsOffered[0] || '',
                        });
                      }}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--lg-cta-bg)] py-2 text-xs font-semibold text-[var(--lg-cta-text)] hover:bg-[var(--lg-cta-hover)]"
                    >
                      <Repeat className="h-3.5 w-3.5" />
                      Request Swap
                    </button>
                  </div>
                )}
              </div>

              {animDef.id !== 'none' && (
                <ProfileAnimationOverlay
                  animationId={animDef.id}
                  playKey={memberAnimKey}
                  mode="viewport"
                  forcePlay={memberAnimKey > 1}
                />
              )}
            </div>
          </div>
        );
        return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
      })()}
    </div>
  );
}
