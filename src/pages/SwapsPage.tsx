import React, { useEffect, useState } from 'react';
import { Check, MessageSquare, X } from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import { useToast } from '@/src/components/ui/Toast';
import {
  getOrCreateConversation,
  listUserSwaps,
  updateSwapStatus,
} from '@/src/services/firestoreService';
import type { SwapRequest, SwapStatus } from '@/src/types';

interface SwapsPageProps {
  onOpenAuth: () => void;
  onOpenConversation: (convId: string) => void;
}

export function SwapsPage({ onOpenAuth, onOpenConversation }: SwapsPageProps) {
  const { user, profile, isDemo } = useAuth();
  const { showToast } = useToast();

  const [swaps, setSwaps] = useState<SwapRequest[]>([]);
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
      const list = await listUserSwaps(user.uid);
      setSwaps(list);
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
      <div className="mx-auto w-full max-w-4xl min-w-0 px-4 py-10 pb-24 text-center sm:px-6 sm:py-14 sm:pb-12">
        <div className="rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] p-10">
          <h1 className="font-serif-display text-3xl font-semibold text-[#231B15]">
            Free Peer Skill Swaps
          </h1>
          <p className="mt-2 text-sm text-[#5E5044]">
            Sign in with your SkillSwap account to send, accept, and coordinate direct skill exchanges at 0 SkillCoins.
          </p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="mt-6 rounded-lg bg-[#231B15] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#3A2E25]"
          >
            Sign In to Manage Swaps
          </button>
        </div>
      </div>
    );
  }

  const visibleSwaps = swaps.filter((s) => {
    if (filter === 'incoming') return s.toUserId === user.uid;
    if (filter === 'outgoing') return s.fromUserId === user.uid;
    return true;
  });

  return (
    <div className="mx-auto w-full max-w-5xl min-w-0 px-4 py-8 pb-24 sm:px-6 sm:pb-12 lg:px-8">
      <div className="flex flex-col justify-between gap-4 border-b border-[#E2D8C8] pb-6 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-serif-display text-3xl font-semibold text-[#231B15]">Skill Swaps</h1>
          <p className="mt-1 text-sm text-[#5E5044]">
            Every skill exchange is completely free (0 SkillCoins).
          </p>
        </div>

        <div className="flex rounded-lg bg-[#F3EDE2] p-1">
          {(['all', 'incoming', 'outgoing'] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                filter === f ? 'bg-[#FFFDF9] text-[#231B15] shadow-xs' : 'text-[#5E5044]'
              }`}
            >
              {f}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="mt-8 space-y-4">
          {[1, 2].map((n) => (
            <div key={n} className="h-28 animate-pulse rounded-xl border border-[#E2D8C8] bg-[#F3EDE2]/60" />
          ))}
        </div>
      ) : visibleSwaps.length === 0 ? (
        <div className="mt-10 rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] p-10 text-center">
          <p className="font-serif-display text-xl text-[#231B15]">No swap requests yet</p>
          <p className="mt-1 text-sm text-[#5E5044]">
            Visit Discover to propose a free skill exchange with any community member.
          </p>
        </div>
      ) : (
        <div className="mt-6 space-y-4">
          {visibleSwaps.map((swap) => {
            const incoming = swap.toUserId === user.uid;
            const counterpart = incoming ? swap.fromUserName : swap.toUserName;
            return (
              <article
                key={swap.id}
                className="flex flex-col justify-between gap-4 rounded-xl border border-[#E2D8C8] bg-[#FFFDF9] p-5 md:flex-row md:items-center"
              >
                <div className="space-y-1">
                  <p className="text-xs text-[#847566]">
                    <span>{incoming ? 'Incoming from' : 'Sent to'} {counterpart}</span>
                    <span aria-hidden="true"> · </span>
                    <span className="font-semibold capitalize text-[#8C6239]">{swap.status}</span>
                  </p>
                  <h2 className="font-serif-display text-lg font-semibold text-[#231B15]">
                    {swap.offeredSkill} ↔ {swap.requestedSkill}
                  </h2>
                  {swap.note && <p className="text-sm text-[#5E5044]">{swap.note}</p>}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleOpenChat(swap)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-1.5 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2]"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    Message Free
                  </button>

                  {incoming && swap.status === 'pending' && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleAction(swap.id, 'accepted')}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#4E5D42] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#3E4B34]"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Accept
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleAction(swap.id, 'rejected')}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#C86D51]/40 px-3 py-1.5 text-xs font-medium text-[#A1452C] hover:bg-[#FDF3EF]"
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
                      className="rounded-lg border border-[#E2D8C8] px-3 py-1.5 text-xs text-[#5E5044] hover:bg-[#F3EDE2]"
                    >
                      Cancel Request
                    </button>
                  )}

                  {swap.status === 'accepted' && (
                    <button
                      type="button"
                      onClick={() => void handleAction(swap.id, 'completed')}
                      className="rounded-lg bg-[#231B15] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#3A2E25]"
                    >
                      Mark Completed
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
