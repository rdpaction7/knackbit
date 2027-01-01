import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Check,
  Copy,
  Hash,
  Link2,
  Lock,
  LogOut,
  RefreshCw,
  Send,
  Settings,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import { useToast } from '@/src/components/ui/Toast';
import { MemberAvatar } from '@/src/components/ui/MemberAvatar';
import { useBodyScrollLock } from '@/src/hooks/useBodyScrollLock';
import { DEFAULT_CATEGORIES } from '@/src/lib/constants';
import {
  askEduhelpAi,
  buildStudyGroupInviteUrl,
  createStudyGroup,
  deleteStudyGroup,
  extractInviteCode,
  getStudyGroupMembership,
  leaveStudyGroup,
  listStudyGroupMembers,
  parseEduhelpQuestion,
  rotateStudyGroupInvite,
  sendStudyGroupMessage,
  subscribeToStudyGroupMessages,
  updateStudyGroupInvitePolicy,
} from '@/src/services/communityService';
import type {
  StudyGroup,
  StudyGroupInvitePolicy,
  StudyGroupMember,
  StudyGroupMessage,
} from '@/src/types';

function formatMessageTime(ts: unknown): string {
  if (!ts) return '';
  let ms = 0;
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts) {
    ms = (ts as { toMillis: () => number }).toMillis();
  } else if (typeof ts === 'object' && ts !== null && 'seconds' in ts) {
    ms = ((ts as { seconds: number }).seconds || 0) * 1000;
  } else if (typeof ts === 'number') {
    ms = ts;
  }
  if (!ms) return '';
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function renderMessageWithMentions(text: string): React.ReactNode {
  const parts = text.split(/(@eduhelp\b)/gi);
  if (parts.length === 1) return text;
  return parts.map((part, idx) =>
    /^@eduhelp$/i.test(part) ? (
      <span key={idx} className="font-semibold text-[var(--brand-mint-ink)]">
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

  const [membership, setMembership] = useState<StudyGroupMember | null>(null);
  const [members, setMembers] = useState<StudyGroupMember[]>([]);
  const [messages, setMessages] = useState<StudyGroupMessage[]>([]);
  const [checkingAccess, setCheckingAccess] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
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

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLInputElement | null>(null);

  const scrollToLatest = () => {
    requestAnimationFrame(() => {
      const el = scrollContainerRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  };

  useEffect(() => {
    setLocalInviteCode(group.inviteCode || '');
  }, [group.id, group.inviteCode]);

  useEffect(() => {
    setLocalInvitePolicy(group.invitePolicy || 'anyone');
  }, [group.id, group.invitePolicy]);

  useEffect(() => {
    setShowMembers(false);
    setShowInvite(false);
    setShowSettings(false);
    setCopiedInvite(false);
    setDraft('');
  }, [group.id]);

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

  // Real-time chat stream — strictly gated on active membership or admin
  useEffect(() => {
    if (!user || isDemo || (!membership && !isAdmin)) {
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
  }, [group.id, user?.uid, isDemo, membership?.userId, isAdmin]);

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
    if (!user || user.uid !== group.creatorId) return;
    setRotatingInvite(true);
    try {
      const newCode = await rotateStudyGroupInvite({
        ...group,
        inviteCode: localInviteCode || group.inviteCode,
      });
      setLocalInviteCode(newCode);
      showToast(
        localInviteCode ? 'New invite link generated. Previous link revoked.' : 'Invite link created.',
        'success'
      );
      await onGroupUpdated?.(group.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update invite link.', 'error');
    } finally {
      setRotatingInvite(false);
    }
  };

  const handleChangeInvitePolicy = async (policy: StudyGroupInvitePolicy) => {
    if (!user || user.uid !== group.creatorId || savingPolicy || policy === localInvitePolicy) {
      return;
    }
    const previousPolicy = localInvitePolicy;
    setLocalInvitePolicy(policy);
    setSavingPolicy(policy);
    try {
      const res = await updateStudyGroupInvitePolicy({
        group: {
          ...group,
          inviteCode: localInviteCode || group.inviteCode,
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
      await onGroupUpdated?.(group.id);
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
      showToast(`Left ${group.name}.`, 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not leave circle.', 'error');
    } finally {
      setLeaving(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || isDemo || !draft.trim()) return;
    setSending(true);
    const groupId = group.id;
    const senderName = profile?.displayName || user.displayName || 'Member';
    const text = draft.trim();
    const recentContext = messages.slice(-6).map((m) => ({
      senderName: m.senderName,
      text: m.text,
    }));
    setDraft('');
    try {
      await sendStudyGroupMessage({
        groupId,
        senderId: user.uid,
        senderName,
        senderAvatarUrl: profile?.avatarUrl || '',
        text,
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
    composerRef.current?.focus();
  };

  const handleDeleteGroup = async () => {
    try {
      await deleteStudyGroup({
        ...group,
        inviteCode: localInviteCode || group.inviteCode,
      });
      showToast(`${group.name} removed.`, 'info');
      await onGroupDeleted?.(group.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to delete circle.', 'error');
    }
  };

  const isGroupOwner = Boolean(user && user.uid === group.creatorId);
  const canAccessRoom = Boolean(user && !isDemo && (membership || isAdmin));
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

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      {/* Room Header */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-b border-[var(--lg-border)] px-3.5 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
          {onBack && (
            <button
              type="button"
              aria-label="Back to list"
              onClick={onBack}
              className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--lg-border)] text-[var(--text-espresso)] hover:bg-[var(--lg-surface-hover)] ${backButtonClassName}`}
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] text-[var(--brand-mint-ink)]">
            <Hash className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h3 className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-[var(--text-espresso)] sm:text-base">
              <span className="truncate">{group.name}</span>
              <Lock className="h-3 w-3 shrink-0 text-[var(--text-muted)]" aria-label={policyBadgeLabel} />
            </h3>
            <p className="truncate text-[11px] text-[var(--text-muted)]">
              {group.topic} · {policyBadgeLabel} · <span className="font-mono-tabular">{group.membersCount}</span> members
            </p>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {canShareInvite && (
            <button
              type="button"
              onClick={() => {
                setShowInvite((v) => !v);
                setShowMembers(false);
                setShowSettings(false);
              }}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                showInvite
                  ? 'border-[var(--brand-mint)] bg-[var(--lg-surface-subtle)] text-[var(--text-espresso)]'
                  : 'border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] text-[var(--text-espresso)] hover:bg-[var(--lg-surface-hover)]'
              }`}
            >
              <Link2 className="h-3.5 w-3.5 text-[var(--brand-mint-ink)]" />
              <span>Invite</span>
            </button>
          )}
          {canAccessRoom && (
            <button
              type="button"
              onClick={() => {
                setShowMembers((v) => !v);
                setShowInvite(false);
                setShowSettings(false);
              }}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                showMembers
                  ? 'border-[var(--brand-mint)] bg-[var(--lg-surface-subtle)] text-[var(--text-espresso)]'
                  : 'border-[var(--lg-border)] text-[var(--text-espresso)] hover:bg-[var(--lg-surface-hover)]'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              <span>Members</span>
            </button>
          )}
          {user && !isDemo && membership && membership.role !== 'owner' && (
            <button
              type="button"
              disabled={leaving}
              onClick={() => void handleLeave()}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-full border border-[var(--lg-border)] px-3 py-1 text-xs font-medium text-[var(--text-umber)] transition-colors hover:bg-[var(--lg-surface-hover)] disabled:opacity-50"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Leave</span>
            </button>
          )}
          {isGroupOwner && (
            <button
              type="button"
              aria-label="Circle invite settings"
              title="Circle settings"
              aria-expanded={showSettings}
              onClick={() => {
                setShowSettings((v) => !v);
                setShowInvite(false);
                setShowMembers(false);
              }}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${
                showSettings
                  ? 'border-[var(--brand-mint)] bg-[var(--lg-surface-subtle)] text-[var(--brand-mint-ink)]'
                  : 'border-[var(--lg-border)] text-[var(--text-umber)] hover:bg-[var(--lg-surface-hover)] hover:text-[var(--text-espresso)]'
              }`}
            >
              <Settings className="h-3.5 w-3.5" />
            </button>
          )}
          {(isAdmin || isGroupOwner) && (
            <button
              type="button"
              aria-label={`Delete ${group.name}`}
              onClick={() => void handleDeleteGroup()}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--lg-border)] text-[var(--lg-danger-text)] transition-colors hover:bg-[var(--lg-danger-bg)]"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Owner-only Circle Settings Drawer */}
      {showSettings && isGroupOwner && (
        <div className="shrink-0 border-b border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-4 py-3 sm:px-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-[var(--text-espresso)]">
                Invite permissions
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">
                Choose who can invite new members to #{group.name}.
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
              ? `Owner-only mode is on. Only you can view this link, and anyone you share it with can join #${group.name}.`
              : `Only people with this active link can view and join #${group.name}. Resetting revokes the old link immediately.`}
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
              <span>{m.displayName}</span>
            </span>
          ))}
        </div>
      )}

      {/* Access gate or live chat */}
      {checkingAccess && !isAdmin ? (
        <div className="flex flex-1 items-center justify-center px-6 py-16 text-xs text-[var(--text-muted)]">
          Checking circle membership...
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
            You need a valid invite link from a member to join #{group.name}.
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
            className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-3.5 py-4 sm:px-5 sm:py-5"
          >
            <div className="border-b border-[var(--lg-border)] pb-3.5 text-xs text-[var(--text-muted)]">
              <span className="font-semibold text-[var(--text-espresso)]">Circle brief:</span>{' '}
              {group.description}
            </div>
            {messages.length === 0 ? (
              <p className="py-10 text-center text-sm text-[var(--text-muted)]">
                Say hello and kick off the conversation in #{group.name}.
                {canShareInvite ? ' Share the invite link above to bring others in.' : ''}
              </p>
            ) : (
              messages.map((msg) => {
                const isMine = msg.senderId === user?.uid;
                const isAiMsg = Boolean(msg.isAi);
                return (
                  <div
                    key={msg.id}
                    className={`flex items-start gap-3 ${
                      isAiMsg ? 'rounded-2xl border px-3.5 py-3' : ''
                    }`}
                    style={
                      isAiMsg
                        ? {
                            backgroundColor: 'var(--lg-success-bg)',
                            borderColor: 'var(--lg-success-border)',
                          }
                        : undefined
                    }
                  >
                    {isAiMsg ? (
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
                    ) : (
                      <MemberAvatar
                        name={msg.senderName}
                        seed={msg.senderId}
                        src={msg.senderAvatarUrl}
                        size={32}
                        interactive={false}
                        className="mt-0.5 shrink-0"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <span
                          className={`text-xs font-semibold ${
                            isAiMsg
                              ? ''
                              : isMine
                                ? 'text-[var(--brand-mint-ink)]'
                                : 'text-[var(--text-espresso)]'
                          }`}
                          style={isAiMsg ? { color: 'var(--lg-success-text)' } : undefined}
                        >
                          {isAiMsg ? 'EduHelp AI' : msg.senderName}
                        </span>
                        {isAiMsg && (
                          <span className="text-[11px] text-[var(--text-umber)]">
                            Gemma 4{msg.replyToSender ? ` · for ${msg.replyToSender}` : ''}
                          </span>
                        )}
                        <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                          {formatMessageTime(msg.createdAt)}
                        </span>
                      </div>
                      <p
                        className={`mt-1 whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm leading-relaxed ${
                          isAiMsg ? 'text-[var(--text-espresso)]' : 'text-[var(--text-umber)]'
                        }`}
                      >
                        {isAiMsg ? msg.text : renderMessageWithMentions(msg.text)}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
            {streamingAiReply &&
            streamingAiReply.groupId === group.id &&
            streamingAiReply.text ? (
              <div
                className="flex items-start gap-3 rounded-2xl border px-3.5 py-3"
                style={{
                  backgroundColor: 'var(--lg-success-bg)',
                  borderColor: 'var(--lg-success-border)',
                }}
              >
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
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span
                      className="text-xs font-semibold"
                      style={{ color: 'var(--lg-success-text)' }}
                    >
                      EduHelp AI
                    </span>
                    <span className="text-[11px] text-[var(--text-umber)]">
                      Gemma 4 · for {streamingAiReply.replyToSender} · Streaming…
                    </span>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm leading-relaxed text-[var(--text-espresso)]">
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
                <div
                  className="flex items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-xs text-[var(--text-umber)]"
                  style={{
                    backgroundColor: 'var(--lg-surface-subtle)',
                    borderColor: 'var(--lg-border)',
                  }}
                >
                  <span
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
                    style={{
                      backgroundColor: 'var(--lg-success-bg)',
                      color: 'var(--lg-success-text)',
                    }}
                  >
                    <Sparkles className="h-3.5 w-3.5 animate-pulse" />
                  </span>
                  <span>EduHelp AI is thinking with Gemma 4…</span>
                </div>
              )
            )}
          </div>

          {/* Live Message Composer */}
          <div className="shrink-0 border-t border-[var(--lg-border)] bg-[var(--lg-surface)] px-3.5 py-3 sm:px-5">
            <form onSubmit={handleSend} className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                onClick={handleInsertEduhelp}
                title="Tag @Eduhelp AI tutor"
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--brand-mint-ink)] transition-colors hover:bg-[var(--lg-surface-hover)]"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">@Eduhelp</span>
              </button>
              <input
                ref={composerRef}
                type="text"
                maxLength={1200}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={`Message #${group.name} or @Eduhelp your question`}
                className="min-h-[42px] min-w-0 flex-1 rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-4 py-2 text-sm text-[var(--text-espresso)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-mint)]"
              />
              <button
                type="submit"
                disabled={sending || !draft.trim()}
                aria-label="Send message"
                className="inline-flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full bg-[var(--lg-cta-bg)] text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)] disabled:opacity-45"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
            <p className="mt-1.5 pl-1 text-[11px] text-[var(--text-muted)]">
              Tag <span className="font-medium text-[var(--text-umber)]">@Eduhelp</span> followed by any question for an AI reply inside this circle.
            </p>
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
