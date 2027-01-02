import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  Clock,
  Coins,
  MessageSquare,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import { useToast } from '@/src/components/ui/Toast';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { MemberAvatar } from '@/src/components/ui/MemberAvatar';
import { useBodyScrollLock } from '@/src/hooks/useBodyScrollLock';
import { DEFAULT_CATEGORIES } from '@/src/lib/constants';
import {
  acceptBountyClaim,
  cancelBounty,
  completeAndPayBounty,
  createBounty,
  deleteBounty,
  getMyBountyClaim,
  listBounties,
  listBountyClaims,
  submitBountyClaim,
} from '@/src/services/communityService';
import type { BountyClaim, SkillBounty } from '@/src/types';

interface BountiesPanelProps {
  onOpenAuth: () => void;
  onOpenConversation: (convId: string) => void;
}

type BountyFilter = 'all' | 'open' | 'in_progress' | 'completed' | 'mine';

const STATUS_LABEL: Record<SkillBounty['status'], string> = {
  open: 'Open',
  in_progress: 'In progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export function BountiesPanel({ onOpenAuth, onOpenConversation }: BountiesPanelProps) {
  const { user, profile, wallet, isDemo, isAdmin, refreshUserData } = useAuth();
  const { showToast } = useToast();

  const [bounties, setBounties] = useState<SkillBounty[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<BountyFilter>('all');
  const [search, setSearch] = useState('');

  // Create modal
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState(DEFAULT_CATEGORIES[0].name);
  const [rewardCoins, setRewardCoins] = useState('5');
  const [durationMinutes, setDurationMinutes] = useState('30');
  const [creating, setCreating] = useState(false);

  // Claim / Pitch modal
  const [claimTarget, setClaimTarget] = useState<SkillBounty | null>(null);
  const [pitch, setPitch] = useState('');
  const [proposedEta, setProposedEta] = useState('');
  const [submittingClaim, setSubmittingClaim] = useState(false);

  // Review Claims modal (for bounty author)
  const [reviewTarget, setReviewTarget] = useState<SkillBounty | null>(null);
  const [claims, setClaims] = useState<BountyClaim[]>([]);
  const [loadingClaims, setLoadingClaims] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmCompleteTarget, setConfirmCompleteTarget] = useState<SkillBounty | null>(null);

  // My submitted claim map (bountyId -> true)
  const [myClaimMap, setMyClaimMap] = useState<Record<string, boolean>>({});

  useBodyScrollLock(Boolean(showCreate || claimTarget || reviewTarget), () => {
    if (reviewTarget) setReviewTarget(null);
    else if (claimTarget) setClaimTarget(null);
    else if (showCreate) setShowCreate(false);
  });

  const loadBounties = async () => {
    setLoading(true);
    try {
      const list = await listBounties(user?.uid);
      setBounties(list);
      if (user && !isDemo) {
        const checks = await Promise.all(
          list
            .filter((b) => b.authorId !== user.uid && b.status === 'open')
            .slice(0, 20)
            .map(async (b) => {
              const c = await getMyBountyClaim(b.id, user.uid);
              return [b.id, Boolean(c)] as const;
            })
        );
        const nextMap: Record<string, boolean> = {};
        checks.forEach(([id, has]) => {
          nextMap[id] = has;
        });
        setMyClaimMap(nextMap);
      } else {
        setMyClaimMap({});
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load skill bounties.', 'error');
      setBounties([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadBounties();
  }, [user?.uid, isDemo]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bounties.filter((b) => {
      if (filter === 'open' && b.status !== 'open') return false;
      if (filter === 'in_progress' && b.status !== 'in_progress') return false;
      if (filter === 'completed' && b.status !== 'completed') return false;
      if (filter === 'mine' && b.authorId !== user?.uid && b.claimedById !== user?.uid) return false;
      if (!q) return true;
      return (
        b.title.toLowerCase().includes(q) ||
        b.description.toLowerCase().includes(q) ||
        b.category.toLowerCase().includes(q) ||
        b.authorName.toLowerCase().includes(q)
      );
    });
  }, [bounties, filter, search, user?.uid]);

  const stats = useMemo(() => {
    const open = bounties.filter((b) => b.status === 'open').length;
    const totalPool = bounties
      .filter((b) => b.status === 'open')
      .reduce((acc, b) => acc + (b.rewardCoins || 0), 0);
    const completed = bounties.filter((b) => b.status === 'completed').length;
    return { open, totalPool, completed };
  }, [bounties]);

  const handleOpenCreate = () => {
    if (!user || isDemo) {
      onOpenAuth();
      return;
    }
    setShowCreate(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || isDemo) {
      onOpenAuth();
      return;
    }
    setCreating(true);
    try {
      const coins = Math.max(0, Math.min(100, Math.round(Number(rewardCoins) || 0)));
      await createBounty({
        authorId: user.uid,
        authorName: profile?.displayName || user.displayName || 'Member',
        authorAvatarUrl: profile?.avatarUrl || '',
        title,
        description,
        category,
        rewardCoins: coins,
        durationMinutes: Math.max(15, Math.min(180, Math.round(Number(durationMinutes) || 30))),
      });
      showToast('Skill bounty posted to the board.', 'success');
      setTitle('');
      setDescription('');
      setRewardCoins('5');
      setDurationMinutes('30');
      setShowCreate(false);
      await loadBounties();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to post bounty.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleOpenClaim = (bounty: SkillBounty) => {
    if (!user || isDemo) {
      onOpenAuth();
      return;
    }
    setClaimTarget(bounty);
    setPitch('');
    setProposedEta('');
  };

  const handleSubmitClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || isDemo || !claimTarget) return;
    setSubmittingClaim(true);
    try {
      await submitBountyClaim({
        bountyId: claimTarget.id,
        claimantId: user.uid,
        claimantName: profile?.displayName || user.displayName || 'Member',
        claimantAvatarUrl: profile?.avatarUrl || '',
        pitch,
        proposedEta,
      });
      showToast('Your offer has been sent to the requester.', 'success');
      setClaimTarget(null);
      await loadBounties();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to submit offer.', 'error');
    } finally {
      setSubmittingClaim(false);
    }
  };

  const handleOpenReview = async (bounty: SkillBounty) => {
    setReviewTarget(bounty);
    setLoadingClaims(true);
    try {
      const list = await listBountyClaims(bounty.id);
      setClaims(list);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load offers.', 'error');
      setClaims([]);
    } finally {
      setLoadingClaims(false);
    }
  };

  const handleAccept = async (bounty: SkillBounty, claim: BountyClaim) => {
    if (!user) return;
    setBusyId(claim.claimantId);
    try {
      const convId = await acceptBountyClaim({
        bounty,
        claim,
        authorName: profile?.displayName || user.displayName || 'Member',
      });
      showToast(
        bounty.rewardCoins > 0
          ? `${claim.claimantName} assigned. Coins are credited only when you tap Complete.`
          : `${claim.claimantName} assigned. Opening Messages.`,
        'success'
      );
      setReviewTarget(null);
      await loadBounties();
      onOpenConversation(convId);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not accept offer.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleComplete = async (bounty: SkillBounty) => {
    if (!user || user.uid !== bounty.authorId) {
      showToast('Only the bounty owner can complete this bounty.', 'error');
      return;
    }
    setBusyId(bounty.id);
    try {
      await completeAndPayBounty(bounty.id, user.uid);
      showToast(
        bounty.rewardCoins > 0
          ? `Bounty completed and ${bounty.rewardCoins} SC credited to ${bounty.claimedByName || 'the mentor'}.`
          : 'Bounty marked complete.',
        'success'
      );
      setConfirmCompleteTarget(null);
      await refreshUserData();
      await loadBounties();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to complete bounty.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleCancel = async (bounty: SkillBounty) => {
    setBusyId(bounty.id);
    try {
      await cancelBounty(bounty.id);
      showToast('Bounty cancelled.', 'info');
      await loadBounties();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to cancel bounty.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (bounty: SkillBounty) => {
    setBusyId(bounty.id);
    try {
      await deleteBounty(bounty.id);
      showToast('Bounty removed.', 'info');
      await loadBounties();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to remove bounty.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section aria-label="Skill bounties board">
      {/* Compact Header & Live Summary */}
      <div className="flex flex-col justify-between gap-6 border-b border-[#E2D8C8] pb-7 md:flex-row md:items-end">
        <div>
          <h2 className="font-brand-display text-2xl font-bold tracking-tight text-[#231B15] sm:text-3xl">
            Request help, reward craft.
          </h2>
          <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-[#5E5044]">
            Post a specific task or tutoring request with a SkillCoin reward or free swap. Mentors send a quick pitch and you coordinate in Messages.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#847566]">
            <span>
              <strong className="font-mono-tabular text-sm font-semibold text-[#231B15]">{stats.open}</strong> open requests
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong className="font-mono-tabular text-sm font-semibold text-[var(--brand-mint-ink)]">{stats.totalPool} SC</strong> open pool
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong className="font-mono-tabular text-sm font-semibold text-[#231B15]">{stats.completed}</strong> solved
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleOpenCreate}
          className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-[#231B15] px-6 py-2 text-xs font-medium text-[#FAF7F2] transition-opacity hover:opacity-90"
        >
          <Plus className="h-3.5 w-3.5" />
          Post a Bounty
        </button>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="mt-6 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-5 overflow-x-auto pb-1 text-xs">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'open', label: 'Open' },
              { id: 'in_progress', label: 'In progress' },
              { id: 'completed', label: 'Completed' },
              ...(user && !isDemo ? [{ id: 'mine', label: 'My bounties' }] : []),
            ] as Array<{ id: BountyFilter; label: string }>
          ).map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`shrink-0 whitespace-nowrap py-1 font-medium transition-colors ${
                  active
                    ? 'text-[#231B15] underline decoration-[#00D68F] decoration-2 underline-offset-[6px]'
                    : 'text-[#847566] hover:text-[#231B15]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="relative w-full md:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#847566]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search bounties"
            aria-label="Search skill bounties"
            className="min-h-[38px] w-full rounded-full border border-[#E2D8C8] bg-[#FAF7F2] py-1.5 pl-9 pr-4 text-sm text-[#231B15] focus:outline-none"
          />
        </div>
      </div>

      {/* Bounty List — Editorial Open Rows */}
      {loading ? (
        <div className="mt-8 space-y-6">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-28 animate-pulse border-t border-[#E2D8C8] pt-6">
              <div className="h-3 w-32 rounded bg-[#F3EDE2]" />
              <div className="mt-3 h-5 w-2/3 rounded bg-[#F3EDE2]" />
              <div className="mt-2 h-3 w-1/2 rounded bg-[#F3EDE2]" />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="mt-12 rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] px-6 py-16 text-center">
          <Coins className="mx-auto h-7 w-7 text-[var(--brand-mint-ink)]" />
          <h3 className="mt-3 text-lg font-semibold text-[#231B15]">No bounties in this view yet.</h3>
          <p className="mx-auto mt-1 max-w-md text-sm text-[#5E5044]">
            Need a code review, language conversation, or portfolio critique? Post the first bounty and invite mentors to help.
          </p>
          <button
            type="button"
            onClick={handleOpenCreate}
            className="mt-5 inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[#231B15] px-5 py-2 text-xs font-medium text-[#FAF7F2] hover:opacity-90"
          >
            <Plus className="h-3.5 w-3.5" />
            Post a Bounty
          </button>
        </div>
      ) : (
        <div className="mt-6 divide-y divide-[#E2D8C8] border-b border-[#E2D8C8]">
          {filtered.map((bounty) => {
            const isAuthor = user?.uid === bounty.authorId;
            const isClaimant = user?.uid === bounty.claimedById;
            const hasApplied = Boolean(myClaimMap[bounty.id]);
            const statusTone =
              bounty.status === 'open'
                ? 'text-[var(--brand-mint-ink)]'
                : bounty.status === 'in_progress'
                  ? 'text-[var(--brand-coral-ink)]'
                  : bounty.status === 'completed'
                    ? 'text-[#4E5D42]'
                    : 'text-[#847566]';

            return (
              <article
                key={bounty.id}
                className="grid grid-cols-1 gap-5 py-7 md:grid-cols-12 md:items-start"
              >
                <div className="min-w-0 md:col-span-8">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#847566]">
                    <span className={`font-semibold ${statusTone}`}>{STATUS_LABEL[bounty.status]}</span>
                    <span aria-hidden="true">·</span>
                    <span>{bounty.category}</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      <span className="font-mono-tabular">{bounty.durationMinutes} min</span>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <Users className="h-3 w-3" />
                      <span className="font-mono-tabular">{bounty.claimsCount}</span> {bounty.claimsCount === 1 ? 'offer' : 'offers'}
                    </span>
                  </div>

                  <h3 className="mt-2 text-lg font-semibold leading-snug tracking-tight text-[#231B15]">
                    {bounty.title}
                  </h3>
                  <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-[#5E5044]">
                    {bounty.description}
                  </p>

                  <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-[#847566]">
                    <span className="inline-flex items-center gap-2">
                      <MemberAvatar
                        name={bounty.authorName}
                        seed={bounty.authorId}
                        src={bounty.authorAvatarUrl}
                        size={24}
                        interactive={false}
                      />
                      <span className="font-medium text-[#231B15]">{bounty.authorName}</span>
                    </span>
                    {bounty.claimedByName && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          Assigned to <strong className="font-medium text-[#231B15]">{bounty.claimedByName}</strong>
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex flex-row items-center justify-between gap-4 md:col-span-4 md:flex-col md:items-end md:justify-start">
                  <div className="text-left md:text-right">
                    <p className="font-mono-tabular text-2xl font-bold tracking-tight text-[#231B15]">
                      {bounty.rewardCoins > 0 ? `${bounty.rewardCoins} SC` : 'Skill Swap'}
                    </p>
                    <p className="text-xs text-[#847566]">
                      {bounty.rewardCoins > 0 ? 'Credited when owner completes' : 'Trade time directly'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    {isAuthor && bounty.status === 'open' && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleOpenReview(bounty)}
                          className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-full bg-[#231B15] px-4 py-1.5 text-xs font-medium text-[#FAF7F2] hover:opacity-90"
                        >
                          <MessageSquare className="h-3.5 w-3.5" />
                          View offers ({bounty.claimsCount})
                        </button>
                        <button
                          type="button"
                          disabled={busyId === bounty.id}
                          onClick={() => void handleCancel(bounty)}
                          className="inline-flex min-h-[38px] items-center whitespace-nowrap rounded-full border border-[#E2D8C8] px-3.5 py-1.5 text-xs font-medium text-[#5E5044] hover:bg-[#F3EDE2] disabled:opacity-50"
                        >
                          Cancel
                        </button>
                      </>
                    )}

                    {isAuthor && bounty.status === 'in_progress' && (
                      <button
                        type="button"
                        disabled={busyId === bounty.id}
                        onClick={() => setConfirmCompleteTarget(bounty)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-full bg-[#231B15] px-4 py-1.5 text-xs font-medium text-[#FAF7F2] hover:opacity-90 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {busyId === bounty.id
                          ? 'Completing...'
                          : bounty.rewardCoins > 0
                            ? `Complete & credit ${bounty.rewardCoins} SC`
                            : 'Complete bounty'}
                      </button>
                    )}

                    {!isAuthor && bounty.status === 'open' && (
                      <button
                        type="button"
                        onClick={() => handleOpenClaim(bounty)}
                        className="inline-flex min-h-[38px] items-center whitespace-nowrap rounded-full bg-[#231B15] px-5 py-1.5 text-xs font-medium text-[#FAF7F2] hover:opacity-90"
                      >
                        {hasApplied ? 'Update offer' : 'Offer to help'}
                      </button>
                    )}

                    {isClaimant && bounty.status === 'in_progress' && (
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--brand-mint-ink)]">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {bounty.rewardCoins > 0
                          ? `Awaiting owner completion · ${bounty.rewardCoins} SC`
                          : 'Awaiting owner completion'}
                      </span>
                    )}

                    {(isAuthor || isAdmin) && (bounty.status === 'cancelled' || bounty.status === 'completed' || isAdmin) && (
                      <button
                        type="button"
                        aria-label={`Remove bounty ${bounty.title}`}
                        disabled={busyId === bounty.id}
                        onClick={() => void handleDelete(bounty)}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#E2D8C8] text-[#A1452C] transition-colors hover:bg-[#FDF3EF] disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Post a Bounty Modal */}
      {showCreate &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Post a skill bounty"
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
              <p className="text-xs font-semibold text-[var(--brand-mint-ink)]">Skill Bounty</p>
              <h3 className="mt-1 font-brand-display text-2xl font-bold text-[#231B15]">
                Post a request
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[#5E5044]">
                Describe the exact help you want. Set a SkillCoin reward (0 for a free trade). Coins only leave your wallet when you mark the session complete.
              </p>

              <form onSubmit={handleCreate} className="mt-5 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#5E5044]">Title</label>
                  <input
                    type="text"
                    required
                    minLength={5}
                    maxLength={120}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Need 45 min help setting up Docker Compose"
                    className="mt-1 w-full rounded-xl border border-[#E2D8C8] px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-1">
                    <label className="block text-xs font-medium text-[#5E5044]">Category</label>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-[#E2D8C8] px-3 py-2.5 text-sm"
                    >
                      {DEFAULT_CATEGORIES.map((c) => (
                        <option key={c.id} value={c.name}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#5E5044]">Reward (SC)</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={rewardCoins}
                      onChange={(e) => setRewardCoins(e.target.value)}
                      className="font-mono-tabular mt-1 w-full rounded-xl border border-[#E2D8C8] px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#5E5044]">Minutes</label>
                    <select
                      value={durationMinutes}
                      onChange={(e) => setDurationMinutes(e.target.value)}
                      className="font-mono-tabular mt-1 w-full rounded-xl border border-[#E2D8C8] px-3 py-2.5 text-sm"
                    >
                      <option value="15">15 min</option>
                      <option value="30">30 min</option>
                      <option value="45">45 min</option>
                      <option value="60">60 min</option>
                      <option value="90">90 min</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5E5044]">Details &amp; goals</label>
                  <textarea
                    required
                    minLength={10}
                    maxLength={1200}
                    rows={4}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Share context, current blockers, and what a great outcome looks like."
                    className="mt-1 w-full rounded-xl border border-[#E2D8C8] px-3.5 py-2.5 text-sm"
                  />
                </div>
                {wallet && Number(rewardCoins) > wallet.balance && (
                  <p className="text-xs text-[var(--brand-coral-ink)]">
                    Note: You currently have {wallet.balance} SC. Earn more before completing this bounty.
                  </p>
                )}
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
                    {creating ? 'Posting...' : 'Post bounty'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* Claim / Pitch Modal */}
      {claimTarget &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Offer to help"
            onClick={() => setClaimTarget(null)}
            className="ss-modal-overlay"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="lg-modal ss-modal-card max-w-md rounded-[24px] p-5 sm:p-6"
            >
              <button
                type="button"
                onClick={() => setClaimTarget(null)}
                aria-label="Close modal"
                className="absolute right-4 top-4 inline-flex h-8 w-8 items-center justify-center rounded-full text-[#5E5044] hover:bg-[#F3EDE2]"
              >
                <X className="h-4 w-4" />
              </button>
              <p className="text-xs font-semibold text-[var(--brand-mint-ink)]">
                {claimTarget.rewardCoins > 0 ? `${claimTarget.rewardCoins} SC reward` : 'Skill swap'}
              </p>
              <h3 className="mt-1 font-brand-display text-xl font-bold text-[#231B15]">
                Offer to help
              </h3>
              <p className="mt-1 text-xs text-[#5E5044]">{claimTarget.title}</p>

              <form onSubmit={handleSubmitClaim} className="mt-5 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#5E5044]">Your pitch</label>
                  <textarea
                    required
                    minLength={5}
                    maxLength={600}
                    rows={3}
                    value={pitch}
                    onChange={(e) => setPitch(e.target.value)}
                    placeholder="Briefly explain your experience and how you'd approach this session."
                    className="mt-1 w-full rounded-xl border border-[#E2D8C8] px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5E5044]">Availability (optional)</label>
                  <input
                    type="text"
                    maxLength={80}
                    value={proposedEta}
                    onChange={(e) => setProposedEta(e.target.value)}
                    placeholder="e.g. Tonight after 6 PM or tomorrow morning"
                    className="mt-1 w-full rounded-xl border border-[#E2D8C8] px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setClaimTarget(null)}
                    className="rounded-full border border-[#E2D8C8] px-4 py-2 text-xs font-medium text-[#5E5044]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submittingClaim}
                    className="rounded-full bg-[#231B15] px-5 py-2 text-xs font-medium text-[#FAF7F2] disabled:opacity-50"
                  >
                    {submittingClaim ? 'Sending...' : 'Send offer'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* Review Offers Modal */}
      {reviewTarget &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Review bounty offers"
            onClick={() => setReviewTarget(null)}
            className="ss-modal-overlay"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="lg-modal ss-modal-card max-w-lg rounded-[24px] p-5 sm:p-6"
            >
              <button
                type="button"
                onClick={() => setReviewTarget(null)}
                aria-label="Close modal"
                className="absolute right-4 top-4 inline-flex h-8 w-8 items-center justify-center rounded-full text-[#5E5044] hover:bg-[#F3EDE2]"
              >
                <X className="h-4 w-4" />
              </button>
              <p className="text-xs font-semibold text-[var(--brand-mint-ink)]">Incoming offers</p>
              <h3 className="mt-1 pr-8 font-brand-display text-xl font-bold text-[#231B15]">
                {reviewTarget.title}
              </h3>

              <div className="mt-5">
                {loadingClaims ? (
                  <p className="py-8 text-center text-sm text-[#847566]">Loading offers...</p>
                ) : claims.length === 0 ? (
                  <p className="py-8 text-center text-sm text-[#847566]">
                    No mentor offers yet. Check back soon.
                  </p>
                ) : (
                  <div className="divide-y divide-[#E2D8C8]">
                    {claims.map((claim) => (
                      <div key={claim.claimantId} className="py-4 first:pt-0 last:pb-0">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-2.5">
                            <MemberAvatar
                              name={claim.claimantName}
                              seed={claim.claimantId}
                              src={claim.claimantAvatarUrl}
                              size={32}
                              interactive={false}
                            />
                            <div>
                              <p className="text-sm font-semibold text-[#231B15]">{claim.claimantName}</p>
                              {claim.proposedEta && (
                                <p className="text-xs text-[#847566]">{claim.proposedEta}</p>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={busyId === claim.claimantId}
                            onClick={() => void handleAccept(reviewTarget, claim)}
                            className="inline-flex min-h-[34px] shrink-0 items-center whitespace-nowrap rounded-full bg-[#231B15] px-4 py-1 text-xs font-medium text-[#FAF7F2] hover:opacity-90 disabled:opacity-50"
                          >
                            {busyId === claim.claimantId ? 'Accepting...' : 'Accept & chat'}
                          </button>
                        </div>
                        <p className="mt-2.5 text-sm leading-relaxed text-[#5E5044]">{claim.pitch}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}

      <ConfirmDialog
        open={Boolean(confirmCompleteTarget)}
        title={
          confirmCompleteTarget && confirmCompleteTarget.rewardCoins > 0
            ? `Complete & credit ${confirmCompleteTarget.rewardCoins} SC?`
            : 'Mark bounty complete?'
        }
        description={
          confirmCompleteTarget
            ? confirmCompleteTarget.rewardCoins > 0
              ? `Credits are only released when you confirm completion. This will immediately transfer ${confirmCompleteTarget.rewardCoins} SC to ${confirmCompleteTarget.claimedByName || 'the assigned mentor'}.`
              : `This will mark "${confirmCompleteTarget.title}" as completed.`
            : ''
        }
        confirmLabel={
          confirmCompleteTarget && confirmCompleteTarget.rewardCoins > 0
            ? `Confirm & credit ${confirmCompleteTarget.rewardCoins} SC`
            : 'Confirm complete'
        }
        busy={Boolean(confirmCompleteTarget && busyId === confirmCompleteTarget.id)}
        onConfirm={() => {
          if (confirmCompleteTarget) void handleComplete(confirmCompleteTarget);
        }}
        onCancel={() => {
          if (!busyId) setConfirmCompleteTarget(null);
        }}
      />
    </section>
  );
}
