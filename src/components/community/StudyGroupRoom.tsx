import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ExternalLink,
  Hash,
  LogOut,
  Send,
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
  createStudyGroup,
  deleteStudyGroup,
  getStudyGroupMembership,
  joinStudyGroup,
  leaveStudyGroup,
  listStudyGroupMembers,
  parseEduhelpQuestion,
  sendStudyGroupMessage,
  subscribeToStudyGroupMessages,
} from '@/src/services/communityService';
import type { StudyGroup, StudyGroupMember, StudyGroupMessage } from '@/src/types';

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
  onOpenInMessages?: (groupId: string) => void;
  onGroupUpdated?: (groupId: string) => void | Promise<void>;
  onGroupDeleted?: (groupId: string) => void | Promise<void>;
  onMembershipChanged?: (groupId: string, joined: boolean) => void;
}

export function StudyGroupRoom({
  group,
  onOpenAuth,
  onBack,
  backButtonClassName = 'lg:hidden',
  onOpenInMessages,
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
  const [joining, setJoining] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [aiThinkingGroupId, setAiThinkingGroupId] = useState<string | null>(null);
  const [showMembers, setShowMembers] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setShowMembers(false);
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
        requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }));
      },
      () => {
        setMessages([]);
      }
    );
  }, [group.id, user?.uid, isDemo, membership?.userId, isAdmin]);

  const handleJoin = async () => {
    if (!user || isDemo) {
      onOpenAuth();
      return;
    }
    setJoining(true);
    try {
      await joinStudyGroup({
        groupId: group.id,
        userId: user.uid,
        displayName: profile?.displayName || user.displayName || 'Member',
        avatarUrl: profile?.avatarUrl || '',
      });
      const [mine, memList] = await Promise.all([
        getStudyGroupMembership(group.id, user.uid),
        listStudyGroupMembers(group.id).catch(() => []),
      ]);
      setMembership(mine);
      setMembers(memList);
      onMembershipChanged?.(group.id, Boolean(mine));
      await onGroupUpdated?.(group.id);
      showToast(`Joined ${group.name}.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not join circle.', 'error');
    } finally {
      setJoining(false);
    }
  };

  const handleLeave = async () => {
    if (!user) return;
    setJoining(true);
    try {
      await leaveStudyGroup(group.id, user.uid);
      setMembership(null);
      setMessages([]);
      setShowMembers(false);
      onMembershipChanged?.(group.id, false);
      await onGroupUpdated?.(group.id);
      showToast(`Left ${group.name}.`, 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not leave circle.', 'error');
    } finally {
      setJoining(false);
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
          requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }));
          void (async () => {
            try {
              const idToken = await user.getIdToken();
              const aiRes = await askEduhelpAi({
                idToken,
                groupId,
                question: eduQuestion,
                context: recentContext,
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
      await deleteStudyGroup(group.id);
      showToast(`${group.name} removed.`, 'info');
      await onGroupDeleted?.(group.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to delete circle.', 'error');
    }
  };

  const canAccessRoom = Boolean(user && !isDemo && (membership || isAdmin));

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
            <h3 className="truncate text-sm font-semibold text-[var(--text-espresso)] sm:text-base">
              {group.name}
            </h3>
            <p className="truncate text-[11px] text-[var(--text-muted)]">
              {group.topic} · <span className="font-mono-tabular">{group.membersCount}</span> members
            </p>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {onOpenInMessages && (
            <button
              type="button"
              onClick={() => onOpenInMessages(group.id)}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-3 py-1 text-xs font-medium text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)]"
            >
              <ExternalLink className="h-3.5 w-3.5 text-[var(--brand-mint-ink)]" />
              <span className="hidden sm:inline">Open in Messages</span>
              <span className="sm:hidden">Inbox</span>
            </button>
          )}
          {canAccessRoom && (
            <button
              type="button"
              onClick={() => setShowMembers((v) => !v)}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-[var(--lg-border)] px-3 py-1 text-xs font-medium text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)]"
            >
              <Users className="h-3.5 w-3.5" />
              <span>Members</span>
            </button>
          )}
          {user && !isDemo && membership && membership.role !== 'owner' && (
            <button
              type="button"
              disabled={joining}
              onClick={() => void handleLeave()}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-full border border-[var(--lg-border)] px-3 py-1 text-xs font-medium text-[var(--text-umber)] transition-colors hover:bg-[var(--lg-surface-hover)] disabled:opacity-50"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Leave</span>
            </button>
          )}
          {(isAdmin || user?.uid === group.creatorId) && (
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
            <Hash className="h-6 w-6" />
          </span>
          <h4 className="mt-4 font-brand-display text-xl font-bold text-[var(--text-espresso)]">
            Join #{group.name}
          </h4>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-[var(--text-umber)]">
            {group.description}
          </p>
          <p className="mt-3 text-xs text-[var(--text-muted)]">
            Hosted by {group.creatorName} · <span className="font-mono-tabular">{group.messagesCount}</span> messages exchanged
          </p>
          <button
            type="button"
            disabled={joining}
            onClick={() => void handleJoin()}
            className="mt-6 inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-[var(--lg-cta-bg)] px-6 py-2 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)] disabled:opacity-50"
          >
            {joining ? 'Joining...' : user && !isDemo ? 'Join circle' : 'Sign in to join'}
          </button>
        </div>
      ) : (
        <>
          {/* Messages Stream */}
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-3.5 py-4 sm:px-5 sm:py-5">
            <div className="border-b border-[var(--lg-border)] pb-3.5 text-xs text-[var(--text-muted)]">
              <span className="font-semibold text-[var(--text-espresso)]">Circle brief:</span>{' '}
              {group.description}
            </div>
            {messages.length === 0 ? (
              <p className="py-10 text-center text-sm text-[var(--text-muted)]">
                Say hello and kick off the conversation in #{group.name}.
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
                        className={`mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed ${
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
            {aiThinkingGroupId === group.id && (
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
            )}
            <div ref={bottomRef} />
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
      showToast(`${created.name} circle created.`, 'success');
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
      aria-label="Start a study circle"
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
        <p className="text-xs font-semibold text-[var(--brand-mint-ink)]">New Circle</p>
        <h3 className="mt-1 font-brand-display text-2xl font-bold text-[var(--text-espresso)]">
          Start a study group
        </h3>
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
              placeholder="Share what learners discuss, review, or practice together here."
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
