import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  Check,
  Clock,
  Copy,
  Flag,
  Hash,
  Link2,
  Lock,
  LogOut,
  RefreshCw,
  Send,
  Settings,
  ShieldAlert,
  Sparkles,
  Trash2,
  Users,
  VolumeX,
  X,
} from 'lucide-react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '@/src/lib/firebase';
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
import { useBodyScrollLock } from '@/src/hooks/useBodyScrollLock';
import { useChatTyping } from '@/src/hooks/useChatTyping';
import { DEFAULT_CATEGORIES } from '@/src/lib/constants';
import { createSafetyReport } from '@/src/services/firestoreService';
import {
  adminModerateStudyGroupChat,
  askEduhelpAi,
  buildStudyGroupInviteUrl,
  createStudyGroup,
  deleteStudyGroup,
  extractInviteCode,
  getStudyGroupDailyAudit,
  getStudyGroupMembership,
  getTodayAuditWindow,
  leaveStudyGroup,
  listStudyGroupMembers,
  moderateStudyGroupMember,
  parseEduhelpQuestion,
  rotateStudyGroupInvite,
  runStudyGroupDailyAudit,
  sendStudyGroupMessage,
  subscribeToStudyGroupMessages,
  updateStudyGroupInvitePolicy,
} from '@/src/services/communityService';
import type {
  StudyGroup,
  StudyGroupDailyAudit,
  StudyGroupInvitePolicy,
  StudyGroupMember,
  StudyGroupMessage,
} from '@/src/types';

function toEpochMs(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
  if (typeof ts === 'object' && ts !== null) {
    const obj = ts as { toMillis?: () => number; seconds?: number };
    if (typeof obj.toMillis === 'function') {
      try {
        return obj.toMillis();
      } catch {
        // fallback to seconds
      }
    }
    if (typeof obj.seconds === 'number') {
      return obj.seconds * 1000;
    }
  }
  return 0;
}

