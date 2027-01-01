import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowUp,
  Award,
  Calendar,
  ExternalLink,
  Plus,
  Trophy,
  X,
} from 'lucide-react';
import challengeDeskImg from '@/src/assets/images/weekly_challenge_desk_1798800086220.jpg';
import { useAuth } from '@/src/contexts/AuthContext';
import { useToast } from '@/src/components/ui/Toast';
import { MemberAvatar } from '@/src/components/ui/MemberAvatar';
import { useBodyScrollLock } from '@/src/hooks/useBodyScrollLock';
import { DEFAULT_CATEGORIES } from '@/src/lib/constants';
import {
  createChallenge,
  getMyChallengeVote,
  listChallenges,
  listChallengeSubmissions,
  submitChallengeEntry,
  toggleChallengeVote,
  updateChallengeStatus,
} from '@/src/services/communityService';
import type { ChallengeSubmission, CommunityChallenge } from '@/src/types';

interface ChallengesPanelProps {
  onOpenAuth: () => void;
}

function getIsoOffset(daysFromToday: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysFromToday);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function ChallengesPanel({ onOpenAuth }: ChallengesPanelProps) {
  const { user, profile, isDemo, isAdmin } = useAuth();
  const { showToast } = useToast();

  const [challenges, setChallenges] = useState<CommunityChallenge[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [submissions, setSubmissions] = useState<ChallengeSubmission[]>([]);
  const [myVotedSubId, setMyVotedSubId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingSubs, setLoadingSubs] = useState(false);
  const [votingId, setVotingId] = useState<string | null>(null);

  // Admin create challenge modal
  const [showCreate, setShowCreate] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newPrompt, setNewPrompt] = useState('');
  const [newCat, setNewCat] = useState(DEFAULT_CATEGORIES[0].name);
  const [newReward, setNewReward] = useState('15');
  const [newEndsAt, setNewEndsAt] = useState(() => getIsoOffset(7));
  const [creating, setCreating] = useState(false);

  // Submit entry modal
  const [showSubmit, setShowSubmit] = useState(false);
  const [subTitle, setSubTitle] = useState('');
  const [subDesc, setSubDesc] = useState('');
  const [subLink, setSubLink] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useBodyScrollLock(Boolean(showCreate || showSubmit), () => {
    if (showSubmit) setShowSubmit(false);
    else if (showCreate) setShowCreate(false);
  });

  const activeChallenge = useMemo(
    () => challenges.find((c) => c.id === selectedId) || challenges[0] || null,
    [challenges, selectedId]
  );

  const loadChallenges = async (preferredId?: string) => {
    setLoading(true);
    try {
      const list = await listChallenges();
      setChallenges(list);
      const targetId = preferredId || selectedId || list[0]?.id || null;
      setSelectedId(targetId);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load challenges.', 'error');
      setChallenges([]);
    } finally {
      setLoading(false);
    }
  };

  const loadSubmissions = async (challengeId: string) => {
    setLoadingSubs(true);
    try {
      const [subs, myVote] = await Promise.all([
        listChallengeSubmissions(challengeId),
        user && !isDemo ? getMyChallengeVote(challengeId, user.uid) : Promise.resolve(null),
      ]);
      setSubmissions(subs);
      setMyVotedSubId(myVote?.submissionId || null);
    } catch {
      setSubmissions([]);
      setMyVotedSubId(null);
    } finally {
      setLoadingSubs(false);
    }
  };

  useEffect(() => {
    void loadChallenges();
  }, []);

  useEffect(() => {
    if (activeChallenge?.id) {
      void loadSubmissions(activeChallenge.id);
    } else {
      setSubmissions([]);
      setMyVotedSubId(null);
    }
  }, [activeChallenge?.id, user?.uid, isDemo]);

  const handleCreateChallenge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !isAdmin) return;
    setCreating(true);
    try {
      const created = await createChallenge({
        title: newTitle,
        prompt: newPrompt,
        category: newCat,
        rewardCoins: Number(newReward) || 0,
        startsAt: getIsoOffset(0),
        endsAt: newEndsAt,
        createdBy: user.uid,
        createdByName: profile?.displayName || user.displayName || 'Admin',
      });
      showToast('Weekly challenge launched.', 'success');
      setNewTitle('');
      setNewPrompt('');
      setShowCreate(false);
      await loadChallenges(created.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not launch challenge.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleOpenSubmit = () => {
    if (!user || isDemo) {
      onOpenAuth();
      return;
    }
    const existing = submissions.find((s) => s.authorId === user.uid);
    setSubTitle(existing?.title || '');
    setSubDesc(existing?.description || '');
    setSubLink(existing?.linkUrl || '');
    setShowSubmit(true);
  };

  const handleSubmitEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || isDemo || !activeChallenge) return;
    setSubmitting(true);
    try {
      await submitChallengeEntry({
        challengeId: activeChallenge.id,
        authorId: user.uid,
        authorName: profile?.displayName || user.displayName || 'Member',
        authorAvatarUrl: profile?.avatarUrl || '',
        title: subTitle,
        description: subDesc,
        linkUrl: subLink,
      });
      showToast('Submission published to the showcase.', 'success');
      setShowSubmit(false);
      await loadChallenges(activeChallenge.id);
      await loadSubmissions(activeChallenge.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to submit entry.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVote = async (sub: ChallengeSubmission) => {
    if (!user || isDemo) {
      onOpenAuth();
      return;
    }
    if (!activeChallenge) return;
    setVotingId(sub.id);
    try {
      const outcome = await toggleChallengeVote({
        challengeId: activeChallenge.id,
        submissionId: sub.id,
        voterId: user.uid,
      });
      showToast(outcome === 'voted' ? 'Vote recorded.' : 'Vote removed.', 'success');
      await loadSubmissions(activeChallenge.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to vote.', 'error');
    } finally {
      setVotingId(null);
    }
  };

  const handleCrownWinner = async (sub: ChallengeSubmission) => {
    if (!activeChallenge || !isAdmin) return;
    try {
      await updateChallengeStatus({
        challengeId: activeChallenge.id,
        status: 'completed',
        winnerSubmissionId: sub.id,
        winnerName: sub.authorName,
      });
      showToast(`${sub.authorName} crowned winner.`, 'success');
      await loadChallenges(activeChallenge.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update winner.', 'error');
    }
  };

  const handleStatusChange = async (status: CommunityChallenge['status']) => {
    if (!activeChallenge || !isAdmin) return;
    try {
      await updateChallengeStatus({ challengeId: activeChallenge.id, status });
      showToast(`Challenge moved to ${status}.`, 'success');
      await loadChallenges(activeChallenge.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update challenge.', 'error');
    }
  };

  const hasMyEntry = Boolean(user && submissions.some((s) => s.authorId === user.uid));

  return (
    <section aria-label="Weekly community challenges">
      {/* Header Row */}
      <div className="flex flex-col justify-between gap-4 border-b border-[#E2D8C8] pb-6 md:flex-row md:items-end">
        <div>
          <h2 className="font-brand-display text-2xl font-bold tracking-tight text-[#231B15] sm:text-3xl">
            Weekly studio challenges.
          </h2>
          <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-[#5E5044]">
            Ship a small creative or technical piece every week, vote for peers, and earn SkillCoin recognition.
          </p>
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="inline-flex min-h-[42px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#231B15] px-6 py-2 text-xs font-medium text-[#FAF7F2] hover:opacity-90"
          >
            <Plus className="h-3.5 w-3.5" />
            Launch Challenge
          </button>
        )}
      </div>

      {loading ? (
        <div className="mt-8 h-64 animate-pulse rounded-2xl bg-[#F3EDE2]" />
      ) : !activeChallenge ? (
        <div className="mt-8 grid grid-cols-1 items-stretch overflow-hidden rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] lg:grid-cols-12">
          <div className="relative min-h-[220px] bg-[#F3EDE2] lg:col-span-6">
            <img
              src={challengeDeskImg}
              alt="Minimalist architectural sketchbook and emerald drafting tools"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          </div>
          <div className="flex flex-col justify-center p-8 lg:col-span-6 lg:p-10">
            <p className="text-xs font-semibold text-[var(--brand-mint-ink)]">Coming up</p>
            <h3 className="mt-2 font-brand-display text-2xl font-bold text-[#231B15]">
              Next weekly prompt drops soon.
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-[#5E5044]">
              {isAdmin
                ? 'Launch your first live community challenge so members can submit work and vote right away.'
                : 'Our studio team publishes a fresh creative or engineering prompt each week. Check back shortly.'}
            </p>
            {isAdmin && (
              <div className="mt-6">
                <button
                  type="button"
                  onClick={() => setShowCreate(true)}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-[#231B15] px-6 py-2 text-xs font-medium text-[#FAF7F2] hover:opacity-90"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Create First Challenge
                </button>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="mt-8 space-y-10">
          {/* Challenge Selector Strip (when multiple challenges exist) */}
          {challenges.length > 1 && (
            <div className="flex items-center gap-5 overflow-x-auto pb-1 text-xs">
              {challenges.map((ch) => {
                const active = ch.id === activeChallenge.id;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => setSelectedId(ch.id)}
                    className={`shrink-0 whitespace-nowrap py-1 font-medium transition-colors ${
                      active
                        ? 'text-[#231B15] underline decoration-[#FF5A36] decoration-2 underline-offset-[6px]'
                        : 'text-[#847566] hover:text-[#231B15]'
                    }`}
                  >
                    {ch.title}
                  </button>
                );
              })}
            </div>
          )}

          {/* Featured Challenge Hero Split */}
          <div className="grid grid-cols-1 items-stretch overflow-hidden rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] lg:grid-cols-12">
            <div className="relative min-h-[240px] bg-[#F3EDE2] lg:col-span-5">
              <img
                src={challengeDeskImg}
                alt="Editorial drafting sketchbook for weekly challenge"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            </div>

            <div className="flex flex-col justify-between p-6 sm:p-8 lg:col-span-7">
              <div>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#847566]">
                  <span
                    className={`font-semibold ${
                      activeChallenge.status === 'active'
                        ? 'text-[var(--brand-mint-ink)]'
                        : activeChallenge.status === 'voting'
                          ? 'text-[var(--brand-coral-ink)]'
                          : 'text-[#231B15]'
                    }`}
                  >
                    {activeChallenge.status === 'active'
                      ? 'Open for entries'
                      : activeChallenge.status === 'voting'
                        ? 'Community voting'
                        : 'Completed'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{activeChallenge.category}</span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="h-3 w-3" />
                    Ends <span className="font-mono-tabular">{activeChallenge.endsAt}</span>
                  </span>
                  {activeChallenge.rewardCoins > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular font-semibold text-[#231B15]">
                        {activeChallenge.rewardCoins} SC prize
                      </span>
                    </>
                  )}
                </div>

                <h3 className="mt-3 font-brand-display text-2xl font-bold leading-tight text-[#231B15] sm:text-3xl">
                  {activeChallenge.title}
                </h3>
                <p className="mt-3 text-sm leading-relaxed text-[#5E5044]">
                  {activeChallenge.prompt}
                </p>

                {activeChallenge.winnerName && (
                  <div className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-[var(--brand-mint-ink)]">
                    <Trophy className="h-4 w-4" />
                    Winner: {activeChallenge.winnerName}
                  </div>
                )}
              </div>

              <div className="mt-7 flex flex-wrap items-center gap-3 border-t border-[#E2D8C8] pt-5">
                {activeChallenge.status === 'active' && (
                  <button
                    type="button"
                    onClick={handleOpenSubmit}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[#231B15] px-5 py-2 text-xs font-medium text-[#FAF7F2] hover:opacity-90"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {hasMyEntry ? 'Edit my entry' : 'Submit your entry'}
                  </button>
                )}

                {isAdmin && (
                  <div className="flex flex-wrap items-center gap-2">
                    {activeChallenge.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => void handleStatusChange('voting')}
                        className="rounded-full border border-[#E2D8C8] px-4 py-1.5 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2]"
                      >
                        Move to voting
                      </button>
                    )}
                    {activeChallenge.status === 'voting' && (
                      <button
                        type="button"
                        onClick={() => void handleStatusChange('completed')}
                        className="rounded-full border border-[#E2D8C8] px-4 py-1.5 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2]"
                      >
                        Close challenge
                      </button>
                    )}
                  </div>
                )}

                <span className="ml-auto font-mono-tabular text-xs text-[#847566]">
                  {submissions.length} {submissions.length === 1 ? 'submission' : 'submissions'}
                </span>
              </div>
            </div>
          </div>

          {/* Submissions Showcase */}
          <div>
            <h4 className="font-brand-display text-xl font-bold text-[#231B15]">
              Submissions showcase
            </h4>
            {loadingSubs ? (
              <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="h-36 animate-pulse border-t border-[#E2D8C8] pt-5" />
                ))}
              </div>
            ) : submissions.length === 0 ? (
              <p className="mt-4 border-t border-[#E2D8C8] py-10 text-sm text-[#847566]">
                No entries yet. Be the first to share your take on this prompt.
              </p>
            ) : (
              <div className="mt-6 grid grid-cols-1 gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
                {submissions.map((sub, index) => {
                  const isWinner = activeChallenge.winnerSubmissionId === sub.id;
                  const isMine = user?.uid === sub.authorId;
                  const voted = myVotedSubId === sub.id;
                  return (
                    <article
                      key={sub.id}
                      className="flex flex-col justify-between border-t border-[#E2D8C8] pt-5"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 text-xs text-[#847566]">
                          <span className="font-mono-tabular">
                            {isWinner ? (
                              <span className="inline-flex items-center gap-1 font-semibold text-[var(--brand-mint-ink)]">
                                <Award className="h-3.5 w-3.5" /> Winner
                              </span>
                            ) : (
                              `#${index + 1}`
                            )}
                          </span>
                          {sub.linkUrl && (
                            <a
                              href={sub.linkUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-medium text-[#231B15] hover:underline"
                            >
                              View work <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                        <h5 className="mt-2 text-base font-semibold leading-snug text-[#231B15]">
                          {sub.title}
                        </h5>
                        <p className="mt-1.5 text-sm leading-relaxed text-[#5E5044]">
                          {sub.description}
                        </p>
                      </div>

                      <div className="mt-5 flex items-center justify-between gap-3 pt-2">
                        <span className="inline-flex min-w-0 items-center gap-2 text-xs text-[#5E5044]">
                          <MemberAvatar
                            name={sub.authorName}
                            seed={sub.authorId}
                            src={sub.authorAvatarUrl}
                            size={24}
                            interactive={false}
                          />
                          <span className="truncate font-medium text-[#231B15]">{sub.authorName}</span>
                        </span>

                        <div className="flex shrink-0 items-center gap-1.5">
                          {isAdmin && activeChallenge.status !== 'completed' && (
                            <button
                              type="button"
                              onClick={() => void handleCrownWinner(sub)}
                              title="Crown winner"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#E2D8C8] text-[#8C6239] hover:bg-[#F3EDE2]"
                            >
                              <Trophy className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={votingId === sub.id || isMine || activeChallenge.status === 'completed'}
                            onClick={() => void handleVote(sub)}
                            className={`inline-flex min-h-[32px] items-center gap-1 rounded-full border px-3 py-1 font-mono-tabular text-xs font-semibold transition-colors disabled:opacity-50 ${
                              voted
                                ? 'border-transparent bg-[#231B15] text-[#FAF7F2]'
                                : 'border-[#E2D8C8] text-[#231B15] hover:bg-[#F3EDE2]'
                            }`}
                          >
                            <ArrowUp className="h-3 w-3" />
                            {sub.votesCount || 0}
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Submit Entry Modal */}
      {showSubmit &&
        activeChallenge &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Submit challenge entry"
            onClick={() => setShowSubmit(false)}
            className="ss-modal-overlay"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="lg-modal ss-modal-card max-w-lg rounded-[24px] p-5 sm:p-6"
            >
              <button
                type="button"
                onClick={() => setShowSubmit(false)}
                aria-label="Close modal"
                className="absolute right-4 top-4 inline-flex h-8 w-8 items-center justify-center rounded-full text-[#5E5044] hover:bg-[#F3EDE2]"
              >
                <X className="h-4 w-4" />
              </button>
              <p className="text-xs font-semibold text-[var(--brand-mint-ink)]">Challenge entry</p>
              <h3 className="mt-1 font-brand-display text-2xl font-bold text-[#231B15]">
                {activeChallenge.title}
              </h3>

              <form onSubmit={handleSubmitEntry} className="mt-5 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#5E5044]">Entry title</label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    maxLength={100}
                    value={subTitle}
                    onChange={(e) => setSubTitle(e.target.value)}
                    placeholder="Give your work a crisp title"
                    className="mt-1 w-full rounded-xl border border-[#E2D8C8] px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5E5044]">What you built &amp; learned</label>
                  <textarea
                    required
                    minLength={10}
                    maxLength={1000}
                    rows={4}
                    value={subDesc}
                    onChange={(e) => setSubDesc(e.target.value)}
                    placeholder="Walk through your approach, trade-offs, and key takeaway."
                    className="mt-1 w-full rounded-xl border border-[#E2D8C8] px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5E5044]">Link to demo / work (optional, https://)</label>
                  <input
                    type="url"
                    maxLength={500}
                    value={subLink}
                    onChange={(e) => setSubLink(e.target.value)}
                    placeholder="https://..."
                    className="mt-1 w-full rounded-xl border border-[#E2D8C8] px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowSubmit(false)}
                    className="rounded-full border border-[#E2D8C8] px-4 py-2 text-xs font-medium text-[#5E5044]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="rounded-full bg-[#231B15] px-5 py-2 text-xs font-medium text-[#FAF7F2] disabled:opacity-50"
                  >
                    {submitting ? 'Publishing...' : 'Publish entry'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* Admin Launch Challenge Modal */}
      {showCreate &&
        isAdmin &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Launch weekly challenge"
            onClick={() => setShowCreate(false)}
            className="ss-modal-overlay"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="lg-modal ss-modal-card max-w-lg rounded-[24px] p-5 sm:p-6"
            >
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                aria-label="Close modal"
                className="absolute right-4 top-4 inline-flex h-8 w-8 items-center justify-center rounded-full text-[#5E5044] hover:bg-[#F3EDE2]"
              >
                <X className="h-4 w-4" />
              </button>
              <p className="text-xs font-semibold text-[var(--brand-mint-ink)]">Admin Studio</p>
              <h3 className="mt-1 font-brand-display text-2xl font-bold text-[#231B15]">
                Launch weekly challenge
              </h3>
              <form onSubmit={handleCreateChallenge} className="mt-5 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#5E5044]">Challenge title</label>
                  <input
                    type="text"
                    required
                    minLength={4}
                    maxLength={120}
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="e.g. One-Page Editorial Portfolio Sprint"
                    className="mt-1 w-full rounded-xl border border-[#E2D8C8] px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs font-medium text-[#5E5044]">Category</label>
                    <select
                      value={newCat}
                      onChange={(e) => setNewCat(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-[#E2D8C8] px-3 py-2.5 text-sm"
                    >
                      {DEFAULT_CATEGORIES.map((c) => (
                        <option key={c.id} value={c.name}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#5E5044]">Prize (SC)</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={newReward}
                      onChange={(e) => setNewReward(e.target.value)}
                      className="font-mono-tabular mt-1 w-full rounded-xl border border-[#E2D8C8] px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#5E5044]">Ends on</label>
                    <input
                      type="date"
                      required
                      value={newEndsAt}
                      onChange={(e) => setNewEndsAt(e.target.value)}
                      className="font-mono-tabular mt-1 w-full rounded-xl border border-[#E2D8C8] px-3 py-2.5 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5E5044]">Brief / prompt</label>
                  <textarea
                    required
                    minLength={10}
                    maxLength={1500}
                    rows={4}
                    value={newPrompt}
                    onChange={(e) => setNewPrompt(e.target.value)}
                    placeholder="Clearly explain the prompt, constraints, and what makes a strong entry."
                    className="mt-1 w-full rounded-xl border border-[#E2D8C8] px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowCreate(false)}
                    className="rounded-full border border-[#E2D8C8] px-4 py-2 text-xs font-medium text-[#5E5044]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={creating}
                    className="rounded-full bg-[#231B15] px-5 py-2 text-xs font-medium text-[#FAF7F2] disabled:opacity-50"
                  >
                    {creating ? 'Launching...' : 'Launch challenge'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </section>
  );
}
