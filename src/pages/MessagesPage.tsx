import React, { useEffect, useRef, useState } from 'react';
import {
  Ban,
  CalendarClock,
  Flag,
  Lock,
  Search,
  Send,
  ShieldCheck,
  Star,
} from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import { useToast } from '@/src/components/ui/Toast';
import { MemberAvatar } from '@/src/components/ui/MemberAvatar';
import {
  MemberNameBadges,
  resolveMemberBadgeState,
} from '@/src/components/ui/MemberBadges';
import { ProtectedVideoPlayer } from '@/src/components/ui/ProtectedVideoPlayer';
import { SkillDemoVerificationModal } from '@/src/components/skills/SkillDemoVerificationModal';
import { RateTargetPanel, StarRatingBadge } from '@/src/components/ratings/StarRating';
import { ScheduledLessonsPanel } from '@/src/components/messages/ScheduledLessonsPanel';
import {
  buildRatingSummaryMap,
  computeRemainingSwapSeconds,
  formatSwapQuotaDuration,
  makeRatingTargetKey,
} from '@/src/lib/ratingsAndQuota';
import {
  createSafetyReport,
  listPublicRatings,
  listVerifiedMemberBadges,
  sendMessage,
  subscribeToConversationScheduledLessons,
  subscribeToConversations,
  subscribeToMessages,
  subscribeToMySkillVerification,
  subscribeToTodayVideoQuota,
  toggleBlockConversation,
} from '@/src/services/firestoreService';
import type {
  ChatMessage,
  Conversation,
  RatingSummary,
  ScheduledVideoLesson,
  SkillDemoVerification,
  VerifiedMember,
  VideoSwapQuota,
} from '@/src/types';

interface MessagesPageProps {
  initialConversationId?: string | null;
  onOpenAuth: () => void;
}