function formatMessageTime(ts: unknown): string {
  const ms = toEpochMs(ts);
  if (!ms) return '';
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function getDayBucketKey(ts: unknown): string {
  const ms = toEpochMs(ts);
  if (!ms) return '';
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function formatDayDividerLabel(ts: unknown): string {
  const ms = toEpochMs(ts);
  if (!ms) return '';
  const d = new Date(ms);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function formatRemainingDuration(untilMs: number, nowMs: number): string {
  const diffMin = Math.max(1, Math.ceil((untilMs - nowMs) / 60_000));
  if (diffMin < 60) return `${diffMin}m`;
  const hrs = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
}

function renderMessageWithMentions(text: string, onDarkBubble = false): React.ReactNode {
  const parts = text.split(/(@eduhelp\b)/gi);
  if (parts.length === 1) return text;
  return parts.map((part, idx) =>
    /^@eduhelp$/i.test(part) ? (
      <span
        key={idx}
        className={onDarkBubble ? 'font-semibold text-[#7CF4C6]' : 'font-semibold text-[var(--brand-mint-ink)]'}
      >
        {part}
      </span>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

interface StudyGroupRoomProps {
  group: StudyGroup;
  onOpenAuth: () => void;
  onBack?: () => void;
  backButtonClassName?: string;
  onGroupUpdated?: (groupId: string) => void | Promise<void>;
  onGroupDeleted?: (groupId: string) => void | Promise<void>;
  onMembershipChanged?: (groupId: string, joined: boolean) => void;
}

export function StudyGroupRoom({
  group,
  onOpenAuth,
  onBack,
  backButtonClassName = 'md:hidden',
  onGroupUpdated,
  onGroupDeleted,
  onMembershipChanged,
}: StudyGroupRoomProps) {
  const { user, profile, isDemo, isAdmin } = useAuth();
  const { showToast } = useToast();

  const [liveGroup, setLiveGroup] = useState<StudyGroup>(group);
  const [membership, setMembership] = useState<StudyGroupMember | null>(null);
  const [members, setMembers] = useState<StudyGroupMember[]>([]);
  const [messages, setMessages] = useState<StudyGroupMessage[]>([]);
  const [checkingAccess, setCheckingAccess] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [replyingTo, setReplyingTo] = useState<ReplyTarget | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [aiThinkingGroupId, setAiThinkingGroupId] = useState<string | null>(null);
  const [streamingAiReply, setStreamingAiReply] = useState<{
    groupId: string;
    text: string;
    model?: string;
    replyToSender: string;
  } | null>(null);

  const [showMembers, setShowMembers] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [rotatingInvite, setRotatingInvite] = useState(false);
  const [savingPolicy, setSavingPolicy] = useState<StudyGroupInvitePolicy | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [localInviteCode, setLocalInviteCode] = useState(group.inviteCode || '');
  const [localInvitePolicy, setLocalInvitePolicy] = useState<StudyGroupInvitePolicy>(
    group.invitePolicy || 'anyone'
  );

  // Daily AI audit + member/group moderation states
  const [dailyAudit, setDailyAudit] = useState<StudyGroupDailyAudit | null>(null);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [runningAudit, setRunningAudit] = useState(false);
  const [moderatingMemberId, setModeratingMemberId] = useState<string | null>(null);
  const [reportingTargetId, setReportingTargetId] = useState<string | null>(null);
  const [savingModAction, setSavingModAction] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLInputElement | null>(null);

  const scrollToLatest = () => {
    requestAnimationFrame(() => {
      const el = scrollContainerRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  };

  const jumpToMessage = (messageId?: string) => {
    if (!messageId) return;
    const el = document.getElementById(`smsg-${messageId}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(messageId);
    window.setTimeout(() => {
      setHighlightedMsgId((prev) => (prev === messageId ? null : prev));
    }, 1600);
  };

  useEffect(() => {
    setLiveGroup(group);
    setLocalInviteCode(group.inviteCode || '');
    setLocalInvitePolicy(group.invitePolicy || 'anyone');
  }, [group]);

  useEffect(() => {
    setShowMembers(false);
    setShowInvite(false);
    setShowSettings(false);
    setCopiedInvite(false);
    setDraft('');
    setReplyingTo(null);
    setDailyAudit(null);
  }, [group.id]);

  // Periodically tick clock so timed mutes lift cleanly on the UI
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  // Subscribe to live group doc + own membership doc for instant mute/suspend/lock reflection
  useEffect(() => {
    if (!db || !user || isDemo) return;
    const unsubGrp = onSnapshot(
      doc(db, 'studyGroups', group.id),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as StudyGroup;
          setLiveGroup(data);
          if (data.inviteCode) setLocalInviteCode(data.inviteCode);
          if (data.invitePolicy) setLocalInvitePolicy(data.invitePolicy);
        }
      },
      () => undefined
    );
    const unsubMem = onSnapshot(
      doc(db, 'studyGroups', group.id, 'members', user.uid),
      (snap) => {
        if (snap.exists()) {
          setMembership(snap.data() as StudyGroupMember);
        } else {
          setMembership(null);
        }
      },
      () => undefined
    );
    return () => {
      unsubGrp();
      unsubMem();
    };
  }, [group.id, user?.uid, isDemo]);

  useEffect(() => {
    if (!user || isDemo) {
      setMembership(null);
      setMembers([]);
      setCheckingAccess(false);
      return;
    }
    let cancelled = false;
    setCheckingAccess(true);
    void (async () => {
      const [mine, memList] = await Promise.all([
        getStudyGroupMembership(group.id, user.uid),
        listStudyGroupMembers(group.id).catch(() => []),
      ]);
      if (!cancelled) {
        setMembership(mine);
        setMembers(memList);
        setCheckingAccess(false);
        onMembershipChanged?.(group.id, Boolean(mine));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [group.id, user?.uid, isDemo]);

  const isGroupOwner = Boolean(user && user.uid === liveGroup.creatorId);
  const isSelfSuspended = Boolean(membership?.suspended && !isAdmin && !isGroupOwner);
  const selfMutedUntilMs = toEpochMs(membership?.mutedUntil);
  const isSelfMuted = Boolean(!isAdmin && !isGroupOwner && selfMutedUntilMs > nowMs);
  const groupMutedUntilMs = toEpochMs(liveGroup.chatMutedUntil);
  const isGroupMuted = Boolean(groupMutedUntilMs > nowMs);
  const isGroupChatDisabled = Boolean(liveGroup.chatDisabled);

  const canAccessRoom = Boolean(user && !isDemo && ((membership && !isSelfSuspended) || isAdmin));
  const canSendMessages = Boolean(
    canAccessRoom && membership && !isSelfSuspended && !isSelfMuted && !isGroupChatDisabled && !isGroupMuted
  );

  const {
    typingUsers,
    notifyTyping,
    stopTyping,
  } = useChatTyping({
    collectionKind: 'studyGroups',
    targetId: group.id,
    enabled: canSendMessages,
    userId: user?.uid,
    displayName: profile?.displayName || user?.displayName || 'Member',
  });

  // Real-time chat stream — strictly gated on non-suspended membership or admin
  useEffect(() => {
    if (!canAccessRoom) {
      setMessages([]);
      return;
    }
    return subscribeToStudyGroupMessages(
      group.id,
      (list) => {
        setMessages(list);
        scrollToLatest();
      },
      () => {
        setMessages([]);
      }
    );
  }, [group.id, canAccessRoom]);

  // Load saved daily audit for today when owner opens room / settings
  useEffect(() => {
    if (!user || isDemo || (!isGroupOwner && !isAdmin)) {
      setDailyAudit(null);
      return;
    }
    let cancelled = false;
    const { dateKey } = getTodayAuditWindow();
    setLoadingAudit(true);
    void getStudyGroupDailyAudit(group.id, dateKey)
      .then((saved) => {
        if (!cancelled) setDailyAudit(saved);
      })
      .finally(() => {
        if (!cancelled) setLoadingAudit(false);
      });
    return () => {
      cancelled = true;
    };
  }, [group.id, user?.uid, isDemo, isGroupOwner, isAdmin]);

  const refreshMembersList = async () => {
    try {
      const memList = await listStudyGroupMembers(group.id);
      setMembers(memList);
    } catch {
      // ignore
    }
  };

  const handleRunDailyAudit = async () => {
    if (!user || !isGroupOwner || runningAudit) return;
    const { dateKey } = getTodayAuditWindow();
    if (dailyAudit && dailyAudit.dateKey === dateKey && dailyAudit.checkedMessagesCount > 0) {
      showToast('Already checked today (1 check per circle per day).', 'info');
      return;
    }
    setRunningAudit(true);
    try {
      const idToken = await user.getIdToken();
      const res = await runStudyGroupDailyAudit({ idToken, groupId: group.id });
      setDailyAudit(res);
      if (res.checkedMessagesCount === 0) {
        showToast('No member messages today yet — your daily check was not used.', 'info');
      } else {
        showToast(
          res.flaggedUsers.length > 0
            ? `Found ${res.flaggedUsers.length} member${res.flaggedUsers.length === 1 ? '' : 's'} talking rubbish today.`
            : 'Today’s chat looks clean!',
          res.flaggedUsers.length > 0 ? 'info' : 'success'
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to check today’s chat.', 'error');
    } finally {
      setRunningAudit(false);
    }
  };

  const handleModerateMember = async (params: {
    memberId: string;
    displayName: string;
    muteMinutes?: number | null;
    suspended?: boolean;
    reason?: string;
  }) => {
    setModeratingMemberId(params.memberId);
    try {
      await moderateStudyGroupMember({
        groupId: group.id,
        memberId: params.memberId,
        muteMinutes: params.muteMinutes,
        suspended: params.suspended,
        reason: params.reason,
      });
      await refreshMembersList();
      if (params.suspended === true) {
        showToast(`${params.displayName} suspended from #${liveGroup.name} only.`, 'info');
      } else if (params.suspended === false) {
        showToast(`${params.displayName} unsuspended in #${liveGroup.name}.`, 'success');
      } else if (params.muteMinutes && params.muteMinutes > 0) {
        showToast(`${params.displayName} muted for ${params.muteMinutes >= 60 ? `${params.muteMinutes / 60}h` : `${params.muteMinutes}m`} in this circle.`, 'info');
      } else {
        showToast(`${params.displayName} unmuted in this circle.`, 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update member status.', 'error');
    } finally {
      setModeratingMemberId(null);
    }
  };

  const handleReportToModerator = async (opts?: {
    flaggedName?: string;
    reason?: string;
  }) => {
    if (!user) return;
    const key = opts?.flaggedName || liveGroup.id;
    setReportingTargetId(key);
    try {
      await createSafetyReport({
        reporterId: user.uid,
        targetType: 'study_group',
        targetId: liveGroup.id,
        reason: opts?.flaggedName
          ? `Circle report: ${opts.flaggedName} in #${liveGroup.name}`
          : `Study circle escalation: #${liveGroup.name}`,
        details:
          opts?.reason ||
          `Owner requested moderator review for study circle "${liveGroup.name}" (${liveGroup.id}).`,
      });
      showToast('Reported to platform moderators for review.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not send report.', 'error');
    } finally {
      setReportingTargetId(null);
    }
  };

  const handleAdminGroupChatModeration = async (opts: {
    chatDisabled?: boolean;
    muteMinutes?: number | null;
    note?: string;
  }) => {
    if (!isAdmin || savingModAction) return;
    setSavingModAction(true);
    try {
      await adminModerateStudyGroupChat({
        groupId: liveGroup.id,
        chatDisabled: opts.chatDisabled,
        muteMinutes: opts.muteMinutes,
        note: opts.note,
      });
      await onGroupUpdated?.(liveGroup.id);
      if (opts.chatDisabled === true) {
        showToast(`Disabled all messages in #${liveGroup.name}.`, 'info');
      } else if (opts.chatDisabled === false) {
        showToast(`Re-enabled messages in #${liveGroup.name}.`, 'success');
      } else if (opts.muteMinutes && opts.muteMinutes > 0) {
        showToast(`Muted whole circle for ${opts.muteMinutes >= 60 ? `${opts.muteMinutes / 60}h` : `${opts.muteMinutes}m`}.`, 'info');
      } else {
        showToast(`Unmuted #${liveGroup.name}.`, 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update circle chat lock.', 'error');
    } finally {
      setSavingModAction(false);
    }
  };

  const handleCopyInvite = async () => {
    if (!localInviteCode) return;
    const url = buildStudyGroupInviteUrl(localInviteCode);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedInvite(true);
      showToast('Invite link copied.', 'success');
      window.setTimeout(() => setCopiedInvite(false), 1800);
    } catch {
      showToast('Select and copy the invite link below.', 'info');
    }
  };

  const handleRotateInvite = async () => {
    if (!user || user.uid !== liveGroup.creatorId) return;
    setRotatingInvite(true);
    try {
      const newCode = await rotateStudyGroupInvite({
        ...liveGroup,
        inviteCode: localInviteCode || liveGroup.inviteCode,
      });
      setLocalInviteCode(newCode);
      showToast(
        localInviteCode ? 'New invite link generated. Previous link revoked.' : 'Invite link created.',
        'success'
      );
      await onGroupUpdated?.(liveGroup.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update invite link.', 'error');
    } finally {
      setRotatingInvite(false);
    }
  };

  const handleChangeInvitePolicy = async (policy: StudyGroupInvitePolicy) => {
    if (!user || user.uid !== liveGroup.creatorId || savingPolicy || policy === localInvitePolicy) {
      return;
    }
    const previousPolicy = localInvitePolicy;
    setLocalInvitePolicy(policy);
    setSavingPolicy(policy);
    try {
      const res = await updateStudyGroupInvitePolicy({
        group: {
          ...liveGroup,
          inviteCode: localInviteCode || liveGroup.inviteCode,
          invitePolicy: previousPolicy,
        },
        policy,
      });
      setLocalInvitePolicy(res.policy);
      if (res.inviteCode) {
        setLocalInviteCode(res.inviteCode);
      }
      if (res.policy === 'disabled') {
        setShowInvite(false);
      }
      await onGroupUpdated?.(liveGroup.id);
      const toastMsg =
        res.policy === 'anyone'
          ? 'Anyone in the circle can now invite others.'
          : res.policy === 'owner_only'
          ? 'Only you can view and share the invite link now.'
          : 'Invites disabled for this circle.';
      showToast(toastMsg, 'success');
    } catch (err) {
      setLocalInvitePolicy(previousPolicy);
      showToast(err instanceof Error ? err.message : 'Unable to update invite settings.', 'error');
    } finally {
      setSavingPolicy(null);
    }
  };

  const handleLeave = async () => {
    if (!user) return;
    setLeaving(true);
    try {
      await leaveStudyGroup(group.id, user.uid);
      setMembership(null);
      setMessages([]);
      setShowMembers(false);
      setShowInvite(false);
      onMembershipChanged?.(group.id, false);
      await onGroupUpdated?.(group.id);
      showToast(`Left ${liveGroup.name}.`, 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not leave circle.', 'error');
    } finally {
      setLeaving(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || isDemo || !draft.trim() || !canSendMessages) return;
    setSending(true);
    stopTyping();
    const groupId = group.id;
    const senderName = profile?.displayName || user.displayName || 'Member';
    const text = draft.trim();
    const activeReply = replyingTo;
    const recentContext = messages.slice(-6).map((m) => ({
      senderName: m.senderName,
      text: m.text,
    }));
    setDraft('');
    setReplyingTo(null);
    try {
      await sendStudyGroupMessage({
        groupId,
        senderId: user.uid,
        senderName,
        senderAvatarUrl: profile?.avatarUrl || '',
        text,
        replyToId: activeReply?.id,
        replyToSender: activeReply?.senderName,
        replyToText: activeReply?.text,
      });

      const eduQuestion = parseEduhelpQuestion(text);
      if (eduQuestion !== null) {
        if (eduQuestion.length < 2) {
          showToast('Add a question after @Eduhelp so the AI tutor can answer.', 'info');
        } else {
          setAiThinkingGroupId(groupId);
          setStreamingAiReply({ groupId, text: '', replyToSender: senderName });
          scrollToLatest();
          void (async () => {
            try {
              const idToken = await user.getIdToken();
              const aiRes = await askEduhelpAi({
                idToken,
                groupId,
                question: eduQuestion,
                context: recentContext,
                onChunk: (partialReply, model) => {
                  setStreamingAiReply({
                    groupId,
                    text: partialReply,
                    model,
                    replyToSender: senderName,
                  });
                  scrollToLatest();
                },
              });
              setStreamingAiReply({
                groupId,
                text: aiRes.reply,
                model: aiRes.model,
                replyToSender: senderName,
              });
              await sendStudyGroupMessage({
                groupId,
                senderId: user.uid,
                senderName: 'EduHelp AI',
                senderAvatarUrl: '',
                text: aiRes.reply,
                isAi: true,
                aiModel: aiRes.model,
                replyToSender: senderName,
              });
            } catch (aiErr) {
              showToast(
                aiErr instanceof Error ? aiErr.message : 'EduHelp AI could not reply right now.',
                'error'
              );
            } finally {
              setStreamingAiReply((prev) => (prev?.groupId === groupId ? null : prev));
              setAiThinkingGroupId((prev) => (prev === groupId ? null : prev));
            }
          })();
        }
      }
    } catch (err) {
      setDraft(text);
      setReplyingTo(activeReply);
      showToast(err instanceof Error ? err.message : 'Failed to send message.', 'error');
    } finally {
      setSending(false);
    }
  };

  const handleInsertEduhelp = () => {
    setDraft((prev) => {
      if (/@eduhelp\b/i.test(prev)) return prev;
      return prev.trim() ? `@Eduhelp ${prev}` : '@Eduhelp ';
    });
    notifyTyping(true);
    composerRef.current?.focus();
  };

  const handleDeleteGroup = async () => {
    try {
      await deleteStudyGroup({
        ...liveGroup,
        inviteCode: localInviteCode || liveGroup.inviteCode,
      });
      showToast(`${liveGroup.name} removed.`, 'info');
      await onGroupDeleted?.(liveGroup.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to delete circle.', 'error');
    }
  };

  const canShareInvite =
    canAccessRoom &&
    (localInvitePolicy === 'anyone' || (localInvitePolicy === 'owner_only' && isGroupOwner));
  const inviteUrl = localInviteCode ? buildStudyGroupInviteUrl(localInviteCode) : '';
  const policyBadgeLabel =
    localInvitePolicy === 'disabled'
      ? 'Invites disabled'
      : localInvitePolicy === 'owner_only'
      ? 'Owner-only invite'
      : 'Invite-only';

  const invitePolicyOptions: Array<{
    value: StudyGroupInvitePolicy;
    label: string;
    description: string;
  }> = [
    {
      value: 'anyone',
      label: 'Anyone can invite',
      description: 'All members can view and share the invite link.',
    },
    {
      value: 'owner_only',
      label: 'Owner only invite',
      description: 'Only you can view, copy, or reset the invite link.',
    },
    {
      value: 'disabled',
      label: 'Disable invites',
      description: 'Pause the invite link so nobody new can join.',
    },
  ];

  const memberById = new Map<string, StudyGroupMember>(members.map((m) => [m.userId, m]));
  const nonOwnerMembers = members.filter((m) => m.userId !== liveGroup.creatorId);
  const { dateKey: todayDateKey } = getTodayAuditWindow();
  const alreadyCheckedToday = Boolean(
    dailyAudit && dailyAudit.dateKey === todayDateKey && dailyAudit.checkedMessagesCount > 0
  );

  const chatLockBanner = isGroupChatDisabled
    ? `Messages in #${liveGroup.name} were disabled by a moderator.${liveGroup.chatModerationNote ? ` Note: ${liveGroup.chatModerationNote}` : ''}`
    : isGroupMuted
    ? `Messages in #${liveGroup.name} are muted by a moderator for ${formatRemainingDuration(groupMutedUntilMs, nowMs)}.`
    : isSelfMuted
    ? `You are muted in #${liveGroup.name} for ${formatRemainingDuration(selfMutedUntilMs, nowMs)}.`
    : !membership && isAdmin
    ? 'Moderator view-only mode (join circle to send messages).'
    : '';

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      {/* Clean Single-Row Room Header */}
      <div className="flex min-h-[60px] shrink-0 items-center justify-between gap-2 border-b border-[var(--lg-border)] px-3.5 py-2.5 sm:px-5">
        <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
          {onBack && (
            <button
              type="button"
              aria-label="Back to list"
              onClick={onBack}
              className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--lg-border)] text-[var(--text-espresso)] hover:bg-[var(--lg-surface-hover)] ${backButtonClassName}`}
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] text-[var(--brand-mint-ink)]">
            <Hash className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="flex min-w-0 items-center gap-1.5 text-sm font-semibold tracking-[-0.01em] text-[var(--text-espresso)] sm:text-[15px]">
              <span className="truncate">{liveGroup.name}</span>
              <Lock className="h-3 w-3 shrink-0 text-[var(--text-muted)]" aria-label={policyBadgeLabel} />
            </h3>
            <p className="truncate text-[11px] text-[var(--text-muted)]">
              {liveGroup.topic} · <span className="font-mono-tabular">{liveGroup.membersCount}</span> members
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {canShareInvite && (
            <button
              type="button"
              title="Invite link"
              aria-label="Invite link"
              onClick={() => {
                setShowInvite((v) => !v);
                setShowMembers(false);
                setShowSettings(false);
              }}
              className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors sm:px-3 ${
                showInvite
                  ? 'border-[var(--brand-mint)] bg-[var(--lg-surface-subtle)] text-[var(--text-espresso)]'
                  : 'border-[var(--lg-border)] text-[var(--text-espresso)] hover:bg-[var(--lg-surface-hover)]'
              }`}
            >
              <Link2 className="h-3.5 w-3.5 text-[var(--brand-mint-ink)]" />
              <span className="hidden lg:inline">Invite</span>
            </button>
          )}
          {canAccessRoom && (
            <button
              type="button"
              title="Members"
              aria-label="Members"
              onClick={() => {
                setShowMembers((v) => !v);
                setShowInvite(false);
                setShowSettings(false);
                void refreshMembersList();
              }}
              className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors sm:px-3 ${
                showMembers
                  ? 'border-[var(--brand-mint)] bg-[var(--lg-surface-subtle)] text-[var(--text-espresso)]'
                  : 'border-[var(--lg-border)] text-[var(--text-espresso)] hover:bg-[var(--lg-surface-hover)]'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">Members</span>
            </button>
          )}
          {user && !isDemo && membership && membership.role !== 'owner' && !isSelfSuspended && (
            <button
              type="button"
              title="Leave circle"
              aria-label="Leave circle"
              disabled={leaving}
              onClick={() => void handleLeave()}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--lg-border)] text-[var(--text-umber)] transition-colors hover:bg-[var(--lg-surface-hover)] hover:text-[var(--lg-danger-text)] disabled:opacity-50"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          )}
          {(isGroupOwner || isAdmin) && (
            <button
              type="button"
              aria-label="Circle settings"
              title="Circle settings"
              aria-expanded={showSettings}
              onClick={() => {
                setShowSettings((v) => !v);
                setShowInvite(false);
                setShowMembers(false);
                void refreshMembersList();
              }}
              className={`relative inline-flex h-9 w-9 items-center justify-center rounded-full border transition-colors ${
                showSettings
                  ? 'border-[var(--brand-mint)] bg-[var(--lg-surface-subtle)] text-[var(--brand-mint-ink)]'
                  : 'border-[var(--lg-border)] text-[var(--text-umber)] hover:bg-[var(--lg-surface-hover)] hover:text-[var(--text-espresso)]'
              }`}
            >
              <Settings className="h-3.5 w-3.5" />
              {dailyAudit && dailyAudit.flaggedUsers.length > 0 && (
                <span
                  aria-label="Flagged activity today"
                  className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-[var(--brand-coral)] ring-2 ring-[var(--lg-surface)]"
                />
              )}
            </button>
          )}
        </div>
      </div>

      {/* Owner-only (and Moderator Group Lock) Circle Settings Drawer */}
      {showSettings && (isGroupOwner || isAdmin) && (
        <div className="max-h-[58vh] shrink-0 space-y-4 overflow-y-auto overscroll-contain border-b border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-4 py-3.5 sm:px-5">
          {isGroupOwner && (
            <div>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-[var(--text-espresso)]">
                    Invite permissions
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Choose who can invite new members to #{liveGroup.name}.
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close settings"
                  onClick={() => setShowSettings(false)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--lg-border)] text-[var(--text-muted)] transition-colors hover:bg-[var(--lg-surface-hover)] hover:text-[var(--text-espresso)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="mt-2.5 grid gap-2 sm:grid-cols-3">
                {invitePolicyOptions.map((option) => {
                  const isSelected = localInvitePolicy === option.value;
                  const isSaving = savingPolicy === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      disabled={savingPolicy !== null}
                      onClick={() => void handleChangeInvitePolicy(option.value)}
                      className={`flex flex-col items-start rounded-xl border px-3 py-2 text-left transition-colors disabled:opacity-60 ${
                        isSelected
                          ? 'border-[var(--brand-mint)] bg-[var(--lg-surface)]'
                          : 'border-[var(--lg-border)] bg-transparent hover:bg-[var(--lg-surface-hover)]'
                      }`}
                    >
                      <span className="flex w-full items-center justify-between gap-1.5 text-xs font-medium text-[var(--text-espresso)]">
                        <span>{option.label}</span>
                        {isSaving ? (
                          <RefreshCw className="h-3 w-3 shrink-0 animate-spin text-[var(--brand-mint-ink)]" />
                        ) : isSelected ? (
                          <Check className="h-3.5 w-3.5 shrink-0 text-[var(--brand-mint-ink)]" />
                        ) : null}
                      </span>
                      <span className="mt-0.5 text-[11px] leading-snug text-[var(--text-muted)]">
                        {option.description}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Today-Only AI Chat Audit (Owner-only) */}
          {isGroupOwner && (
            <div className="border-t border-[var(--lg-border)] pt-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-espresso)]">
                    <Sparkles className="h-3.5 w-3.5 text-[var(--brand-mint-ink)]" />
                    <span>Today’s AI Chat Check ({todayDateKey})</span>
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Manual check · analyzes only today’s member texts for rubbish or abuse. Limit: 1 check per circle per day.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={runningAudit || alreadyCheckedToday}
                  onClick={() => void handleRunDailyAudit()}
                  className="inline-flex min-h-[32px] items-center gap-1.5 rounded-full bg-[var(--lg-cta-bg)] px-3.5 py-1 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)] disabled:opacity-55"
                >
                  <RefreshCw className={`h-3 w-3 ${runningAudit ? 'animate-spin' : ''}`} />
                  <span>
                    {runningAudit
                      ? 'Checking today...'
                      : alreadyCheckedToday
                        ? 'Checked Today (1/1)'
                        : "Check Today's Chat"}
                  </span>
                </button>
              </div>

              {loadingAudit ? (
                <p className="mt-2.5 text-xs text-[var(--text-muted)]">Loading today’s check...</p>
              ) : dailyAudit ? (
                <div className="mt-2.5 space-y-2.5 rounded-xl border border-[var(--lg-border)] bg-[var(--lg-surface)] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                    <span>
                      Checked <strong className="font-mono-tabular text-[var(--text-espresso)]">{dailyAudit.checkedMessagesCount}</strong> messages from today only
                    </span>
                    {dailyAudit.model !== 'none' && (
                      <span className="font-mono-tabular">AI · {dailyAudit.model}</span>
                    )}
                  </div>
                  <p className="text-xs leading-relaxed text-[var(--text-espresso)]">{dailyAudit.summary}</p>

                  {dailyAudit.flaggedUsers.length === 0 ? (
                    <p className="text-[11px] font-medium text-[var(--brand-mint-ink)]">
                      All clear — nobody flagged for rubbish or abuse today.
                    </p>
                  ) : (
                    <div className="space-y-2 pt-1">
                      {dailyAudit.flaggedUsers.map((flagged) => {
                        const targetMember = memberById.get(flagged.userId);
                        const memberSuspended = Boolean(targetMember?.suspended);
                        const memberMutedMs = toEpochMs(targetMember?.mutedUntil);
                        const memberMuted = memberMutedMs > nowMs;
                        const busy = moderatingMemberId === flagged.userId;

                        return (
                          <div
                            key={flagged.userId}
                            className="rounded-xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] p-2.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-espresso)]">
                                <AlertTriangle className="h-3.5 w-3.5 text-[var(--brand-coral-ink)]" />
                                <span>{flagged.displayName}</span>
                                <span className="text-[11px] font-normal uppercase text-[var(--brand-coral-ink)]">
                                  · {flagged.severity}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {flagged.userId === user?.uid ? (
                                  <span className="text-[11px] text-[var(--text-muted)]">(You · Owner)</span>
                                ) : (
                                  <>
                                    {memberMuted ? (
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() =>
                                          void handleModerateMember({
                                            memberId: flagged.userId,
                                            displayName: flagged.displayName,
                                            muteMinutes: null,
                                            reason: '',
                                          })
                                        }
                                        className="rounded-full border border-[var(--lg-border)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-espresso)] hover:bg-[var(--lg-surface-hover)] disabled:opacity-50"
                                      >
                                        Unmute ({formatRemainingDuration(memberMutedMs, nowMs)})
                                      </button>
                                    ) : (
                                      <>
                                        <button
                                          type="button"
                                          disabled={busy}
                                          onClick={() =>
                                            void handleModerateMember({
                                              memberId: flagged.userId,
                                              displayName: flagged.displayName,
                                              muteMinutes: 15,
                                              reason: flagged.reason,
                                            })
                                          }
                                          className="rounded-full border border-[var(--lg-border)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-espresso)] hover:bg-[var(--lg-surface-hover)] disabled:opacity-50"
                                        >
                                          Mute 15m
                                        </button>
                                        <button
                                          type="button"
                                          disabled={busy}
                                          onClick={() =>
                                            void handleModerateMember({
                                              memberId: flagged.userId,
                                              displayName: flagged.displayName,
                                              muteMinutes: 60,
                                              reason: flagged.reason,
                                            })
                                          }
                                          className="rounded-full border border-[var(--lg-border)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-espresso)] hover:bg-[var(--lg-surface-hover)] disabled:opacity-50"
                                        >
                                          Mute 1h
                                        </button>
                                        <button
                                          type="button"
                                          disabled={busy}
                                          onClick={() =>
                                            void handleModerateMember({
                                              memberId: flagged.userId,
                                              displayName: flagged.displayName,
                                              muteMinutes: 24 * 60,
                                              reason: flagged.reason,
                                            })
                                          }
                                          className="rounded-full border border-[var(--lg-border)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-espresso)] hover:bg-[var(--lg-surface-hover)] disabled:opacity-50"
                                        >
                                          Mute 24h
                                        </button>
                                      </>
                                    )}
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() =>
                                        void handleModerateMember({
                                          memberId: flagged.userId,
                                          displayName: flagged.displayName,
                                          suspended: !memberSuspended,
                                          reason: memberSuspended ? '' : flagged.reason,
                                        })
                                      }
                                      className="rounded-full border border-[var(--lg-border)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--lg-danger-text)] hover:bg-[var(--lg-danger-bg)] disabled:opacity-50"
                                    >
                                      {memberSuspended ? 'Unsuspend' : 'Suspend (group)'}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={reportingTargetId === flagged.displayName}
                                      onClick={() =>
                                        void handleReportToModerator({
                                          flaggedName: flagged.displayName,
                                          reason: `Today's AI check flagged ${flagged.displayName} in #${liveGroup.name}: ${flagged.reason}${flagged.sampleMessages[0] ? ` (Sample: "${flagged.sampleMessages[0]}")` : ''}`,
                                        })
                                      }
                                      className="inline-flex items-center gap-1 rounded-full border border-[var(--lg-border)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--lg-danger-text)] hover:bg-[var(--lg-danger-bg)] disabled:opacity-50"
                                    >
                                      <Flag className="h-2.5 w-2.5" />
                                      Report to Mod
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                            <p className="mt-1 text-[11px] text-[var(--text-umber)]">{flagged.reason}</p>
                            {flagged.sampleMessages.length > 0 && (
                              <p className="mt-1 truncate text-[11px] italic text-[var(--text-muted)]">
                                “{flagged.sampleMessages[0]}”
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <p className="mt-2 text-[11px] text-[var(--text-muted)]">
                  No check run yet today. Click Check Today&apos;s Chat to inspect today&apos;s messages.
                </p>
              )}
            </div>
          )}

          {/* Circle Member Moderation (Owner-only, strictly scoped to this group) */}
          {isGroupOwner && (
            <div className="border-t border-[var(--lg-border)] pt-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-[var(--text-espresso)]">
                    Member controls (this circle only)
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Mute or suspend disruptive members from #{liveGroup.name} without affecting their platform account.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={reportingTargetId === liveGroup.id}
                  onClick={() => void handleReportToModerator()}
                  className="inline-flex min-h-[30px] items-center gap-1 rounded-full border border-[var(--lg-border)] px-3 py-1 text-[11px] font-medium text-[var(--lg-danger-text)] hover:bg-[var(--lg-danger-bg)] disabled:opacity-50"
                >
                  <Flag className="h-3 w-3" />
                  Report circle to Mod
                </button>
              </div>
              {nonOwnerMembers.length === 0 ? (
                <p className="mt-2 text-[11px] text-[var(--text-muted)]">
                  No other members in this circle yet.
                </p>
              ) : (
                <div className="mt-2 space-y-1.5">
                  {nonOwnerMembers.map((m) => {
                    const mutedMs = toEpochMs(m.mutedUntil);
                    const isMuted = mutedMs > nowMs;
                    const busy = moderatingMemberId === m.userId;
                    return (
                      <div
                        key={m.userId}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--lg-border)] bg-[var(--lg-surface)] px-3 py-2 text-xs"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <MemberAvatar
                            name={m.displayName}
                            seed={m.userId}
                            src={m.avatarUrl}
                            size={24}
                            interactive={false}
                          />
                          <span className="truncate font-medium text-[var(--text-espresso)]">
                            {m.displayName}
                          </span>
                          {m.suspended && (
                            <span className="text-[11px] font-semibold text-[var(--lg-danger-text)]">
                              Suspended
                            </span>
                          )}
                          {!m.suspended && isMuted && (
                            <span className="text-[11px] font-medium text-[var(--brand-coral-ink)]">
                              Muted {formatRemainingDuration(mutedMs, nowMs)}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {isMuted ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void handleModerateMember({
                                  memberId: m.userId,
                                  displayName: m.displayName,
                                  muteMinutes: null,
                                })
                              }
                              className="rounded-full border border-[var(--lg-border)] px-2.5 py-0.5 text-[11px] hover:bg-[var(--lg-surface-hover)] disabled:opacity-50"
                            >
                              Unmute
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void handleModerateMember({
                                    memberId: m.userId,
                                    displayName: m.displayName,
                                    muteMinutes: 15,
                                    reason: 'Muted temporarily by circle owner.',
                                  })
                                }
                                className="rounded-full border border-[var(--lg-border)] px-2.5 py-0.5 text-[11px] hover:bg-[var(--lg-surface-hover)] disabled:opacity-50"
                              >
                                Mute 15m
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void handleModerateMember({
                                    memberId: m.userId,
                                    displayName: m.displayName,
                                    muteMinutes: 60,
                                    reason: 'Muted temporarily by circle owner.',
                                  })
                                }
                                className="rounded-full border border-[var(--lg-border)] px-2.5 py-0.5 text-[11px] hover:bg-[var(--lg-surface-hover)] disabled:opacity-50"
                              >
                                Mute 1h
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void handleModerateMember({
                                memberId: m.userId,
                                displayName: m.displayName,
                                suspended: !m.suspended,
                                reason: m.suspended ? '' : 'Suspended from this study circle by owner.',
                              })
                            }
                            className="rounded-full border border-[var(--lg-border)] px-2.5 py-0.5 text-[11px] text-[var(--lg-danger-text)] hover:bg-[var(--lg-danger-bg)] disabled:opacity-50"
                          >
                            {m.suspended ? 'Unsuspend' : 'Suspend'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Moderator-only Whole-Group Controls */}
          {isAdmin && (
            <div className="border-t border-[var(--lg-border)] pt-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--lg-danger-text)]">
                    <ShieldAlert className="h-3.5 w-3.5" />
                    <span>Moderator Group Controls</span>
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Disable all messaging or temporarily mute the entire circle.
                  </p>
                </div>
                {!isGroupOwner && (
                  <button
                    type="button"
                    aria-label="Close settings"
                    onClick={() => setShowSettings(false)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--lg-border)] text-[var(--text-muted)] hover:bg-[var(--lg-surface-hover)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={savingModAction}
                  onClick={() =>
                    void handleAdminGroupChatModeration({
                      chatDisabled: !isGroupChatDisabled,
                      note: !isGroupChatDisabled ? 'Disabled by platform moderator.' : '',
                    })
                  }
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] px-3 py-1 text-xs font-medium text-[var(--lg-danger-text)] hover:bg-[var(--lg-danger-bg)] disabled:opacity-50"
                >
                  <Ban className="h-3.5 w-3.5" />
                  {isGroupChatDisabled ? 'Re-enable all messages' : 'Disable whole messages'}
                </button>
                {isGroupMuted ? (
                  <button
                    type="button"
                    disabled={savingModAction}
                    onClick={() =>
                      void handleAdminGroupChatModeration({ muteMinutes: null })
                    }
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] px-3 py-1 text-xs font-medium text-[var(--text-espresso)] hover:bg-[var(--lg-surface-hover)] disabled:opacity-50"
                  >
                    Unmute group ({formatRemainingDuration(groupMutedUntilMs, nowMs)})
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={savingModAction}
                      onClick={() =>
                        void handleAdminGroupChatModeration({
                          muteMinutes: 60,
                          note: 'Circle muted temporarily by moderator.',
                        })
                      }
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] px-3 py-1 text-xs font-medium text-[var(--text-espresso)] hover:bg-[var(--lg-surface-hover)] disabled:opacity-50"
                    >
                      <VolumeX className="h-3.5 w-3.5" />
                      Mute group 1h
                    </button>
                    <button
                      type="button"
                      disabled={savingModAction}
                      onClick={() =>
                        void handleAdminGroupChatModeration({
                          muteMinutes: 24 * 60,
                          note: 'Circle muted temporarily by moderator.',
                        })
                      }
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] px-3 py-1 text-xs font-medium text-[var(--text-espresso)] hover:bg-[var(--lg-surface-hover)] disabled:opacity-50"
                    >
                      <Clock className="h-3.5 w-3.5" />
                      Mute group 24h
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
          {/* Danger Zone: Delete Circle (moved out of header for a clean single-row bar) */}
          {(isGroupOwner || isAdmin) && (
            <div className="flex items-center justify-between gap-3 border-t border-[var(--lg-border)] pt-3.5">
              <p className="text-[11px] text-[var(--text-muted)]">
                Permanently remove #{liveGroup.name} and its chat history.
              </p>
              <button
                type="button"
                aria-label={`Delete ${liveGroup.name}`}
                onClick={() => void handleDeleteGroup()}
                className="inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-full border border-[var(--lg-border)] px-3 py-1 text-xs font-medium text-[var(--lg-danger-text)] transition-colors hover:bg-[var(--lg-danger-bg)]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete circle</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Invite Link Drawer */}
      {showInvite && canShareInvite && (
        <div className="shrink-0 border-b border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-4 py-3 sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium text-[var(--text-espresso)]">
              Private invite link
            </p>
            {isGroupOwner && (
              <button
                type="button"
                disabled={rotatingInvite}
                onClick={() => void handleRotateInvite()}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--brand-mint-ink)] hover:opacity-80 disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${rotatingInvite ? 'animate-spin' : ''}`} />
                <span>{localInviteCode ? 'Reset link' : 'Generate link'}</span>
              </button>
            )}
          </div>
          {localInviteCode ? (
            <div className="mt-2 flex min-w-0 items-center gap-2">
              <input
                type="text"
                readOnly
                value={inviteUrl}
                onFocus={(e) => e.currentTarget.select()}
                aria-label="Study group invite link"
                className="min-h-[36px] min-w-0 flex-1 rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] px-3.5 py-1.5 text-xs text-[var(--text-umber)] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void handleCopyInvite()}
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full bg-[var(--lg-cta-bg)] px-4 py-1.5 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)]"
              >
                {copiedInvite ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedInvite ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          ) : (
            <p className="mt-1.5 text-xs text-[var(--text-muted)]">
              {isGroupOwner
                ? 'Generate an invite link to let others join this circle.'
                : 'Ask the circle creator to generate an invite link.'}
            </p>
          )}
          <p className="mt-1.5 text-[11px] text-[var(--text-muted)]">
            {localInvitePolicy === 'owner_only'
              ? `Owner-only mode is on. Only you can view this link, and anyone you share it with can join #${liveGroup.name}.`
              : `Only people with this active link can view and join #${liveGroup.name}. Resetting revokes the old link immediately.`}
          </p>
        </div>
      )}

      {/* Optional Members Drawer */}
      {showMembers && members.length > 0 && (
        <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-4 py-2.5 text-xs sm:px-5">
          {members.map((m) => (
            <span key={m.userId} className="inline-flex items-center gap-1.5 text-[var(--text-espresso)]">
              <MemberAvatar
                name={m.displayName}
                seed={m.userId}
                src={m.avatarUrl}
                size={20}
                interactive={false}
              />
              <span className={m.suspended ? 'line-through opacity-55' : ''}>{m.displayName}</span>
            </span>
          ))}
        </div>
      )}

      {/* Access gate or live chat */}
      {checkingAccess && !isAdmin ? (
        <div className="flex flex-1 items-center justify-center px-6 py-16 text-xs text-[var(--text-muted)]">
          Checking circle membership...
        </div>
      ) : isSelfSuspended ? (
        <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-14 text-center">
          <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] text-[var(--lg-danger-text)]">
            <Ban className="h-5 w-5" />
          </span>
          <h4 className="mt-4 font-brand-display text-xl font-bold text-[var(--text-espresso)]">
            Suspended from #{liveGroup.name}
          </h4>
          <p className="mt-2 max-w-sm text-sm leading-relaxed text-[var(--text-umber)]">
            The owner suspended your access to this study circle only. Your SkillSwap account and other circles are unaffected.
          </p>
          {membership?.moderationReason && (
            <p className="mt-2 max-w-sm text-xs text-[var(--text-muted)]">
              Reason: {membership.moderationReason}
            </p>
          )}
        </div>
      ) : !canAccessRoom ? (
        <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-14 text-center">
          <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] text-[var(--brand-mint-ink)]">
            <Lock className="h-5 w-5" />
          </span>
          <h4 className="mt-4 font-brand-display text-xl font-bold text-[var(--text-espresso)]">
            Invite-only circle
          </h4>
          <p className="mt-2 max-w-sm text-sm leading-relaxed text-[var(--text-umber)]">
            You need a valid invite link from a member to join #{liveGroup.name}.
          </p>
          {(!user || isDemo) && (
            <button
              type="button"
              onClick={onOpenAuth}
              className="mt-6 inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-[var(--lg-cta-bg)] px-6 py-2 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)]"
            >
              Sign in
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Messages Stream */}
          <div
            ref={scrollContainerRef}
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3.5 py-5 sm:px-6 sm:py-6"
          >
            {/* Clean centered circle intro */}
            <div className="mx-auto mb-6 max-w-md border-b border-[var(--lg-border)] pb-5 text-center">
              <span className="mx-auto inline-flex h-10 w-10 items-center justify-center rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] text-[var(--brand-mint-ink)]">
                <Hash className="h-4 w-4" />
              </span>
              <h4 className="mt-2.5 text-sm font-semibold text-[var(--text-espresso)]">
                Welcome to #{liveGroup.name}
              </h4>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
                {liveGroup.description}
              </p>
            </div>

            {messages.length === 0 ? (
              <p className="py-10 text-center text-sm text-[var(--text-muted)]">
                No messages yet — say hello to start the discussion.
                {canShareInvite ? ' Share the invite link above to add members.' : ''}
              </p>
            ) : (
              <div>
                {messages.map((msg, idx) => {
                  const prev = idx > 0 ? messages[idx - 1] : null;
                  const dayKey = getDayBucketKey(msg.createdAt);
                  const prevDayKey = prev ? getDayBucketKey(prev.createdAt) : '';
                  const showDayDivider = Boolean(dayKey && dayKey !== prevDayKey);

                  const isMine = msg.senderId === user?.uid;
                  const isAiMsg = Boolean(msg.isAi);
                  const msgDisplayName = isAiMsg ? 'EduHelp AI' : msg.senderName;
                  const sameSenderAsPrev =
                    !showDayDivider &&
                    Boolean(prev) &&
                    !prev?.isAi &&
                    !isAiMsg &&
                    prev?.senderId === msg.senderId &&
                    Math.abs(toEpochMs(msg.createdAt) - toEpochMs(prev?.createdAt)) < 5 * 60_000;
                  const next = idx < messages.length - 1 ? messages[idx + 1] : null;
                  const sameSenderAsNext =
                    Boolean(next) &&
                    !next?.isAi &&
                    !isAiMsg &&
                    getDayBucketKey(next?.createdAt) === dayKey &&
                    next?.senderId === msg.senderId &&
                    Math.abs(toEpochMs(next?.createdAt) - toEpochMs(msg.createdAt)) < 5 * 60_000;

                  const spacingClass = idx === 0 ? '' : sameSenderAsPrev ? 'mt-1' : 'mt-4';

                  return (
                    <React.Fragment key={msg.id}>
                      {showDayDivider && (
                        <div className={`${idx === 0 ? 'mb-4' : 'my-5'} flex items-center gap-3`}>
                          <span className="h-px flex-1 bg-[var(--lg-border)]" />
                          <span className="text-[11px] font-medium text-[var(--text-muted)]">
                            {formatDayDividerLabel(msg.createdAt)}
                          </span>
                          <span className="h-px flex-1 bg-[var(--lg-border)]" />
                        </div>
                      )}

                      <div className={spacingClass}>
                        <SwipeToReplyWrapper
                          domId={`smsg-${msg.id}`}
                          highlighted={highlightedMsgId === msg.id}
                          alignRight={isMine && !isAiMsg}
                          disabled={!canSendMessages}
                          onReply={() => {
                            setReplyingTo({
                              id: msg.id,
                              senderName: msgDisplayName,
                              text: msg.text.slice(0, 220),
                            });
                            composerRef.current?.focus();
                          }}
                        >
                          {isAiMsg ? (
                            <div className="flex items-start gap-2.5 pr-2">
                              <span
                                aria-hidden="true"
                                className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border"
                                style={{
                                  backgroundColor: 'var(--lg-surface)',
                                  borderColor: 'var(--lg-success-border)',
                                  color: 'var(--lg-success-text)',
                                }}
                              >
                                <Sparkles className="h-4 w-4" />
                              </span>
                              <div
                                className="min-w-0 max-w-[86%] rounded-2xl border px-4 py-3 sm:max-w-[78%]"
                                style={{
                                  backgroundColor: 'var(--lg-success-bg)',
                                  borderColor: 'var(--lg-success-border)',
                                }}
                              >
                                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                  <span
                                    className="text-xs font-semibold"
                                    style={{ color: 'var(--lg-success-text)' }}
                                  >
                                    EduHelp AI
                                  </span>
                                  <span className="text-[11px] text-[var(--text-umber)]">
                                    Gemma 4{msg.replyToSender ? ` · for ${msg.replyToSender}` : ''}
                                  </span>
                                  <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                                    {formatMessageTime(msg.createdAt)}
                                  </span>
                                </div>
                                {msg.replyToText && (
                                  <div className="mt-2">
                                    <ReplyQuotePreview
                                      senderName={msg.replyToSender}
                                      text={msg.replyToText}
                                      onClick={msg.replyToId ? () => jumpToMessage(msg.replyToId) : undefined}
                                    />
                                  </div>
                                )}
                                <p className="mt-1.5 whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-[14px] leading-relaxed text-[var(--text-espresso)]">
                                  {msg.text}
                                </p>
                              </div>
                            </div>
                          ) : isMine ? (
                            <div className="flex flex-col items-end">
                              <div
                                className={`min-w-0 max-w-[82%] break-words [overflow-wrap:anywhere] rounded-2xl px-4 py-2.5 text-[14px] leading-relaxed sm:max-w-[70%] bg-[var(--lg-cta-bg)] text-[var(--lg-cta-text)] ${
                                  sameSenderAsPrev ? 'rounded-tr-md' : ''
                                } ${sameSenderAsNext ? 'rounded-br-md' : ''}`}
                              >
                                {msg.replyToText && (
                                  <ReplyQuotePreview
                                    senderName={msg.replyToSender}
                                    text={msg.replyToText}
                                    onDarkBubble
                                    onClick={msg.replyToId ? () => jumpToMessage(msg.replyToId) : undefined}
                                  />
                                )}
                                <span className="whitespace-pre-wrap">
                                  {renderMessageWithMentions(msg.text, true)}
                                </span>
                              </div>
                              {!sameSenderAsNext && (
                                <span className="mt-1 pr-1 font-mono-tabular text-[11px] text-[var(--text-muted)]">
                                  {formatMessageTime(msg.createdAt)}
                                </span>
                              )}
                            </div>
                          ) : (
                            <div className="flex items-start gap-2.5">
                              <div className="w-8 shrink-0">
                                {!sameSenderAsPrev && (
                                  <MemberAvatar
                                    name={msg.senderName}
                                    seed={msg.senderId}
                                    src={msg.senderAvatarUrl}
                                    size={32}
                                    interactive={false}
                                    className="mt-0.5"
                                  />
                                )}
                              </div>
                              <div className="flex min-w-0 flex-1 flex-col items-start">
                                {!sameSenderAsPrev && (
                                  <span className="mb-1 pl-1 text-xs font-semibold text-[var(--text-espresso)]">
                                    {msg.senderName}
                                  </span>
                                )}
                                <div
                                  className={`min-w-0 max-w-[84%] break-words [overflow-wrap:anywhere] rounded-2xl border border-[var(--lg-border)]/70 bg-[var(--lg-surface-subtle)] px-4 py-2.5 text-[14px] leading-relaxed text-[var(--text-espresso)] sm:max-w-[72%] ${
                                    sameSenderAsPrev ? 'rounded-tl-md' : ''
                                  } ${sameSenderAsNext ? 'rounded-bl-md' : ''}`}
                                >
                                  {msg.replyToText && (
                                    <ReplyQuotePreview
                                      senderName={msg.replyToSender}
                                      text={msg.replyToText}
                                      onClick={msg.replyToId ? () => jumpToMessage(msg.replyToId) : undefined}
                                    />
                                  )}
                                  <span className="whitespace-pre-wrap">
                                    {renderMessageWithMentions(msg.text)}
                                  </span>
                                </div>
                                {!sameSenderAsNext && (
                                  <span className="mt-1 pl-1 font-mono-tabular text-[11px] text-[var(--text-muted)]">
                                    {formatMessageTime(msg.createdAt)}
                                  </span>
                                )}
                              </div>
                            </div>
                          )}
                        </SwipeToReplyWrapper>
                      </div>
                    </React.Fragment>
                  );
                })}
              </div>
            )}

            {streamingAiReply &&
            streamingAiReply.groupId === group.id &&
            streamingAiReply.text ? (
              <div className="mt-4 flex items-start gap-2.5 pr-2">
                <span
                  aria-hidden="true"
                  className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border"
                  style={{
                    backgroundColor: 'var(--lg-surface)',
                    borderColor: 'var(--lg-success-border)',
                    color: 'var(--lg-success-text)',
                  }}
                >
                  <Sparkles className="h-4 w-4 animate-pulse" />
                </span>
                <div
                  className="min-w-0 max-w-[86%] rounded-2xl border px-4 py-3 sm:max-w-[78%]"
                  style={{
                    backgroundColor: 'var(--lg-success-bg)',
                    borderColor: 'var(--lg-success-border)',
                  }}
                >
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span
                      className="text-xs font-semibold"
                      style={{ color: 'var(--lg-success-text)' }}
                    >
                      EduHelp AI
                    </span>
                    <span className="text-[11px] text-[var(--text-umber)]">
                      Gemma 4 · for {streamingAiReply.replyToSender}
                    </span>
                  </div>
                  <p className="mt-1.5 whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-[14px] leading-relaxed text-[var(--text-espresso)]">
                    {streamingAiReply.text}
                    <span
                      aria-hidden="true"
                      className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse align-middle bg-[var(--lg-success-text)]"
                    />
                  </p>
                </div>
              </div>
            ) : (
              aiThinkingGroupId === group.id && (
                <div className="mt-4 flex items-center gap-2.5">
                  <span
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border"
                    style={{
                      backgroundColor: 'var(--lg-success-bg)',
                      borderColor: 'var(--lg-success-border)',
                      color: 'var(--lg-success-text)',
                    }}
                  >
                    <Sparkles className="h-3.5 w-3.5 animate-pulse" />
                  </span>
                  <div className="rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-4 py-2.5 text-xs text-[var(--text-umber)]">
                    EduHelp AI is thinking…
                  </div>
                </div>
              )
            )}
          </div>

          {/* Clean Live Message Composer */}
          <div className="shrink-0 border-t border-[var(--lg-border)] bg-[var(--lg-surface)]">
            <TypingIndicator users={typingUsers} />
            <ReplyComposerBar replyingTo={replyingTo} onCancel={() => setReplyingTo(null)} />
            {chatLockBanner && (
              <div className="flex items-center gap-2 border-b border-[var(--lg-border)] bg-[var(--lg-danger-bg)] px-4 py-2.5 text-xs font-medium text-[var(--lg-danger-text)] sm:px-5">
                <VolumeX className="h-3.5 w-3.5 shrink-0" />
                <span>{chatLockBanner}</span>
              </div>
            )}
            <form
              onSubmit={handleSend}
              className="flex min-w-0 items-center gap-2 px-3.5 py-3 sm:gap-2.5 sm:px-5 sm:py-3.5"
            >
              <button
                type="button"
                disabled={!canSendMessages}
                onClick={handleInsertEduhelp}
                title="Tag @Eduhelp AI tutor"
                aria-label="Tag @Eduhelp AI tutor"
                className="inline-flex h-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-3.5 text-xs font-medium text-[var(--brand-mint-ink)] transition-colors hover:bg-[var(--lg-surface-hover)] disabled:opacity-45"
              >
                <Sparkles className="h-4 w-4" />
                <span className="hidden sm:inline">@Eduhelp</span>
              </button>
              <input
                ref={composerRef}
                type="text"
                maxLength={1200}
                disabled={!canSendMessages}
                value={draft}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  setDraft(nextVal);
                  notifyTyping(Boolean(nextVal.trim()));
                }}
                placeholder={
                  !canSendMessages
                    ? 'Messaging is currently paused'
                    : `Message #${liveGroup.name} or tag @Eduhelp`
                }
                className="min-h-[44px] min-w-0 flex-1 rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-4 py-2 text-sm text-[var(--text-espresso)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-mint)] disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={sending || !draft.trim() || !canSendMessages}
                aria-label="Send message"
                className="inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full bg-[var(--lg-cta-bg)] text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)] disabled:opacity-45"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </div>
        </>
      )}
    </div>
  );
}

interface CreateStudyGroupModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (group: StudyGroup) => void | Promise<void>;
}

export function CreateStudyGroupModal({ open, onClose, onCreated }: CreateStudyGroupModalProps) {
  const { user, profile, isDemo } = useAuth();
  const { showToast } = useToast();

  const [name, setName] = useState('');
  const [topic, setTopic] = useState(DEFAULT_CATEGORIES[0].name);
  const [description, setDescription] = useState('');
  const [creating, setCreating] = useState(false);

  useBodyScrollLock(open, onClose);

  if (!open) return null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || isDemo) return;
    setCreating(true);
    try {
      const created = await createStudyGroup({
        name,
        topic,
        description,
        creatorId: user.uid,
        creatorName: profile?.displayName || user.displayName || 'Member',
        creatorAvatarUrl: profile?.avatarUrl || '',
      });
      showToast(`${created.name} created. Share its invite link to add members.`, 'success');
      setName('');
      setDescription('');
      onClose();
      await onCreated(created);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to create study group.', 'error');
    } finally {
      setCreating(false);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Start an invite-only study circle"
      onClick={onClose}
      className="ss-modal-overlay"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="lg-modal ss-modal-card max-w-md rounded-[24px] p-5 sm:p-6"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close modal"
          className="absolute right-4 top-4 inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-umber)] hover:bg-[var(--lg-surface-hover)]"
        >
          <X className="h-4 w-4" />
        </button>
        <p className="text-xs font-semibold text-[var(--brand-mint-ink)]">Invite-only Circle</p>
        <h3 className="mt-1 font-brand-display text-2xl font-bold text-[var(--text-espresso)]">
          Start a study group
        </h3>
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          Hidden from everyone else — only people with your invite link can join.
        </p>
        <form onSubmit={handleCreate} className="mt-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-[var(--text-umber)]">Circle name</label>
            <input
              type="text"
              required
              minLength={3}
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. design-critique or typescript-guild"
              className="mt-1 w-full rounded-xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-3.5 py-2.5 text-sm text-[var(--text-espresso)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-mint)]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-umber)]">Topic</label>
            <select
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-3 py-2.5 text-sm text-[var(--text-espresso)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-mint)]"
            >
              {DEFAULT_CATEGORIES.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-umber)]">
              What this group explores
            </label>
            <textarea
              required
              minLength={10}
              maxLength={400}
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Share what members discuss, review, or practice together here."
              className="mt-1 w-full rounded-xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-3.5 py-2.5 text-sm text-[var(--text-espresso)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-mint)]"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full border border-[var(--lg-border)] px-4 py-2 text-xs font-medium text-[var(--text-umber)] hover:bg-[var(--lg-surface-hover)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="rounded-full bg-[var(--lg-cta-bg)] px-5 py-2 text-xs font-semibold text-[var(--lg-cta-text)] hover:bg-[var(--lg-cta-hover)] disabled:opacity-50"
            >
              {creating ? 'Creating...' : 'Create circle'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}

interface JoinViaInviteModalProps {
  open: boolean;
  onClose: () => void;
  onSubmitCode: (code: string) => void;
}

export function JoinViaInviteModal({ open, onClose, onSubmitCode }: JoinViaInviteModalProps) {
  const [raw, setRaw] = useState('');
  const [error, setError] = useState('');

  useBodyScrollLock(open, onClose);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = extractInviteCode(raw);
    if (!code) {
      setError('Paste a valid SkillSwap circle invite link or code.');
      return;
    }
    setError('');
    setRaw('');
    onClose();
    onSubmitCode(code);
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Join a study group with an invite link"
      onClick={onClose}
      className="ss-modal-overlay"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="lg-modal ss-modal-card max-w-md rounded-[24px] p-5 sm:p-6"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close modal"
          className="absolute right-4 top-4 inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-umber)] hover:bg-[var(--lg-surface-hover)]"
        >
          <X className="h-4 w-4" />
        </button>
        <p className="text-xs font-semibold text-[var(--brand-mint-ink)]">Private Invite</p>
        <h3 className="mt-1 font-brand-display text-2xl font-bold text-[var(--text-espresso)]">
          Join with invite link
        </h3>
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          Paste the invite URL or code shared by a study group member.
        </p>
        <form onSubmit={handleSubmit} className="mt-5 space-y-3">
          <input
            type="text"
            required
            value={raw}
            onChange={(e) => {
              setRaw(e.target.value);
              if (error) setError('');
            }}
            placeholder="https://.../messages?invite=..."
            className="w-full rounded-xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-3.5 py-2.5 text-sm text-[var(--text-espresso)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-mint)]"
          />
          {error && <p className="text-xs text-[var(--lg-danger-text)]">{error}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full border border-[var(--lg-border)] px-4 py-2 text-xs font-medium text-[var(--text-umber)] hover:bg-[var(--lg-surface-hover)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-full bg-[var(--lg-cta-bg)] px-5 py-2 text-xs font-semibold text-[var(--lg-cta-text)] hover:bg-[var(--lg-cta-hover)]"
            >
              Preview invite
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
