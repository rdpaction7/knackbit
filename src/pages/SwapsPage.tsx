import React, { useEffect, useState } from 'react';
import { ArrowLeftRight, Check, MessageSquare, Star, X } from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import { useToast } from '@/src/components/ui/Toast';
import { MemberAvatar } from '@/src/components/ui/MemberAvatar';
import {
  MemberNameBadges,
  resolveMemberBadgeState,
} from '@/src/components/ui/MemberBadges';
import { RateTargetPanel, StarRatingBadge } from '@/src/components/ratings/StarRating';
import { buildRatingSummaryMap, makeRatingTargetKey } from '@/src/lib/ratingsAndQuota';
import {
  getOrCreateConversation,
  listPublicRatings,
  listUserSwaps,
  listVerifiedMemberBadges,
  updateSwapStatus,
} from '@/src/services/firestoreService';
import type { RatingSummary, SwapRequest, SwapStatus, VerifiedMember } from '@/src/types';

interface SwapsPageProps {
  onOpenAuth: () => void;
  onOpenConversation: (convId: string) => void;
}

export function SwapsPage({ onOpenAuth, onOpenConversation }: SwapsPageProps) {
  const { user, profile, isDemo } = useAuth();
  const { showToast } = useToast();

  const [swaps, setSwaps] = useState<SwapRequest[]>([]);
  const [badgesMap, setBadgesMap] = useState<Map<string, VerifiedMember>>(new Map());
  const [ratingSummaries, setRatingSummaries] = useState<Map<string, RatingSummary>>(new Map());
  const [ratingSwapId, setRatingSwapId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'incoming' | 'outgoing'>('all');

  const loadSwaps = async () => {
    if (!user) {
      setSwaps([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [list, badges, ratings] = await Promise.all([
        listUserSwaps(user.uid),
        listVerifiedMemberBadges(),
        listPublicRatings(),
      ]);
      setSwaps(list);
      setBadgesMap(badges);
      setRatingSummaries(buildRatingSummaryMap(ratings));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load swap requests.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSwaps();
  }, [user?.uid]);

  const handleAction = async (swapId: string, nextStatus: SwapStatus) => {
    try {
      await updateSwapStatus(swapId, nextStatus);
      showToast(`Swap marked as ${nextStatus}.`, 'success');
      await loadSwaps();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update swap status.', 'error');
    }
  };

  const handleOpenChat = async (swap: SwapRequest) => {
    if (!user) return;
    const otherUid = swap.fromUserId === user.uid ? swap.toUserId : swap.fromUserId;
    const otherName = swap.fromUserId === user.uid ? swap.toUserName : swap.fromUserName;
    try {
      const conv = await getOrCreateConversation({
        myUid: user.uid,
        myName: profile?.displayName || user.displayName || 'Member',
        otherUid,
        otherName,
      });
      onOpenConversation(conv.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to open chat.', 'error');
    }
  };

  if (!user || isDemo) {
    return (
      <div className="mx-auto w-full max-w-4xl min-w-0 px-4 py-16 pb-24 text-center sm:px-6 sm:py-24 sm:pb-16">
        <h1 className="text-4xl font-semibold tracking-[-0.03em] text-[#231B15] sm:text-5xl">
          Direct Skill Swaps
        </h1>
        <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-[#5E5044]">
          Sign in with your SkillSwap account to send, accept, and coordinate direct peer exchanges at 0 SkillCoins.
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="mt-7 rounded-full bg-[#231B15] px-7 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90"
        >
          Sign In to Manage Swaps
        </button>
      </div>
    );
  }

  const visibleSwaps = swaps.filter((s) => {
    if (filter === 'incoming') return s.toUserId === user.uid;
    if (filter === 'outgoing') return s.fromUserId === user.uid;
    return true;
  });

  return (
    <div className="mx-auto w-full max-w-5xl min-w-0 px-4 py-10 pb-28 sm:px-6 sm:py-14 sm:pb-20 lg:px-8">
      <header className="flex flex-col justify-between gap-6 border-b border-[#E2D8C8] pb-0 sm:flex-row sm:items-end">
        <div className="pb-6">
          <h1 className="text-4xl font-semibold tracking-[-0.035em] text-[#231B15] sm:text-5xl">
            Swaps
          </h1>
          <p className="mt-2 text-sm text-[#5E5044]">
            Direct peer-to-peer skill exchanges. Zero fees, zero SkillCoins.
          </p>
        </div>

        <nav aria-label="Filter swap requests" className="flex gap-6">
          {(['all', 'incoming', 'outgoing'] as const).map((f) => {
            const active = filter === f;
            return (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`relative pb-4 text-sm font-medium capitalize transition-colors ${
                  active ? 'text-[#231B15]' : 'text-[#847566] hover:text-[#231B15]'
                }`}
              >
                {f}
                {active && (
                  <span className="absolute bottom-0 left-0 right-0 h-[2.5px] rounded-full bg-[#00D68F]" />
                )}
              </button>
            );
          })}
        </nav>
      </header>

      {loading ? (
        <div className="divide-y divide-[#E2D8C8]/70">
          {[1, 2, 3].map((n) => (
            <div key={n} className="flex items-center gap-4 py-6">
              <div className="h-11 w-11 animate-pulse rounded-full bg-[#F3EDE2]" />
              <div className="flex-1 space-y-2">
                <div className="h-3 w-32 animate-pulse rounded bg-[#F3EDE2]" />
                <div className="h-5 w-64 animate-pulse rounded bg-[#EAE1D2]" />
              </div>
            </div>
          ))}
        </div>
      ) : visibleSwaps.length === 0 ? (
        <div className="py-20 text-center">
          <ArrowLeftRight className="mx-auto h-7 w-7 text-[#847566]" />
          <p className="mt-3 text-lg font-semibold tracking-[-0.02em] text-[#231B15]">
            No swap requests yet
          </p>
          <p className="mt-1.5 text-sm text-[#5E5044]">
            Visit Discover to propose a free skill exchange with any verified member.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[#E2D8C8]">
          {visibleSwaps.map((swap) => {
            const incoming = swap.toUserId === user.uid;
            const counterpartUid = incoming ? swap.fromUserId : swap.toUserId;
            const counterpart = incoming ? swap.fromUserName : swap.toUserName;
            const badge = resolveMemberBadgeState(badgesMap.get(counterpartUid));
            const swapRating = ratingSummaries.get(makeRatingTargetKey('swap', swap.id)) || null;
            const isRatingOpen = ratingSwapId === swap.id;
            return (
              <article key={swap.id} className="py-7">
                <div className="flex flex-col justify-between gap-5 md:flex-row md:items-center">
                  <div className="flex min-w-0 items-start gap-4">
                    <MemberAvatar
                      name={counterpart}
                      seed={counterpartUid}
                      size={44}
                      interactive={false}
                      className="mt-0.5 shrink-0 ring-1 ring-[#E2D8C8]"
                    />
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#847566]">
                        <span>{incoming ? 'From' : 'To'} {counterpart}</span>
                        <MemberNameBadges
                          roleBadge={badge.roleBadge}
                          isVerified={badge.isVerified}
                        />
                        <span aria-hidden="true"> · </span>
                        <span
                          className={`font-semibold capitalize ${
                            swap.status === 'accepted' || swap.status === 'completed'
                              ? 'text-[#4E5D42]'
                              : swap.status === 'rejected' || swap.status === 'cancelled'
                              ? 'text-[#A1452C]'
                              : 'text-[#8C6239]'
                          }`}
                        >
                          {swap.status}
                        </span>
                        <StarRatingBadge summary={swapRating} />
                      </div>
                      <h2 className="font-brand-display text-lg font-bold tracking-[-0.02em] text-[#231B15]">
                        <span className="text-[var(--brand-mint-ink)]">{swap.offeredSkill}</span>
                        <span className="mx-2 font-normal text-[#847566]">↔</span>
                        <span className="text-[var(--brand-coral-ink)]">{swap.requestedSkill}</span>
                      </h2>
                      {swap.note && <p className="text-sm leading-relaxed text-[#5E5044]">{swap.note}</p>}
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2 pl-[60px] md:pl-0">
                    <button
                      type="button"
                      onClick={() => void handleOpenChat(swap)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[#E2D8C8] px-4 py-1.5 text-xs font-medium text-[#231B15] transition-colors hover:bg-[#F3EDE2]"
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      {swap.status === 'accepted' ? 'Swap in Messages' : 'Message'}
                    </button>

                    {(swap.status === 'accepted' || swap.status === 'completed') && (
                      <button
                        type="button"
                        onClick={() => setRatingSwapId(isRatingOpen ? null : swap.id)}
                        className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-4 py-1.5 text-xs font-medium transition-colors ${
                          isRatingOpen
                            ? 'border-amber-500/45 bg-amber-500/14 text-[#231B15]'
                            : 'border-[#E2D8C8] text-[#231B15] hover:bg-[#F3EDE2]'
                        }`}
                      >
                        <Star className="ss-star-color h-3.5 w-3.5" />
                        {isRatingOpen ? 'Hide Rating' : 'Rate'}
                      </button>
                    )}

                    {incoming && swap.status === 'pending' && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleAction(swap.id, 'accepted')}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-[#4E5D42] px-4 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Accept
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleAction(swap.id, 'rejected')}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-full border border-[#C86D51]/45 px-4 py-1.5 text-xs font-medium text-[#A1452C] transition-colors hover:bg-[#FDF3EF]"
                        >
                          <X className="h-3.5 w-3.5" />
                          Decline
                        </button>
                      </>
                    )}

                    {!incoming && swap.status === 'pending' && (
                      <button
                        type="button"
                        onClick={() => void handleAction(swap.id, 'cancelled')}
                        className="min-h-[36px] rounded-full border border-[#E2D8C8] px-4 py-1.5 text-xs font-medium text-[#5E5044] hover:bg-[#F3EDE2]"
                      >
                        Cancel
                      </button>
                    )}

                    {swap.status === 'accepted' && (
                      <button
                        type="button"
                        onClick={() => void handleAction(swap.id, 'completed')}
                        className="min-h-[36px] rounded-full bg-[#231B15] px-4 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90"
                      >
                        Mark Completed
                      </button>
                    )}
                  </div>
                </div>

                {isRatingOpen && (
                  <div className="mt-5 rounded-2xl border border-[#E2D8C8] bg-[#F3EDE2]/45 p-4 sm:p-5 md:ml-[60px]">
                    <RateTargetPanel
                      targetType="swap"
                      targetId={swap.id}
                      targetOwnerId={counterpartUid}
                      targetLabel={`${counterpart}'s swap`}
                      compact
                      onUpdated={(summary) => {
                        setRatingSummaries((prev) => {
                          const next = new Map(prev);
                          next.set(makeRatingTargetKey('swap', swap.id), summary);
                          return next;
                        });
                      }}
                    />
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