export function MessagesPage({ initialConversationId, onOpenAuth }: MessagesPageProps) {
  const { user, profile, isDemo, isAdmin, isOwner } = useAuth();
  const { showToast } = useToast();

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(initialConversationId || null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [scheduledLessons, setScheduledLessons] = useState<ScheduledVideoLesson[]>([]);
  const [badgesMap, setBadgesMap] = useState<Map<string, VerifiedMember>>(new Map());
  const [ratingSummaries, setRatingSummaries] = useState<Map<string, RatingSummary>>(new Map());
  const [myVerification, setMyVerification] = useState<SkillDemoVerification | null>(null);
  const [todayQuota, setTodayQuota] = useState<VideoSwapQuota | null>(null);

  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [mobileShowChat, setMobileShowChat] = useState(Boolean(initialConversationId));
  const [showLessonsPanel, setShowLessonsPanel] = useState(false);
  const [showRatingPanel, setShowRatingPanel] = useState(false);
  const [showDemoModal, setShowDemoModal] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (initialConversationId) {
      setSelectedId(initialConversationId);
      setMobileShowChat(true);
    }
  }, [initialConversationId]);

  useEffect(() => {
    if (!user || isDemo) {
      setConversations([]);
      setMyVerification(null);
      setTodayQuota(null);
      setLoadingThreads(false);
      return;
    }
    setLoadingThreads(true);
    const unsubConvs = subscribeToConversations(
      user.uid,
      (list) => {
        setConversations(list);
        setLoadingThreads(false);
        if (!selectedId && list.length > 0) {
          setSelectedId(list[0].id);
        }
      },
      () => setLoadingThreads(false)
    );
    const unsubVerif = subscribeToMySkillVerification(user.uid, setMyVerification);
    const unsubQuota = subscribeToTodayVideoQuota(user.uid, setTodayQuota);
    void Promise.all([listVerifiedMemberBadges(), listPublicRatings()]).then(([badges, ratings]) => {
      setBadgesMap(badges);
      setRatingSummaries(buildRatingSummaryMap(ratings));
    });

    return () => {
      unsubConvs();
      unsubVerif();
      unsubQuota();
    };
  }, [user?.uid, isDemo]);

  useEffect(() => {
    if (!user || isDemo || !selectedId) {
      setMessages([]);
      setScheduledLessons([]);
      return;
    }
    const unsubMsgs = subscribeToMessages(selectedId, (list) => {
      setMessages(list);
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    });
    const unsubLessons = subscribeToConversationScheduledLessons(
      user.uid,
      selectedId,
      setScheduledLessons
    );
    setShowRatingPanel(false);
    return () => {
      unsubMsgs();
      unsubLessons();
    };
  }, [user?.uid, isDemo, selectedId]);

  if (!user || isDemo) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16 text-center sm:px-6 sm:py-24">
        <h1 className="text-4xl font-semibold tracking-[-0.03em] text-[#231B15] sm:text-5xl">
          Direct Messages
        </h1>
        <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-[#5E5044]">
          Sign in with your SkillSwap account for private, real-time messaging and verified-only scheduled video lessons.
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="mt-7 rounded-full bg-[#231B15] px-7 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90"
        >
          Sign In to Open Messages
        </button>
      </div>
    );
  }

  const activeConv = conversations.find((c) => c.id === selectedId) || null;
  const getOtherInfo = (c: Conversation) => {
    const isA = c.participantA === user.uid;
    return {
      uid: isA ? c.participantB : c.participantA,
      name: isA ? c.participantBName : c.participantAName,
    };
  };

  const selfBadgeState = resolveMemberBadgeState(badgesMap.get(user.uid), {
    isOwner,
    isAdmin,
    isVerified: myVerification?.status === 'approved',
  });
  const selfVerified = selfBadgeState.isVerified;

  const activeOther = activeConv ? getOtherInfo(activeConv) : null;
  const partnerBadgeState = activeOther
    ? resolveMemberBadgeState(badgesMap.get(activeOther.uid))
    : { roleBadge: 'member' as const, isVerified: false };
  const partnerVerified = partnerBadgeState.isVerified;
  const bothVerified = selfVerified && partnerVerified;
  const partnerRatingSummary = activeOther
    ? ratingSummaries.get(makeRatingTargetKey('user', activeOther.uid)) || null
    : null;
  const remainingSwapSec = computeRemainingSwapSeconds(todayQuota);

  const filteredConvs = conversations.filter((c) => {
    const other = getOtherInfo(c);
    return !search.trim() || other.name.toLowerCase().includes(search.trim().toLowerCase());
  });

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConv || !draft.trim() || sending) return;
    if (activeConv.blockedBy) {
      showToast('This conversation is currently blocked.', 'error');
      return;
    }
    const other = getOtherInfo(activeConv);
    setSending(true);
    const textToSend = draft;
    setDraft('');
    try {
      await sendMessage({
        conversationId: activeConv.id,
        senderId: user.uid,
        senderName: profile?.displayName || user.displayName || 'Member',
        recipientId: other.uid,
        text: textToSend,
      });
    } catch (err) {
      setDraft(textToSend);
      showToast(err instanceof Error ? err.message : 'Failed to send message.', 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-0 sm:px-6 lg:px-8">
      <div className="grid h-[calc(100dvh-64px)] min-h-[560px] border-t border-[#E2D8C8] sm:my-6 sm:h-[78dvh] sm:rounded-2xl sm:border md:grid-cols-12">
        {/* Left Clean Inbox Sidebar */}
        <aside
          className={`${
            mobileShowChat && activeConv ? 'hidden md:flex' : 'flex'
          } flex-col border-b border-[#E2D8C8] md:col-span-4 md:border-b-0 md:border-r`}
        >
          <div className="px-5 pb-4 pt-5">
            <div className="flex items-baseline justify-between gap-2">
              <h1 className="text-2xl font-semibold tracking-[-0.03em] text-[#231B15]">Messages</h1>
              <span className="font-mono-tabular text-[11px] font-medium text-[#847566]">
                {formatSwapQuotaDuration(remainingSwapSec)} left
              </span>
            </div>
            <div className="relative mt-4">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#847566]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search threads..."
                className="w-full rounded-full bg-[#F3EDE2] py-2 pl-9 pr-4 text-xs text-[#231B15] placeholder:text-[#847566] focus:outline-none focus:ring-1 focus:ring-[#8C6239]"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-2 pb-4">
            {loadingThreads ? (
              <div className="p-4 text-xs text-[#847566]">Loading conversations...</div>
            ) : filteredConvs.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#5E5044]">
                No conversations yet. Message any creator or mentor from Discover!
              </div>
            ) : (
              filteredConvs.map((conv) => {
                const other = getOtherInfo(conv);
                const selected = conv.id === selectedId;
                const badge = resolveMemberBadgeState(badgesMap.get(other.uid));
                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(conv.id);
                      setMobileShowChat(true);
                    }}
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition-colors ${
                      selected ? 'bg-[#F3EDE2]' : 'hover:bg-[#F3EDE2]/55'
                    }`}
                  >
                    <MemberAvatar
                      name={other.name}
                      seed={other.uid}
                      size={40}
                      interactive={false}
                      className="shrink-0 ring-1 ring-[#E2D8C8]"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 text-sm font-semibold tracking-[-0.01em] text-[#231B15]">
                        <span className="truncate">{other.name}</span>
                        <MemberNameBadges
                          roleBadge={badge.roleBadge}
                          isVerified={badge.isVerified}
                        />
                      </p>
                      <p className="mt-0.5 truncate text-xs text-[#5E5044]">
                        {conv.lastMessage || 'Start your conversation'}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Clean Conversation Stream */}
        <section
          className={`${
            mobileShowChat && activeConv ? 'flex' : 'hidden md:flex'
          } flex-col md:col-span-8`}
        >
          {activeConv && activeOther ? (
            <>
              <div className="flex flex-col gap-2.5 border-b border-[#E2D8C8] px-4 py-3 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex min-w-0 items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setMobileShowChat(false)}
                    className="shrink-0 rounded-full border border-[#E2D8C8] px-3 py-1 text-xs font-medium text-[#5E5044] md:hidden"
                  >
                    Back
                  </button>
                  <MemberAvatar
                    name={activeOther.name}
                    seed={activeOther.uid}
                    size={38}
                    interactive={false}
                    className="shrink-0 ring-1 ring-[#E2D8C8]"
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h2 className="truncate text-sm font-semibold text-[#231B15]">
                        {activeOther.name}
                      </h2>
                      <MemberNameBadges
                        roleBadge={partnerBadgeState.roleBadge}
                        isVerified={partnerBadgeState.isVerified}
                      />
                      <StarRatingBadge summary={partnerRatingSummary} />
                    </div>
                    <p className="mt-0.5 flex items-center gap-1 text-[11px] text-[#847566]">
                      {bothVerified ? (
                        <span className="truncate font-medium text-[var(--brand-mint-ink)]">
                          Verified swap pair · 1–2h/day video lessons unlocked
                        </span>
                      ) : (
                        <>
                          <Lock className="h-3 w-3 shrink-0 text-[#8C6239]" />
                          <span className="truncate">
                            {!selfVerified
                              ? 'Verify your demo to unlock video swaps'
                              : 'Partner not verified for video swaps yet'}
                          </span>
                        </>
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(() => {
                    const upcomingLessons = scheduledLessons.filter((l) => l.status === 'scheduled').length;
                    return (
                      <button
                        type="button"
                        onClick={() => {
                          setShowLessonsPanel((v) => !v);
                          setShowRatingPanel(false);
                        }}
                        className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                          showLessonsPanel
                            ? 'border-[#00D68F]/50 bg-[#00D68F]/14 text-[#231B15]'
                            : 'border-[#E2D8C8] text-[#231B15] hover:bg-[#F3EDE2]'
                        }`}
                      >
                        <CalendarClock className="h-3.5 w-3.5 text-[var(--brand-mint-ink)]" />
                        <span>Lessons</span>
                        {upcomingLessons > 0 && (
                          <span className="font-mono-tabular rounded-full bg-[#00D68F] px-1.5 py-0.5 text-[10px] font-bold leading-none text-[#041B16]">
                            {upcomingLessons}
                          </span>
                        )}
                      </button>
                    );
                  })()}
                  <button
                    type="button"
                    onClick={() => {
                      setShowRatingPanel((v) => !v);
                      setShowLessonsPanel(false);
                    }}
                    className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                      showRatingPanel
                        ? 'border-amber-500/45 bg-amber-500/14 text-[#231B15]'
                        : 'border-[#E2D8C8] text-[#5E5044] hover:bg-[#F3EDE2] hover:text-[#231B15]'
                    }`}
                  >
                    <Star className="ss-star-color h-3.5 w-3.5" />
                    Rate
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const nextBlocked = activeConv.blockedBy === user.uid ? '' : user.uid;
                      await toggleBlockConversation(activeConv.id, nextBlocked);
                      showToast(nextBlocked ? 'Conversation blocked.' : 'Conversation unblocked.', 'info');
                    }}
                    className="inline-flex items-center gap-1 rounded-full border border-[#E2D8C8] px-3 py-1.5 text-xs font-medium text-[#5E5044] hover:bg-[#F3EDE2]"
                  >
                    {activeConv.blockedBy ? <ShieldCheck className="h-3.5 w-3.5" /> : <Ban className="h-3.5 w-3.5" />}
                    {activeConv.blockedBy === user.uid ? 'Unblock' : 'Block'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await createSafetyReport({
                        reporterId: user.uid,
                        targetType: 'message',
                        targetId: activeConv.id,
                        reason: 'Reported direct message conversation',
                        details: `Reported thread with ${activeOther.name}`,
                      });
                      showToast('Conversation reported to moderators.', 'success');
                    }}
                    className="inline-flex items-center gap-1 rounded-full border border-[#E2D8C8] px-3 py-1.5 text-xs font-medium text-[#A1452C] hover:bg-[#FDF3EF]"
                  >
                    <Flag className="h-3.5 w-3.5" />
                    Report
                  </button>
                </div>
              </div>

              {showLessonsPanel && (
                <ScheduledLessonsPanel
                  conversationId={activeConv.id}
                  myUid={user.uid}
                  myName={profile?.displayName || user.displayName || 'Member'}
                  partnerUid={activeOther.uid}
                  partnerName={activeOther.name}
                  bothVerified={bothVerified}
                  selfVerified={selfVerified}
                  partnerVerified={partnerVerified}
                  blocked={Boolean(activeConv.blockedBy)}
                  quota={todayQuota}
                  lessons={scheduledLessons}
                  onOpenVerification={() => setShowDemoModal(true)}
                  onClose={() => setShowLessonsPanel(false)}
                />
              )}

              {showRatingPanel && (
                <div className="border-b border-[#E2D8C8] bg-[#F3EDE2]/45 px-5 py-4">
                  <RateTargetPanel
                    targetType="user"
                    targetId={activeOther.uid}
                    targetOwnerId={activeOther.uid}
                    targetLabel={activeOther.name}
                    compact
                    onUpdated={(summary) => {
                      setRatingSummaries((prev) => {
                        const next = new Map(prev);
                        next.set(makeRatingTargetKey('user', activeOther.uid), summary);
                        return next;
                      });
                    }}
                  />
                </div>
              )}

              <div className="flex-1 space-y-2.5 overflow-y-auto px-5 py-6">
                {messages.length === 0 ? (
                  <p className="py-14 text-center text-xs text-[#847566]">
                    Send the first message below or open Lessons to schedule a verified video swap.
                  </p>
                ) : (
                  messages.map((m) => {
                    const mine = m.senderId === user.uid;
                    const isVideoSwap = m.kind === 'video_swap' && Boolean(m.videoUrl);
                    return (
                      <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                        <div
                          className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed sm:max-w-[74%] ${
                            isVideoSwap
                              ? mine
                                ? 'border border-[#00D68F]/30 bg-[#231B15] text-[#FAF7F2]'
                                : 'border border-[#E2D8C8] bg-[#FFFDF9] text-[#231B15]'
                              : mine
                              ? 'bg-[#231B15] text-[#FAF7F2]'
                              : 'bg-[#F3EDE2] text-[#231B15]'
                          }`}
                        >
                          {isVideoSwap && m.videoUrl ? (
                            <div className="space-y-2">
                              {m.swapTopic && (
                                <p className="text-xs font-semibold tracking-tight opacity-95">
                                  {m.swapTopic}
                                </p>
                              )}
                              <div className="overflow-hidden rounded-xl border border-white/10">
                                <ProtectedVideoPlayer
                                  src={m.videoUrl}
                                  title={m.swapTopic || m.videoFilename || 'Swap Video'}
                                  compact
                                />
                              </div>
                              <p className="text-xs leading-relaxed opacity-85">{m.text}</p>
                            </div>
                          ) : (
                            m.text
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={bottomRef} />
              </div>

              <form onSubmit={handleSend} className="flex items-center gap-2.5 border-t border-[#E2D8C8] px-4 py-3.5 sm:px-5">
                <input
                  type="text"
                  maxLength={2000}
                  disabled={Boolean(activeConv.blockedBy)}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={activeConv.blockedBy ? 'Conversation is blocked' : 'Message...'}
                  className="min-h-[42px] flex-1 rounded-full bg-[#F3EDE2] px-4 py-2 text-sm text-[#231B15] placeholder:text-[#847566] focus:outline-none focus:ring-1 focus:ring-[#8C6239] disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={sending || !draft.trim() || Boolean(activeConv.blockedBy)}
                  aria-label="Send message"
                  className="inline-flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-full bg-[#231B15] px-5 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-45"
                >
                  <Send className="h-3.5 w-3.5" />
                  Send
                </button>
              </form>
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center p-8 text-center text-sm text-[#847566]">
              Select a conversation to read messages or schedule a verified video lesson.
            </div>
          )}
        </section>
      </div>

      <SkillDemoVerificationModal
        open={showDemoModal}
        existingVerification={myVerification}
        onClose={() => setShowDemoModal(false)}
      />
    </div>
  );
}

