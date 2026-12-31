import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, CornerDownRight, Pin, Send, Trash2 } from 'lucide-react';
import { MemberAvatar } from '@/src/components/ui/MemberAvatar';
import { useToast } from '@/src/components/ui/Toast';
import {
  deleteLessonQuestion,
  listLessonQuestions,
  postLessonQuestion,
  togglePinLessonQuestion,
} from '@/src/services/growthService';
import type { LessonQuestion } from '@/src/types';

interface LessonQAPanelProps {
  courseId: string;
  lessonId: string;
  lessonOrder: number;
  creatorId: string;
  userId?: string | null;
  userName?: string;
  userAvatarUrl?: string;
  isOwner: boolean;
  isAdmin: boolean;
  isDemo: boolean;
  onOpenAuth?: () => void;
}

function formatRelativeTime(ts: unknown): string {
  const ms =
    ts && typeof (ts as { toMillis?: () => number }).toMillis === 'function'
      ? (ts as { toMillis: () => number }).toMillis()
      : 0;
  if (!ms) return 'just now';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 30) return `${diffDays}d ago`;
  return new Date(ms).toLocaleDateString();
}

export function LessonQAPanel({
  courseId,
  lessonId,
  lessonOrder,
  creatorId,
  userId,
  userName,
  userAvatarUrl,
  isOwner,
  isAdmin,
  isDemo,
  onOpenAuth,
}: LessonQAPanelProps) {
  const { showToast } = useToast();
  const [questions, setQuestions] = useState<LessonQuestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [replyingToId, setReplyingToId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [submittingReply, setSubmittingReply] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const canPost = Boolean(userId && !isDemo);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setReplyingToId(null);
    setReplyDraft('');
    listLessonQuestions(courseId, lessonId)
      .then((rows) => {
        if (active) setQuestions(rows);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [courseId, lessonId]);

  const { rootQuestions, repliesByParent } = useMemo(() => {
    const roots: LessonQuestion[] = [];
    const map = new Map<string, LessonQuestion[]>();
    for (const q of questions) {
      if (!q.parentId) {
        roots.push(q);
      } else {
        const list = map.get(q.parentId) || [];
        list.push(q);
        map.set(q.parentId, list);
      }
    }
    return { rootQuestions: roots, repliesByParent: map };
  }, [questions]);

  const handlePostQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canPost || !userId) {
      onOpenAuth?.();
      return;
    }
    const clean = draft.trim();
    if (clean.length < 2) {
      showToast('Write at least 2 characters.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const created = await postLessonQuestion({
        courseId,
        lessonId,
        creatorId,
        authorId: userId,
        authorName: userName || 'Learner',
        authorAvatarUrl: userAvatarUrl || '',
        body: clean,
        isInstructorReply: isOwner,
        notifyUserId: creatorId !== userId ? creatorId : undefined,
      });
      setQuestions((prev) => [...prev, created]);
      setDraft('');
      showToast('Question posted.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to post question.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePostReply = async (parent: LessonQuestion) => {
    if (!canPost || !userId) {
      onOpenAuth?.();
      return;
    }
    const clean = replyDraft.trim();
    if (clean.length < 2) {
      showToast('Write at least 2 characters.', 'error');
      return;
    }
    setSubmittingReply(true);
    try {
      const created = await postLessonQuestion({
        courseId,
        lessonId,
        creatorId,
        authorId: userId,
        authorName: userName || 'Learner',
        authorAvatarUrl: userAvatarUrl || '',
        parentId: parent.id,
        body: clean,
        isInstructorReply: isOwner,
        notifyUserId: parent.authorId !== userId ? parent.authorId : undefined,
      });
      setQuestions((prev) => [...prev, created]);
      setReplyDraft('');
      setReplyingToId(null);
      showToast('Reply posted.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to post reply.', 'error');
    } finally {
      setSubmittingReply(false);
    }
  };

  const handleTogglePin = async (item: LessonQuestion) => {
    if (!(isOwner || isAdmin) || busyId) return;
    setBusyId(item.id);
    try {
      const nextPinned = !item.isPinned;
      const nextInstructorFlag = nextPinned && isOwner ? true : item.isInstructorReply;
      await togglePinLessonQuestion(item.id, nextPinned, nextInstructorFlag);
      setQuestions((prev) => {
        const updated = prev.map((q) =>
          q.id === item.id
            ? { ...q, isPinned: nextPinned, isInstructorReply: nextInstructorFlag }
            : q
        );
        return [...updated].sort((a, b) => {
          if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
          return 0;
        });
      });
      showToast(nextPinned ? 'Pinned verified answer.' : 'Unpinned.', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update pin.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (item: LessonQuestion) => {
    if (busyId) return;
    setBusyId(item.id);
    try {
      await deleteLessonQuestion(item.id);
      setQuestions((prev) => prev.filter((q) => q.id !== item.id && q.parentId !== item.id));
      showToast('Removed comment.', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to remove comment.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const renderMessage = (item: LessonQuestion, isReply = false) => {
    const canDelete = Boolean(userId && (userId === item.authorId || isOwner || isAdmin));
    const canPin = Boolean(isOwner || isAdmin);
    return (
      <div
        key={item.id}
        className={`flex gap-3 ${
          item.isPinned
            ? 'rounded-2xl bg-[var(--lg-success-bg)] p-4'
            : isReply
            ? 'py-3'
            : 'py-4'
        }`}
      >
        <MemberAvatar
          name={item.authorName}
          seed={item.authorId}
          src={item.authorAvatarUrl}
          size={isReply ? 28 : 34}
          interactive={false}
          className="mt-0.5 shrink-0"
        />

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
              <span className="truncate font-semibold text-[var(--text-espresso)]">
                {item.authorName}
              </span>
              {item.isInstructorReply && (
                <span className="inline-flex items-center gap-1 font-medium text-[var(--brand-mint-ink)]">
                  <CheckCircle2 className="h-3 w-3" />
                  Instructor
                </span>
              )}
              {item.isPinned && (
                <span className="inline-flex items-center gap-1 font-medium text-[var(--brand-pine)]">
                  <Pin className="h-3 w-3" />
                  Pinned answer
                </span>
              )}
              <span className="text-[var(--text-muted)]">
                {formatRelativeTime(item.createdAt)}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {canPin && (
                <button
                  type="button"
                  disabled={busyId === item.id}
                  onClick={() => void handleTogglePin(item)}
                  title={item.isPinned ? 'Unpin' : 'Pin verified answer'}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--lg-surface-hover)] hover:text-[var(--brand-pine)] disabled:opacity-40"
                >
                  <Pin className="h-3.5 w-3.5" />
                </button>
              )}
              {canDelete && (
                <button
                  type="button"
                  disabled={busyId === item.id}
                  onClick={() => void handleDelete(item)}
                  title="Delete comment"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--lg-danger-bg)] hover:text-[var(--lg-danger-text)] disabled:opacity-40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <p className="mt-1.5 max-w-prose whitespace-pre-line break-words text-sm leading-relaxed text-[var(--text-espresso)]">
            {item.body}
          </p>

          {!isReply && (
            <button
              type="button"
              onClick={() => {
                if (!canPost) {
                  onOpenAuth?.();
                  return;
                }
                setReplyingToId(replyingToId === item.id ? null : item.id);
                setReplyDraft('');
              }}
              className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-[var(--brand-pine)] hover:underline"
            >
              <CornerDownRight className="h-3.5 w-3.5" />
              Reply
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <section className="min-w-0 border-t border-[var(--lg-border)] pt-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="font-serif-display text-base font-semibold text-[var(--text-espresso)]">
          Lesson {lessonOrder} Q&amp;A
        </h4>
        <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
          {rootQuestions.length} {rootQuestions.length === 1 ? 'question' : 'questions'}
        </span>
      </div>

      {/* Clean Editorial Composer */}
      {canPost ? (
        <form onSubmit={(e) => void handlePostQuestion(e)} className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:items-end">
          <textarea
            rows={2}
            maxLength={1200}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={
              isOwner
                ? 'Share a clarification or extra tip for learners...'
                : 'Ask a question about this lesson...'
            }
            className="min-h-[44px] flex-1 resize-none rounded-xl border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] px-3.5 py-2.5 text-sm leading-relaxed text-[var(--text-espresso)] focus:outline-none"
          />
          <button
            type="submit"
            disabled={submitting || draft.trim().length < 2}
            className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--lg-cta-bg)] px-5 py-2 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)] disabled:opacity-45"
          >
            <Send className="h-3.5 w-3.5" />
            {submitting ? 'Posting...' : 'Post'}
          </button>
        </form>
      ) : (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--lg-border)] pb-3 text-sm text-[var(--text-umber)]">
          <span>Sign in to ask questions or reply to this lesson.</span>
          {onOpenAuth && (
            <button
              type="button"
              onClick={onOpenAuth}
              className="whitespace-nowrap font-semibold text-[var(--brand-pine)] hover:underline"
            >
              Sign in
            </button>
          )}
        </div>
      )}

      {/* Open Hairline-Divided Threads */}
      <div className="mt-4 divide-y divide-[var(--lg-border)]">
        {loading ? (
          <p className="py-4 text-sm text-[var(--text-muted)]">Loading discussion...</p>
        ) : rootQuestions.length === 0 ? (
          <p className="py-5 text-sm text-[var(--text-muted)]">
            No questions yet. Ask something above to start the conversation.
          </p>
        ) : (
          rootQuestions.map((q) => {
            const replies = repliesByParent.get(q.id) || [];
            return (
              <div key={q.id} className="py-1">
                {renderMessage(q, false)}

                {replies.length > 0 && (
                  <div className="ml-10 divide-y divide-[var(--lg-border)] sm:ml-12">
                    {replies.map((r) => renderMessage(r, true))}
                  </div>
                )}

                {replyingToId === q.id && (
                  <div className="mb-3 ml-10 flex flex-col gap-2 sm:ml-12 sm:flex-row sm:items-center">
                    <input
                      type="text"
                      maxLength={1200}
                      value={replyDraft}
                      onChange={(e) => setReplyDraft(e.target.value)}
                      placeholder="Write a helpful reply..."
                      className="min-h-[40px] flex-1 rounded-xl border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] px-3.5 py-2 text-sm text-[var(--text-espresso)] focus:outline-none"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={submittingReply || replyDraft.trim().length < 2}
                        onClick={() => void handlePostReply(q)}
                        className="min-h-[38px] whitespace-nowrap rounded-full bg-[var(--lg-cta-bg)] px-4 py-1.5 text-xs font-semibold text-[var(--lg-cta-text)] hover:bg-[var(--lg-cta-hover)] disabled:opacity-45"
                      >
                        {submittingReply ? 'Sending...' : 'Reply'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setReplyingToId(null);
                          setReplyDraft('');
                        }}
                        className="min-h-[38px] whitespace-nowrap px-3 py-1.5 text-xs font-medium text-[var(--text-umber)] hover:text-[var(--text-espresso)]"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
