import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  CalendarClock,
  Check,
  Clock,
  FileVideo,
  Flag,
  Hash,
  Link2,
  Lock,
  PhoneOff,
  Plus,
  Radio,
  Search,
  Send,
  ShieldCheck,
  Star,
  Video,
} from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import { useToast } from '@/src/components/ui/Toast';
import { MemberAvatar } from '@/src/components/ui/MemberAvatar';
import { TypingIndicator } from '@/src/components/ui/TypingIndicator';
import {
  ReplyComposerBar,
  ReplyQuotePreview,
  SwipeToReplyWrapper,
  type ReplyTarget,
} from '@/src/components/ui/SwipeToReply';
import { useChatTyping } from '@/src/hooks/useChatTyping';
import {
  MemberNameBadges,
  resolveMemberBadgeState,
} from '@/src/components/ui/MemberBadges';
import { ProtectedVideoPlayer } from '@/src/components/ui/ProtectedVideoPlayer';
import { SkillDemoVerificationModal } from '@/src/components/skills/SkillDemoVerificationModal';
import { RateTargetPanel, StarRatingBadge } from '@/src/components/ratings/StarRating';
import { ScheduledLessonsPanel } from '@/src/components/messages/ScheduledLessonsPanel';
import {
  CreateStudyGroupModal,
  JoinViaInviteModal,
  StudyGroupRoom,
} from '@/src/components/community/StudyGroupRoom';
import {
  buildStreamCallEndedMessage,
  buildStreamCallId,
  buildStreamInviteMessage,
  parseStreamCallEndedMessage,
  parseStreamInviteMessage,
  type StreamVideoMode,
} from '@/src/services/streamVideoService';
import {
  buildRatingSummaryMap,
  makeRatingTargetKey,
} from '@/src/lib/ratingsAndQuota';
import {
  getStudyGroupInvite,
  joinStudyGroupViaInvite,
  listStudyGroups,
} from '@/src/services/communityService';
import {
  computeScheduledLessonWindowMs,
  createSafetyReport,
  listPublicRatings,
  listVerifiedMemberBadges,
  respondToScheduledVideoLesson,
  sendMessage,
  subscribeToConversationScheduledLessons,
  subscribeToConversations,
  subscribeToMessages,
  subscribeToMySkillVerification,
  toggleBlockConversation,
} from '@/src/services/firestoreService';
import type {
  ChatMessage,
  Conversation,
  RatingSummary,
  ScheduledVideoLesson,
  SkillDemoVerification,
  StudyGroup,
  StudyGroupInvite,
  VerifiedMember,
} from '@/src/types';

const LiveVideoCallModal = React.lazy(() =>
  import('@/src/components/messages/LiveVideoCallModal').then((m) => ({
    default: m.LiveVideoCallModal,
  }))
);

function formatMessageTime(raw: unknown): string {
  if (!raw) return '';
  let ms: number | null = null;
  if (typeof raw === 'number') ms = raw;
  else if (raw instanceof Date) ms = raw.getTime();
  else if (
    typeof raw === 'object' &&
    raw !== null &&
    'toMillis' in raw &&
    typeof (raw as { toMillis: () => number }).toMillis === 'function'
  ) {
    ms = (raw as { toMillis: () => number }).toMillis();
  } else if (
    typeof raw === 'object' &&
    raw !== null &&
    'seconds' in raw &&
    typeof (raw as { seconds: number }).seconds === 'number'
  ) {
    ms = (raw as { seconds: number }).seconds * 1000;
  }
  if (!ms || Number.isNaN(ms)) return '';
  return new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(ms));
}

function toEpochMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (ts instanceof Date) return ts.getTime();
  if (
    typeof ts === 'object' &&
    ts !== null &&
    'toMillis' in ts &&
    typeof (ts as { toMillis: unknown }).toMillis === 'function'
  ) {
    return (ts as { toMillis: () => number }).toMillis();
  }
  if (
    typeof ts === 'object' &&
    ts !== null &&
    'seconds' in ts &&
    typeof (ts as { seconds: unknown }).seconds === 'number'
  ) {
    return (ts as { seconds: number }).seconds * 1000;
  }
  return 0;
}

type InboxFilter = 'all' | 'direct' | 'groups';
type ActiveTarget =
  | { type: 'dm'; id: string }
  | { type: 'group'; id: string }
  | { type: 'invite'; code: string }
  | null;

interface MessagesPageProps {
  initialConversationId?: string | null;
  initialInviteCode?: string | null;
  onClearInviteCode?: () => void;
  onOpenAuth: () => void;
}

