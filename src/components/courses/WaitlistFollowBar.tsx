import React, { useState } from 'react';
import { Bell, BellRing, UserCheck, UserPlus } from 'lucide-react';
import { useToast } from '@/src/components/ui/Toast';
import {
  followCreator,
  joinCourseWaitlist,
  leaveCourseWaitlist,
  unfollowCreator,
} from '@/src/services/growthService';

export function FollowCreatorButton({
  creatorId,
  creatorName,
  userId,
  userName,
  isDemo,
  isFollowing,
  onToggle,
  onOpenAuth,
  compact = false,
}: {
  creatorId: string;
  creatorName: string;
  userId?: string | null;
  userName?: string;
  isDemo?: boolean;
  isFollowing: boolean;
  onToggle: (next: boolean) => void;
  onOpenAuth?: () => void;
  compact?: boolean;
}) {
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);

  if (!creatorId || creatorId === userId) return null;

  const handleClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!userId || isDemo) {
      onOpenAuth?.();
      showToast('Sign in to follow creators and get notified on new courses.', 'info');
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      if (isFollowing) {
        await unfollowCreator(creatorId, userId);
        onToggle(false);
        showToast(`Unfollowed ${creatorName}.`, 'info');
      } else {
        await followCreator({
          creatorId,
          creatorName,
          followerId: userId,
          followerName: userName || 'Learner',
        });
        onToggle(true);
        showToast(`Following ${creatorName}. You'll be notified when new courses launch.`, 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update follow status.', 'error');
    } finally {
      setBusy(false);
    }
  };

  if (compact) {
    return (
      <button
        type="button"
        disabled={busy}
        onClick={(e) => void handleClick(e)}
        className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-medium underline-offset-4 transition-colors hover:underline disabled:opacity-50 ${
          isFollowing ? 'text-[var(--brand-mint-ink)]' : 'text-[var(--brand-pine)]'
        }`}
      >
        {isFollowing ? <UserCheck className="h-3.5 w-3.5" /> : <UserPlus className="h-3.5 w-3.5" />}
        <span>{isFollowing ? 'Following' : 'Follow'}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      disabled={busy}
      onClick={(e) => void handleClick(e)}
      className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-4 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
        isFollowing
          ? 'border-[var(--lg-success-border)] bg-[var(--lg-success-bg)] text-[var(--lg-success-text)]'
          : 'border-[var(--lg-border)] bg-[var(--lg-surface)] text-[var(--text-espresso)] hover:bg-[var(--lg-surface-hover)]'
      }`}
    >
      {isFollowing ? <UserCheck className="h-3.5 w-3.5" /> : <UserPlus className="h-3.5 w-3.5" />}
      <span>{isFollowing ? 'Following' : 'Follow creator'}</span>
    </button>
  );
}

export function WaitlistNotifyButton({
  courseId,
  courseTitle,
  creatorId,
  userId,
  userName,
  isDemo,
  isWaitlisted,
  onToggle,
  onOpenAuth,
}: {
  courseId: string;
  courseTitle: string;
  creatorId: string;
  userId?: string | null;
  userName?: string;
  isDemo?: boolean;
  isWaitlisted: boolean;
  onToggle: (next: boolean) => void;
  onOpenAuth?: () => void;
}) {
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);

  const handleClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!userId || isDemo) {
      onOpenAuth?.();
      showToast('Sign in to get notified when this course goes live.', 'info');
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      if (isWaitlisted) {
        await leaveCourseWaitlist(courseId, userId);
        onToggle(false);
        showToast('Removed from waitlist.', 'info');
      } else {
        await joinCourseWaitlist({
          courseId,
          courseTitle,
          creatorId,
          userId,
          userName: userName || 'Learner',
        });
        onToggle(true);
        showToast("You're on the waitlist! We'll notify you when it's published.", 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update waitlist.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      disabled={busy}
      onClick={(e) => void handleClick(e)}
      className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-4 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
        isWaitlisted
          ? 'border-[var(--lg-success-border)] bg-[var(--lg-success-bg)] text-[var(--lg-success-text)]'
          : 'border-[var(--lg-border)] bg-[var(--lg-surface)] text-[var(--brand-pine)] hover:bg-[var(--lg-surface-hover)]'
      }`}
    >
      {isWaitlisted ? <BellRing className="h-3.5 w-3.5" /> : <Bell className="h-3.5 w-3.5" />}
      <span>{isWaitlisted ? 'Notifying' : 'Notify me'}</span>
    </button>
  );
}