export function MessagesPage({
  initialConversationId,
  initialInviteCode,
  onClearInviteCode,
  onOpenAuth,
}: MessagesPageProps) {
  const { user, profile, isDemo, isAdmin, isOwner } = useAuth();
  const { showToast } = useToast();

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [studyGroups, setStudyGroups] = useState<StudyGroup[]>([]);
  const [inboxFilter, setInboxFilter] = useState<InboxFilter>('all');
  const [activeTarget, setActiveTarget] = useState<ActiveTarget>(() => {
    if (initialInviteCode) return { type: 'invite', code: initialInviteCode };
    if (initialConversationId) return { type: 'dm', id: initialConversationId };
    return null;
  });

  const [invitePreview, setInvitePreview] = useState<StudyGroupInvite | null>(null);
  const [inviteLoading, setInviteLoading] = useState(false);
  const [inviteError, setInviteError] = useState('');
  const [joiningInvite, setJoiningInvite] = useState(false);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const endedCallIds = useMemo(() => {
    const set = new Set<string>();
    for (const msg of messages) {
      const parsed = parseStreamCallEndedMessage(msg.text);
      if (parsed?.callId) {
        set.add(parsed.callId);
      }
    }
    return set;
  }, [messages]);
  const [scheduledLessons, setScheduledLessons] = useState<ScheduledVideoLesson[]>([]);
  const [badgesMap, setBadgesMap] = useState<Map<string, VerifiedMember>>(new Map());
  const [ratingSummaries, setRatingSummaries] = useState<Map<string, RatingSummary>>(new Map());
  const [myVerification, setMyVerification] = useState<SkillDemoVerification | null>(null);

  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [busyInviteId, setBusyInviteId] = useState<string | null>(null);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [loadingGroups, setLoadingGroups] = useState(true);
  const [mobileShowChat, setMobileShowChat] = useState(
    Boolean(initialConversationId || initialInviteCode)
  );
  const [showLessonsPanel, setShowLessonsPanel] = useState(false);
  const [showRatingPanel, setShowRatingPanel] = useState(false);
  const [showDemoModal, setShowDemoModal] = useState(false);
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [showJoinModal, setShowJoinModal] = useState(false);
  const [replyingTo, setReplyingTo] = useState<ReplyTarget | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [activeVideoSession, setActiveVideoSession] = useState<{
    mode: StreamVideoMode;
    role: 'host' | 'viewer';
    callId: string;
  } | null>(null);

  const dmScrollRef = useRef<HTMLDivElement | null>(null);
  const dmComposerRef = useRef<HTMLInputElement | null>(null);

  const jumpToDmMessage = (messageId?: string) => {
    if (!messageId) return;
    const el = document.getElementById(`dm-${messageId}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(messageId);
    window.setTimeout(() => {
      setHighlightedMsgId((prev) => (prev === messageId ? null : prev));
    }, 1600);
  };

  const clearInviteUrlParam = useCallback(() => {
    onClearInviteCode?.();
    if (typeof window !== 'undefined' && window.location.search.includes('invite=')) {
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('invite');
        window.history.replaceState(null, '', url.pathname + url.search + url.hash);
      } catch {
        // ignore restricted history environments
      }
    }
  }, [onClearInviteCode]);

  const refreshStudyGroups = useCallback(
    async (preferredGroupId?: string) => {
      if (!user || isDemo) {
        setStudyGroups([]);
        setLoadingGroups(false);
        return;
      }
      setLoadingGroups(true);
      try {
        const list = await listStudyGroups(user.uid);
        setStudyGroups(list);

        if (preferredGroupId) {
          setActiveTarget({ type: 'group', id: preferredGroupId });
          setMobileShowChat(true);
        } else {
          setActiveTarget((prev) => {
            if (prev) return prev;
            if (list.length > 0) return { type: 'group', id: list[0].id };
            return null;
          });
        }
      } catch (err) {
        showToast(
          err instanceof Error && err.message.startsWith('{')
            ? (() => {
                try {
                  const p = JSON.parse(err.message) as { error?: string; path?: string };
                  return p.error ? (p.path ? `${p.error} (${p.path})` : p.error) : err.message;
                } catch {
                  return err.message;
                }
              })()
            : err instanceof Error
              ? err.message
              : 'Unable to load study groups.',
          'error'
        );
      } finally {
        setLoadingGroups(false);
      }
    },
    [user?.uid, isDemo, showToast]
  );

  useEffect(() => {
    if (initialInviteCode) {
      setActiveTarget({ type: 'invite', code: initialInviteCode });
      setMobileShowChat(true);
    }
  }, [initialInviteCode]);

  useEffect(() => {
    if (initialConversationId) {
      setActiveTarget({ type: 'dm', id: initialConversationId });
      setMobileShowChat(true);
    }
  }, [initialConversationId]);

  useEffect(() => {
    if (!user || isDemo) {
      setConversations([]);
      setStudyGroups([]);
      setMyVerification(null);
      setLoadingThreads(false);
      setLoadingGroups(false);
      return;
    }
    setLoadingThreads(true);
    const unsubConvs = subscribeToConversations(
      user.uid,
      (list) => {
        setConversations(list);
        setLoadingThreads(false);
        setActiveTarget((prev) => {
          if (prev) return prev;
          if (list.length > 0) return { type: 'dm', id: list[0].id };
          return null;
        });
      },
      () => setLoadingThreads(false)
    );
    const unsubVerif = subscribeToMySkillVerification(user.uid, setMyVerification);
    void Promise.all([listVerifiedMemberBadges(), listPublicRatings()]).then(([badges, ratings]) => {
      setBadgesMap(badges);
      setRatingSummaries(buildRatingSummaryMap(ratings));
    });
    void refreshStudyGroups();

    return () => {
      unsubConvs();
      unsubVerif();
    };
  }, [user?.uid, isDemo]);

  // Load invite preview whenever activeTarget is an invite code
  const activeInviteCode = activeTarget?.type === 'invite' ? activeTarget.code : null;
  useEffect(() => {
    if (!user || isDemo || !activeInviteCode) {
      setInvitePreview(null);
      setInviteError('');
      setInviteLoading(false);
      return;
    }
    let cancelled = false;
    setInviteLoading(true);
    setInviteError('');
    setInvitePreview(null);

    void (async () => {
      const invite = await getStudyGroupInvite(activeInviteCode);
      if (cancelled) return;
      if (!invite || !invite.active) {
        setInviteError(
          invite && !invite.active
            ? 'This invite link has been reset or revoked by the circle owner.'
            : 'This invite link is invalid or the circle no longer exists.'
        );
        setInviteLoading(false);
        return;
      }

      const alreadyMember = studyGroups.some((g) => g.id === invite.groupId);
      if (alreadyMember) {
        setInviteLoading(false);
        clearInviteUrlParam();
        setActiveTarget({ type: 'group', id: invite.groupId });
        setMobileShowChat(true);
        return;
      }

      setInvitePreview(invite);
      setInviteLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [user?.uid, isDemo, activeInviteCode, studyGroups, clearInviteUrlParam]);

  const activeDmId = activeTarget?.type === 'dm' ? activeTarget.id : null;
  const activeGroupId = activeTarget?.type === 'group' ? activeTarget.id : null;

  useEffect(() => {
    setReplyingTo(null);
    if (!user || isDemo || !activeDmId) {
      setMessages([]);
      setScheduledLessons([]);
      return;
    }
    const unsubMsgs = subscribeToMessages(activeDmId, (list) => {
      setMessages(list);
      requestAnimationFrame(() => {
        const el = dmScrollRef.current;
        if (el) el.scrollTop = el.scrollHeight;
      });
    });
    const unsubLessons = subscribeToConversationScheduledLessons(
      user.uid,
      activeDmId,
      setScheduledLessons
    );
    setShowRatingPanel(false);
    return () => {
      unsubMsgs();
      unsubLessons();
    };
  }, [user?.uid, isDemo, activeDmId]);

  const activeConvForTyping = activeDmId
    ? conversations.find((c) => c.id === activeDmId) || null
    : null;
  const {
    typingUsers: dmTypingUsers,
    notifyTyping: notifyDmTyping,
    stopTyping: stopDmTyping,
  } = useChatTyping({
    collectionKind: 'conversations',
    targetId: activeDmId,
    enabled: Boolean(user && !isDemo && activeDmId && activeConvForTyping && !activeConvForTyping.blockedBy),
    userId: user?.uid,
    displayName: profile?.displayName || user?.displayName || 'Member',
  });

  const handleAcceptInvite = async () => {
    if (!user || isDemo || !invitePreview) return;
    setJoiningInvite(true);
    try {
      const joinedGroupId = await joinStudyGroupViaInvite({
        invite: invitePreview,
        userId: user.uid,
        displayName: profile?.displayName || user.displayName || 'Member',
        avatarUrl: profile?.avatarUrl || '',
      });
      clearInviteUrlParam();
      setInvitePreview(null);
      await refreshStudyGroups(joinedGroupId);
      showToast(`Joined #${invitePreview.groupName}.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to join this circle.', 'error');
    } finally {
      setJoiningInvite(false);
    }
  };

  if (!user || isDemo) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16 pb-24 text-center sm:px-6 sm:py-24">
        <h1 className="text-4xl font-semibold tracking-[-0.03em] text-[var(--text-espresso)] sm:text-5xl">
          Messages &amp; Study Groups
        </h1>
        <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-[var(--text-umber)]">
          {initialInviteCode
            ? 'You received an invite to a private study group circle. Sign in to accept the invite and join the conversation.'
            : 'Sign in with your SkillSwap account for private direct messages, invite-only study groups, and verified-only scheduled video lessons.'}
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="mt-7 rounded-full bg-[var(--lg-cta-bg)] px-7 py-2.5 text-sm font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)]"
        >
          {initialInviteCode ? 'Sign In to Accept Invite' : 'Sign In to Open Messages'}
        </button>
      </div>
    );
  }

  const activeConv = activeDmId ? conversations.find((c) => c.id === activeDmId) || null : null;
  const activeGroup = activeGroupId ? studyGroups.find((g) => g.id === activeGroupId) || null : null;
  const showingInvite = activeTarget?.type === 'invite';
  const hasActivePane = Boolean(activeConv || activeGroup || showingInvite);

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

  const q = search.trim().toLowerCase();
  const filteredConvs = conversations.filter((c) => {
    if (!q) return true;
    const other = getOtherInfo(c);
    return (
      other.name.toLowerCase().includes(q) ||
      (c.lastMessage || '').toLowerCase().includes(q)
    );
  });
  const filteredGroups = studyGroups.filter((g) => {
    if (!q) return true;
    return (
      g.name.toLowerCase().includes(q) ||
      g.topic.toLowerCase().includes(q) ||
      g.description.toLowerCase().includes(q) ||
      (g.lastMessage || '').toLowerCase().includes(q)
    );
  });

  const showDirectSection = inboxFilter === 'all' || inboxFilter === 'direct';
  const showGroupsSection = inboxFilter === 'all' || inboxFilter === 'groups';

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConv || !draft.trim() || sending) return;
    if (activeConv.blockedBy) {
      showToast('This conversation is currently blocked.', 'error');
      return;
    }
    const other = getOtherInfo(activeConv);
    setSending(true);
    stopDmTyping();
    const textToSend = draft;
    const activeReply = replyingTo;
    setDraft('');
    setReplyingTo(null);
    try {
      await sendMessage({
        conversationId: activeConv.id,
        senderId: user.uid,
        senderName: profile?.displayName || user.displayName || 'Member',
        recipientId: other.uid,
        text: textToSend,
        replyToId: activeReply?.id,
        replyToSender: activeReply?.senderName,
        replyToText: activeReply?.text,
      });
    } catch (err) {
      setDraft(textToSend);
      setReplyingTo(activeReply);
      showToast(err instanceof Error ? err.message : 'Failed to send message.', 'error');
    } finally {
      setSending(false);
    }
  };

  const handleStartVideoSession = async (mode: StreamVideoMode) => {
    if (!activeConv || !activeOther) return;
    if (activeConv.blockedBy) {
      showToast('This conversation is currently blocked.', 'error');
      return;
    }
    const callId = buildStreamCallId(mode, activeConv.id);
    setActiveVideoSession({ mode, role: 'host', callId });
    try {
      await sendMessage({
        conversationId: activeConv.id,
        senderId: user.uid,
        senderName: profile?.displayName || user.displayName || 'Member',
        recipientId: activeOther.uid,
        text: buildStreamInviteMessage(mode, callId),
      });
    } catch {
      // Non-fatal: call modal still opens even if chat invite fails
    }
  };

  const handleEndVideoSession = async (stats: {
    durationSeconds?: number;
    callId: string;
    mode: StreamVideoMode;
  }) => {
    setActiveVideoSession(null);
    if (!activeConv || !activeOther || !user) return;
    try {
      await sendMessage({
        conversationId: activeConv.id,
        senderId: user.uid,
        senderName: profile?.displayName || user.displayName || 'Member',
        recipientId: activeOther.uid,
        text: buildStreamCallEndedMessage(stats.mode, stats.callId, stats.durationSeconds),
      });
    } catch (err) {
      console.warn('Failed to send call ended message:', err);
    }
  };

  const handleRespondToInvite = async (
    lesson: ScheduledVideoLesson,
    action: 'accept' | 'decline'
  ) => {
    if (!activeOther) return;
    setBusyInviteId(lesson.id);
    try {
      const nextStatus = await respondToScheduledVideoLesson({
        lesson,
        actorUid: user.uid,
        actorName: profile?.displayName || user.displayName || 'Member',
        action,
      });
      if (action === 'decline') {
        showToast('Lesson invite declined.', 'info');
      } else if (nextStatus === 'scheduled') {
        showToast('Both accepted! Lesson confirmed for its scheduled window.', 'success');
      } else {
        showToast(`You accepted. Waiting for ${activeOther.name} to tap Accept.`, 'info');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to respond to lesson invite.', 'error');
    } finally {
      setBusyInviteId(null);
    }
  };

  const renderDirectList = () =>
    filteredConvs.map((conv) => {
      const other = getOtherInfo(conv);
      const selected = activeTarget?.type === 'dm' && activeTarget.id === conv.id;
      const badge = resolveMemberBadgeState(badgesMap.get(other.uid));
      return (
        <button
          key={conv.id}
          type="button"
          onClick={() => {
            setActiveTarget({ type: 'dm', id: conv.id });
            setMobileShowChat(true);
          }}
          className={`flex w-full min-w-0 items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
            selected ? 'bg-[var(--lg-surface-subtle)]' : 'hover:bg-[var(--lg-surface-hover)]'
          }`}
        >
          <MemberAvatar
            name={other.name}
            seed={other.uid}
            size={38}
            interactive={false}
            className="shrink-0 ring-1 ring-[var(--lg-border)]"
          />
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-sm font-semibold tracking-[-0.01em] text-[var(--text-espresso)]">
              <span className="truncate">{other.name}</span>
              <MemberNameBadges roleBadge={badge.roleBadge} isVerified={badge.isVerified} />
            </p>
            <p className="mt-0.5 truncate text-xs text-[var(--text-umber)]">
              {conv.lastMessage || 'Start your conversation'}
            </p>
          </div>
        </button>
      );
    });

  const renderGroupList = () =>
    filteredGroups.map((group) => {
      const selected = activeTarget?.type === 'group' && activeTarget.id === group.id;
      return (
        <button
          key={group.id}
          type="button"
          onClick={() => {
            setActiveTarget({ type: 'group', id: group.id });
            setMobileShowChat(true);
          }}
          className={`flex w-full min-w-0 items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
            selected ? 'bg-[var(--lg-surface-subtle)]' : 'hover:bg-[var(--lg-surface-hover)]'
          }`}
        >
          <span className="inline-flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] text-[var(--brand-mint-ink)]">
            <Hash className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-1 text-sm font-semibold tracking-[-0.01em] text-[var(--text-espresso)]">
                <span className="truncate">{group.name}</span>
                <Lock className="h-2.5 w-2.5 shrink-0 text-[var(--text-muted)]" />
              </span>
              <span className="font-mono-tabular shrink-0 text-[11px] text-[var(--text-muted)]">
                {group.membersCount}
              </span>
            </div>
            <p className="mt-0.5 truncate text-xs text-[var(--text-umber)]">
              {group.lastMessage
                ? `${group.lastSenderName ? `${group.lastSenderName}: ` : ''}${group.lastMessage}`
                : `${group.topic} · ${group.description}`}
            </p>
          </div>
        </button>
      );
    });

  const filterTabs: Array<{ id: InboxFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: conversations.length + studyGroups.length },
    { id: 'direct', label: 'Direct', count: conversations.length },
    { id: 'groups', label: 'Groups', count: studyGroups.length },
  ];

  const isLoading = loadingThreads && loadingGroups;

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col overflow-hidden min-w-0 px-0 pb-[calc(60px+env(safe-area-inset-bottom))] sm:px-6 sm:pt-3 md:pb-3 lg:px-8">
      <div className="grid min-h-0 w-full flex-1 grid-rows-[minmax(0,1fr)] overflow-hidden border-t border-[var(--lg-border)] bg-[var(--lg-surface)] sm:rounded-2xl sm:border md:grid-cols-12">
        {/* Left Clean Inbox Sidebar */}
        <aside
          className={`${
            mobileShowChat && hasActivePane ? 'hidden md:flex' : 'flex'
          } h-full min-h-0 min-w-0 flex-col overflow-hidden border-b border-[var(--lg-border)] md:col-span-4 md:border-b-0 md:border-r`}
        >
          <div className="shrink-0 px-4 pt-4 sm:px-5">
            <div className="flex items-center justify-between gap-2">
              <h1 className="text-xl font-semibold tracking-[-0.03em] text-[var(--text-espresso)] sm:text-2xl">
                Messages
              </h1>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  title="Join circle with invite link"
                  aria-label="Join circle with invite link"
                  onClick={() => setShowJoinModal(true)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)]"
                >
                  <Link2 className="h-3.5 w-3.5 text-[var(--brand-mint-ink)]" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowCreateGroup(true)}
                  className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-3 py-1 text-xs font-medium text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)]"
                >
                  <Plus className="h-3.5 w-3.5 text-[var(--brand-mint-ink)]" />
                  <span>Circle</span>
                </button>
              </div>
            </div>
            <div className="relative mt-3">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search chats or your circles..."
                className="w-full min-w-0 rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] py-2 pl-9 pr-4 text-xs text-[var(--text-espresso)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-mint)]"
              />
            </div>

            {/* Clean Underline Tabs */}
            <nav
              aria-label="Inbox filter"
              className="mt-3.5 flex items-center gap-5 border-b border-[var(--lg-border)]"
            >
              {filterTabs.map((tab) => {
                const active = inboxFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setInboxFilter(tab.id)}
                    className={`relative shrink-0 whitespace-nowrap pb-2.5 text-xs font-medium transition-colors ${
                      active
                        ? 'text-[var(--text-espresso)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-espresso)]'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {tab.count > 0 && (
                      <span className="font-mono-tabular ml-1.5 text-[11px] opacity-75">
                        {tab.count}
                      </span>
                    )}
                    {active && (
                      <span
                        className="absolute inset-x-0 bottom-0 h-[2px] rounded-full"
                        style={{ backgroundColor: 'var(--brand-mint)' }}
                      />
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-2.5">
            {isLoading ? (
              <div className="p-4 text-xs text-[var(--text-muted)]">Loading inbox...</div>
            ) : inboxFilter === 'direct' ? (
              filteredConvs.length === 0 ? (
                <div className="p-6 text-center text-xs text-[var(--text-umber)]">
                  No direct messages yet. Message any creator or mentor from Discover!
                </div>
              ) : (
                <div className="space-y-0.5">{renderDirectList()}</div>
              )
            ) : inboxFilter === 'groups' ? (
              filteredGroups.length === 0 ? (
                <div className="p-6 text-center">
                  <Lock className="mx-auto h-5 w-5 text-[var(--brand-mint-ink)]" />
                  <p className="mt-2 text-xs font-medium text-[var(--text-espresso)]">
                    No circles yet
                  </p>
                  <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                    Study groups are invite-only. Start one or paste an invite link.
                  </p>
                  <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowJoinModal(true)}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-full border border-[var(--lg-border)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-espresso)] hover:bg-[var(--lg-surface-hover)]"
                    >
                      <Link2 className="h-3.5 w-3.5 text-[var(--brand-mint-ink)]" />
                      Join link
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowCreateGroup(true)}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-full bg-[var(--lg-cta-bg)] px-4 py-1.5 text-xs font-semibold text-[var(--lg-cta-text)] hover:bg-[var(--lg-cta-hover)]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Start circle
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-0.5">{renderGroupList()}</div>
              )
            ) : filteredConvs.length === 0 && filteredGroups.length === 0 ? (
              <div className="p-6 text-center text-xs text-[var(--text-umber)]">
                No conversations or circles yet. Message someone from Discover, create a circle, or join with an invite link.
              </div>
            ) : (
              <div className="space-y-4">
                {showDirectSection && filteredConvs.length > 0 && (
                  <div>
                    <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                      Direct Messages
                    </p>
                    <div className="space-y-0.5">{renderDirectList()}</div>
                  </div>
                )}

                {showGroupsSection && filteredGroups.length > 0 && (
                  <div>
                    <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                      Your Study Groups
                    </p>
                    <div className="space-y-0.5">{renderGroupList()}</div>
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>

        {/* Right Clean Conversation / Study Group / Invite Preview Stream */}
        <section
          className={`${
            mobileShowChat && hasActivePane ? 'flex' : 'hidden md:flex'
          } h-full min-h-0 min-w-0 flex-col overflow-hidden md:col-span-8`}
        >
          {showingInvite ? (
            <div className="flex flex-1 flex-col items-center justify-center p-6 text-center sm:p-10">
              {inviteLoading ? (
                <p className="text-sm text-[var(--text-muted)]">Checking invite link...</p>
              ) : inviteError || !invitePreview ? (
                <>
                  <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] text-[var(--lg-danger-text)]">
                    <Lock className="h-5 w-5" />
                  </span>
                  <h2 className="mt-4 font-brand-display text-xl font-bold text-[var(--text-espresso)]">
                    Invite unavailable
                  </h2>
                  <p className="mt-2 max-w-sm text-sm text-[var(--text-umber)]">
                    {inviteError || 'This invite link is no longer valid.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      clearInviteUrlParam();
                      setActiveTarget(
                        conversations[0]
                          ? { type: 'dm', id: conversations[0].id }
                          : studyGroups[0]
                            ? { type: 'group', id: studyGroups[0].id }
                            : null
                      );
                      setMobileShowChat(false);
                    }}
                    className="mt-6 rounded-full border border-[var(--lg-border)] px-5 py-2 text-xs font-medium text-[var(--text-espresso)] hover:bg-[var(--lg-surface-hover)]"
                  >
                    Back to Messages
                  </button>
                </>
              ) : (
                <div className="w-full max-w-md rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] p-6 text-left">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[var(--brand-mint-ink)]">
                    <Lock className="h-3.5 w-3.5" />
                    <span>Invite-only study group</span>
                  </div>
                  <h2 className="mt-2 font-brand-display text-2xl font-bold text-[var(--text-espresso)]">
                    #{invitePreview.groupName}
                  </h2>
                  <p className="mt-1 text-xs text-[var(--text-muted)]">
                    {invitePreview.topic} · Hosted by {invitePreview.creatorName}
                  </p>
                  <p className="mt-4 text-sm leading-relaxed text-[var(--text-umber)]">
                    {invitePreview.description}
                  </p>
                  <div className="mt-6 flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      disabled={joiningInvite}
                      onClick={() => void handleAcceptInvite()}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-[var(--lg-cta-bg)] px-6 py-2 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)] disabled:opacity-50"
                    >
                      {joiningInvite ? 'Joining...' : 'Join circle'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        clearInviteUrlParam();
                        setInvitePreview(null);
                        setActiveTarget(
                          conversations[0]
                            ? { type: 'dm', id: conversations[0].id }
                            : studyGroups[0]
                              ? { type: 'group', id: studyGroups[0].id }
                              : null
                        );
                        setMobileShowChat(false);
                      }}
                      className="min-h-[42px] rounded-full border border-[var(--lg-border)] px-5 py-2 text-xs font-medium text-[var(--text-umber)] hover:bg-[var(--lg-surface-hover)]"
                    >
                      Not now
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : activeGroup ? (
            <StudyGroupRoom
              group={activeGroup}
              onOpenAuth={onOpenAuth}
              onBack={() => setMobileShowChat(false)}
              backButtonClassName="md:hidden"
              onGroupUpdated={async (groupId) => {
                await refreshStudyGroups(groupId);
              }}
              onGroupDeleted={async (deletedId) => {
                setActiveTarget((prev) =>
                  prev?.type === 'group' && prev.id === deletedId ? null : prev
                );
                setMobileShowChat(false);
                await refreshStudyGroups();
              }}
            />
          ) : activeConv && activeOther ? (
            <>
              <div className="flex shrink-0 flex-col gap-2 border-b border-[var(--lg-border)] px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                  <button
                    type="button"
                    onClick={() => setMobileShowChat(false)}
                    className="min-h-[34px] shrink-0 rounded-full border border-[var(--lg-border)] px-3 py-1 text-xs font-medium text-[var(--text-umber)] hover:bg-[var(--lg-surface-hover)] md:hidden"
                  >
                    Back
                  </button>
                  <MemberAvatar
                    name={activeOther.name}
                    seed={activeOther.uid}
                    size={38}
                    interactive={false}
                    className="shrink-0 ring-1 ring-[var(--lg-border)]"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h2 className="truncate text-sm font-semibold text-[var(--text-espresso)]">
                        {activeOther.name}
                      </h2>
                      <MemberNameBadges
                        roleBadge={partnerBadgeState.roleBadge}
                        isVerified={partnerBadgeState.isVerified}
                      />
                      <StarRatingBadge summary={partnerRatingSummary} />
                    </div>
                    <p className="mt-0.5 flex min-w-0 items-center gap-1 text-[11px] text-[var(--text-muted)]">
                      {bothVerified ? (
                        <span className="truncate font-medium text-[var(--brand-mint-ink)]">
                          Verified swap pair · Upload &amp; schedule one-time lessons
                        </span>
                      ) : (
                        <>
                          <Lock className="h-3 w-3 shrink-0 text-[var(--brand-coral-ink)]" />
                          <span className="truncate">
                            {!selfVerified
                              ? 'Verify your demo to unlock video lessons'
                              : 'Partner not verified for video lessons yet'}
                          </span>
                        </>
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {(() => {
                    const activeLessons = scheduledLessons.filter(
                      (l) => l.status === 'scheduled' || l.status === 'pending_acceptance'
                    ).length;
                    return (
                      <button
                        type="button"
                        onClick={() => {
                          setShowLessonsPanel(true);
                          setShowRatingPanel(false);
                        }}
                        title="Scheduled lessons"
                        aria-label="Scheduled lessons"
                        className="relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)]"
                      >
                        <CalendarClock className="h-3.5 w-3.5 text-[var(--brand-mint-ink)]" />
                        {activeLessons > 0 && (
                          <span className="font-mono-tabular absolute -right-1 -top-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#00D68F] px-1 text-[9px] font-bold leading-none text-[#041B16]">
                            {activeLessons}
                          </span>
                        )}
                      </button>
                    );
                  })()}
                  <button
                    type="button"
                    disabled={Boolean(activeConv.blockedBy)}
                    onClick={() => void handleStartVideoSession('call')}
                    title="Start live video call"
                    aria-label="Start live video call"
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)] disabled:opacity-45"
                  >
                    <Video className="h-3.5 w-3.5 text-[var(--brand-pine)]" />
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(activeConv.blockedBy)}
                    onClick={() => void handleStartVideoSession('livestream')}
                    title="Start a livestream lesson"
                    aria-label="Start a livestream lesson"
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)] disabled:opacity-45"
                  >
                    <Radio className="h-3.5 w-3.5 text-[#D9463E]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowRatingPanel((v) => !v)}
                    title="Rate partner"
                    aria-label="Rate partner"
                    className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition-colors ${
                      showRatingPanel
                        ? 'border-amber-500/45 bg-amber-500/14 text-[var(--text-espresso)]'
                        : 'border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] text-[var(--text-umber)] hover:bg-[var(--lg-surface-hover)] hover:text-[var(--text-espresso)]'
                    }`}
                  >
                    <Star className="ss-star-color h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const nextBlocked = activeConv.blockedBy === user.uid ? '' : user.uid;
                      await toggleBlockConversation(activeConv.id, nextBlocked);
                      showToast(nextBlocked ? 'Conversation blocked.' : 'Conversation unblocked.', 'info');
                    }}
                    title={activeConv.blockedBy === user.uid ? 'Unblock conversation' : 'Block conversation'}
                    aria-label={activeConv.blockedBy === user.uid ? 'Unblock conversation' : 'Block conversation'}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] text-[var(--text-umber)] transition-colors hover:bg-[var(--lg-surface-hover)]"
                  >
                    {activeConv.blockedBy ? (
                      <ShieldCheck className="h-3.5 w-3.5" />
                    ) : (
                      <Ban className="h-3.5 w-3.5" />
                    )}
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
                    title="Report conversation"
                    aria-label="Report conversation"
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] text-[var(--lg-danger-text)] transition-colors hover:bg-[var(--lg-danger-bg)]"
                  >
                    <Flag className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {showRatingPanel && (
                <div className="shrink-0 border-b border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-4 py-3.5 sm:px-5">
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

              <div
                ref={dmScrollRef}
                className="min-h-0 flex-1 space-y-2.5 overflow-y-auto overscroll-contain px-3.5 py-4 sm:px-5 sm:py-5"
              >
                {messages.length === 0 ? (
                  <p className="py-12 text-center text-xs text-[var(--text-muted)]">
                    Send a message below or tap Lessons to upload and schedule a one-time video lesson.
                  </p>
                ) : (
                  messages.map((m) => {
                    const mine = m.senderId === user.uid;
                    const isVideoSwap = m.kind === 'video_swap' && Boolean(m.videoUrl);
                    const isLessonInvite = m.kind === 'lesson_invite' && Boolean(m.lessonId);
                    const linkedLesson = isLessonInvite
                      ? scheduledLessons.find((l) => l.id === m.lessonId) || null
                      : null;

                    if (isLessonInvite) {
                      const acceptedBy = linkedLesson?.acceptedBy || [];
                      const iAccepted = acceptedBy.includes(user.uid);
                      const isPending = linkedLesson?.status === 'pending_acceptance';
                      const isConfirmed = linkedLesson?.status === 'scheduled';
                      const isDeclined = linkedLesson?.status === 'declined';
                      const isCancelled = linkedLesson?.status === 'cancelled';
                      const isCompleted = linkedLesson?.status === 'completed';
                      const endLabel = linkedLesson
                        ? computeScheduledLessonWindowMs(
                            linkedLesson.scheduledDate,
                            linkedLesson.startTime,
                            linkedLesson.durationMinutes
                          ).endTimeLabel
                        : '';

                      return (
                        <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                          <div className="w-full max-w-[92%] space-y-2.5 rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] p-3.5 text-xs text-[var(--text-espresso)] sm:max-w-[78%]">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--brand-mint-ink)]">
                                <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                                Lesson Invite
                              </span>
                              <span className="font-mono-tabular text-[11px] font-medium text-[var(--text-muted)]">
                                {linkedLesson
                                  ? `${acceptedBy.length}/2 accepted`
                                  : 'Check Lessons'}
                              </span>
                            </div>

                            <p className="text-sm font-semibold leading-snug text-[var(--text-espresso)]">
                              {linkedLesson?.topic || m.swapTopic || 'Scheduled Lesson'}
                            </p>

                            {linkedLesson ? (
                              <>
                                <div className="font-mono-tabular flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--text-umber)]">
                                  <span className="inline-flex items-center gap-1">
                                    <Clock className="h-3 w-3 text-[var(--text-muted)]" />
                                    {linkedLesson.scheduledDate} · {linkedLesson.startTime}–{endLabel}
                                  </span>
                                  <span>· {linkedLesson.durationMinutes} min</span>
                                  <span>· Runs once</span>
                                </div>

                                {linkedLesson.videoFilename && (
                                  <p className="inline-flex max-w-full items-center gap-1 text-[11px] text-[var(--text-muted)]">
                                    <FileVideo className="h-3 w-3 shrink-0" />
                                    <span className="truncate">{linkedLesson.videoFilename}</span>
                                  </p>
                                )}

                                {linkedLesson.notes && (
                                  <p className="text-[11px] leading-relaxed text-[var(--text-umber)]">
                                    {linkedLesson.notes}
                                  </p>
                                )}

                                <div className="flex flex-wrap items-center gap-2 pt-1">
                                  {isPending && !iAccepted && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={busyInviteId === linkedLesson.id}
                                        onClick={() => void handleRespondToInvite(linkedLesson, 'accept')}
                                        className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-[#00D68F] px-4 py-1.5 text-xs font-semibold text-[#041B16] transition-opacity hover:opacity-90 disabled:opacity-50"
                                      >
                                        <Check className="h-3.5 w-3.5" />
                                        Accept
                                      </button>
                                      <button
                                        type="button"
                                        disabled={busyInviteId === linkedLesson.id}
                                        onClick={() => void handleRespondToInvite(linkedLesson, 'decline')}
                                        className="min-h-[36px] rounded-full border border-[var(--lg-border)] px-3.5 py-1.5 text-xs font-medium text-[var(--lg-danger-text)] hover:bg-[var(--lg-danger-bg)] disabled:opacity-50"
                                      >
                                        Decline
                                      </button>
                                    </>
                                  )}

                                  {isPending && iAccepted && (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-umber)]">
                                      <ShieldCheck className="h-3.5 w-3.5 text-[var(--brand-mint-ink)]" />
                                      You accepted · Waiting for {activeOther.name} to tap Accept
                                    </span>
                                  )}

                                  {isConfirmed && (
                                    <button
                                      type="button"
                                      onClick={() => setShowLessonsPanel(true)}
                                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-[var(--lg-cta-bg)] px-4 py-1 text-xs font-semibold text-[var(--lg-cta-text)] hover:bg-[var(--lg-cta-hover)]"
                                    >
                                      <CalendarClock className="h-3.5 w-3.5" />
                                      Both Accepted · Open Lesson
                                    </button>
                                  )}

                                  {isDeclined && (
                                    <span className="text-[11px] font-semibold text-[var(--lg-danger-text)]">
                                      Invite declined
                                    </span>
                                  )}

                                  {isCancelled && (
                                    <span className="text-[11px] font-semibold text-[var(--lg-danger-text)]">
                                      Lesson cancelled
                                    </span>
                                  )}

                                  {isCompleted && (
                                    <span className="text-[11px] font-semibold text-[var(--lg-success-text)]">
                                      Lesson completed
                                    </span>
                                  )}
                                </div>
                              </>
                            ) : (
                              <p className="text-[11px] leading-relaxed text-[var(--text-umber)]">
                                {m.text}
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    }

                    const streamEnded = parseStreamCallEndedMessage(m.text);
                    if (streamEnded) {
                      return (
                        <div key={m.id} className="my-2.5 flex justify-center">
                          <div className="inline-flex items-center gap-2 rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-3.5 py-1.5 text-xs text-[var(--text-espresso)] shadow-sm">
                            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-red-500/10 text-red-500">
                              <PhoneOff className="h-3 w-3" />
                            </span>
                            <span className="font-medium text-[var(--text-espresso)]">
                              {streamEnded.label}
                            </span>
                            <span className="font-mono-tabular text-[10px] text-[var(--text-muted)]">
                              {formatMessageTime(m.createdAt)}
                            </span>
                          </div>
                        </div>
                      );
                    }

                    const streamInvite = parseStreamInviteMessage(m.text);
                    if (streamInvite) {
                      const isLivestream = streamInvite.mode === 'livestream';
                      const joinRole: 'host' | 'viewer' = isLivestream && !mine ? 'viewer' : 'host';
                      const isCallEnded = endedCallIds.has(streamInvite.callId);
                      return (
                        <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                          <div className="w-full max-w-[88%] rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] p-3.5 text-xs text-[var(--text-espresso)] sm:max-w-[74%]">
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`inline-flex items-center gap-1.5 font-semibold ${
                                  isLivestream ? 'text-[#D9463E]' : 'text-[var(--brand-mint-ink)]'
                                }`}
                              >
                                {isLivestream ? (
                                  <Radio className="h-3.5 w-3.5 shrink-0" />
                                ) : (
                                  <Video className="h-3.5 w-3.5 shrink-0" />
                                )}
                                {isLivestream ? 'Live Stream Lesson' : 'Live Video Call'}
                              </span>
                              <span className="font-mono-tabular text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                                {isCallEnded ? 'Ended' : 'Stream'}
                              </span>
                            </div>
                            <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-umber)]">
                              {streamInvite.label}
                            </p>
                            {isCallEnded ? (
                              <div className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-[var(--lg-border)] bg-black/5 px-3 py-1.5 text-[11px] font-medium text-[var(--text-muted)] dark:bg-white/10">
                                <PhoneOff className="h-3.5 w-3.5 text-red-500/80" />
                                <span>Call ended</span>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={Boolean(activeConv.blockedBy)}
                                onClick={() =>
                                  setActiveVideoSession({
                                    mode: streamInvite.mode,
                                    role: joinRole,
                                    callId: streamInvite.callId,
                                  })
                                }
                                className="mt-3 inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-[var(--lg-cta-bg)] px-4 py-1.5 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)] disabled:opacity-45"
                              >
                                {isLivestream ? (
                                  <Radio className="h-3.5 w-3.5" />
                                ) : (
                                  <Video className="h-3.5 w-3.5" />
                                )}
                                {isLivestream
                                  ? mine
                                    ? 'Open studio'
                                    : 'Watch livestream'
                                  : 'Join call'}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    }

                    const senderLabel = mine
                      ? profile?.displayName || user.displayName || 'You'
                      : activeOther.name;
                    const quotePreviewText = isVideoSwap
                      ? m.swapTopic || m.text || 'Video Lesson'
                      : m.text;

                    return (
                      <SwipeToReplyWrapper
                        key={m.id}
                        domId={`dm-${m.id}`}
                        highlighted={highlightedMsgId === m.id}
                        alignRight={mine}
                        disabled={Boolean(activeConv.blockedBy)}
                        onReply={() => {
                          setReplyingTo({
                            id: m.id,
                            senderName: senderLabel,
                            text: quotePreviewText.slice(0, 220),
                          });
                          dmComposerRef.current?.focus();
                        }}
                      >
                        <div className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                          <div
                            className={`min-w-0 max-w-[88%] break-words [overflow-wrap:anywhere] rounded-2xl px-4 py-2.5 text-sm leading-relaxed sm:max-w-[74%] ${
                              isVideoSwap
                                ? mine
                                  ? 'border border-[#00D68F]/35 bg-[var(--lg-cta-bg)] text-[var(--lg-cta-text)]'
                                  : 'border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] text-[var(--text-espresso)]'
                                : mine
                                  ? 'bg-[var(--lg-cta-bg)] text-[var(--lg-cta-text)]'
                                  : 'bg-[var(--lg-surface-subtle)] text-[var(--text-espresso)]'
                            }`}
                          >
                            {m.replyToText && (
                              <ReplyQuotePreview
                                senderName={m.replyToSender}
                                text={m.replyToText}
                                onDarkBubble={mine}
                                onClick={m.replyToId ? () => jumpToDmMessage(m.replyToId) : undefined}
                              />
                            )}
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
                      </SwipeToReplyWrapper>
                    );
                  })
                )}
              </div>

              <div className="shrink-0 border-t border-[var(--lg-border)] bg-[var(--lg-surface)]">
                <TypingIndicator users={dmTypingUsers} />
                <ReplyComposerBar replyingTo={replyingTo} onCancel={() => setReplyingTo(null)} />
                <form
                  onSubmit={handleSend}
                  className="flex min-w-0 items-center gap-2 px-3.5 py-3 sm:gap-2.5 sm:px-5"
                >
                  <input
                    ref={dmComposerRef}
                    type="text"
                    maxLength={2000}
                    disabled={Boolean(activeConv.blockedBy)}
                    value={draft}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      setDraft(nextVal);
                      notifyDmTyping(Boolean(nextVal.trim()));
                    }}
                    placeholder={activeConv.blockedBy ? 'Conversation is blocked' : 'Message... (slide any message to reply)'}
                    className="min-h-[42px] min-w-0 flex-1 rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-4 py-2 text-sm text-[var(--text-espresso)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-mint)] disabled:opacity-50"
                  />
                  <button
                    type="submit"
                    disabled={sending || !draft.trim() || Boolean(activeConv.blockedBy)}
                    aria-label="Send message"
                    className="inline-flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-full bg-[var(--lg-cta-bg)] px-4 py-2 text-sm font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)] disabled:opacity-45 sm:px-5"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Send
                  </button>
                </form>
              </div>
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center p-8 text-center text-sm text-[var(--text-muted)]">
              Select a conversation or study group, or join a circle with an invite link.
            </div>
          )}
        </section>
      </div>

      {activeConv && activeOther && (
        <ScheduledLessonsPanel
          open={showLessonsPanel}
          conversationId={activeConv.id}
          myUid={user.uid}
          myName={profile?.displayName || user.displayName || 'Member'}
          partnerUid={activeOther.uid}
          partnerName={activeOther.name}
          bothVerified={bothVerified}
          selfVerified={selfVerified}
          partnerVerified={partnerVerified}
          blocked={Boolean(activeConv.blockedBy)}
          lessons={scheduledLessons}
          onOpenVerification={() => {
            setShowLessonsPanel(false);
            setShowDemoModal(true);
          }}
          onClose={() => setShowLessonsPanel(false)}
        />
      )}

      <CreateStudyGroupModal
        open={showCreateGroup}
        onClose={() => setShowCreateGroup(false)}
        onCreated={async (created) => {
          await refreshStudyGroups(created.id);
        }}
      />

      <JoinViaInviteModal
        open={showJoinModal}
        onClose={() => setShowJoinModal(false)}
        onSubmitCode={(code) => {
          setActiveTarget({ type: 'invite', code });
          setMobileShowChat(true);
        }}
      />

      <SkillDemoVerificationModal
        open={showDemoModal}
        existingVerification={myVerification}
        onClose={() => setShowDemoModal(false)}
      />

      {activeVideoSession && activeConv && activeOther && (
        <React.Suspense fallback={null}>
          <LiveVideoCallModal
            open={true}
            mode={activeVideoSession.mode}
            role={activeVideoSession.role}
            callId={activeVideoSession.callId}
            conversationId={activeConv.id}
            title={activeOther.name}
            displayName={profile?.displayName || user.displayName || 'Member'}
            avatarUrl={profile?.avatarUrl || ''}
            onClose={() => setActiveVideoSession(null)}
            onEndCall={handleEndVideoSession}
          />
        </React.Suspense>
      )}
    </div>
  );
}
