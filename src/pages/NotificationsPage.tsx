import React, { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Bell,
  BookOpen,
  CheckCheck,
  Coins,
  MessageSquare,
  Trash2,
} from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import { useToast } from '@/src/components/ui/Toast';
import {
  deleteNotification,
  markAllNotificationsRead,
  markNotificationRead,
} from '@/src/services/firestoreService';
import type { AppPage } from '@/src/components/layout/TopNav';
import type { AppNotification } from '@/src/types';

interface NotificationsPageProps {
  onNavigate: (page: AppPage) => void;
  onOpenAuth: () => void;
}

type NotificationFilter = 'all' | 'unread';

function toEpochMs(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'object') {
    const maybe = value as { toMillis?: () => number; seconds?: number; _seconds?: number };
    if (typeof maybe.toMillis === 'function') {
      try {
        return maybe.toMillis();
      } catch {
        // fall through to seconds field
      }
    }
    const secs = typeof maybe.seconds === 'number' ? maybe.seconds : maybe._seconds;
    if (typeof secs === 'number') return secs * 1000;
  }
  return 0;
}

function formatRelativeTime(value: unknown): string {
  const ms = toEpochMs(value);
  if (!ms) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 172800) return 'Yesterday';
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function getNotificationMeta(type: AppNotification['type']): {
  icon: React.ComponentType<{ className?: string }>;
  targetPage: AppPage | null;
  label: string;
} {
  switch (type) {
    case 'message':
      return { icon: MessageSquare, targetPage: 'messages', label: 'Message' };
    case 'swap':
      return { icon: ArrowLeftRight, targetPage: 'messages', label: 'Skill swap' };
    case 'course':
      return { icon: BookOpen, targetPage: 'courses', label: 'Course' };
    case 'reward':
      return { icon: Coins, targetPage: 'wallet', label: 'Rewards' };
    default:
      return { icon: Bell, targetPage: null, label: 'Update' };
  }
}

export function NotificationsPage({ onNavigate, onOpenAuth }: NotificationsPageProps) {
  const { user, isDemo, notifications } = useAuth();
  const { showToast } = useToast();
  const [filter, setFilter] = useState<NotificationFilter>('all');
  const [markingAll, setMarkingAll] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const unreadNotifications = useMemo(
    () => notifications.filter((n) => !n.read),
    [notifications]
  );

  const visibleNotifications = useMemo(
    () => (filter === 'unread' ? unreadNotifications : notifications),
    [filter, notifications, unreadNotifications]
  );

  if (!user || isDemo) {
    return (
      <div className="mx-auto w-full max-w-3xl min-w-0 px-4 py-14 pb-24 sm:px-6 sm:py-20 md:pb-16">
        <div className="border-b border-[var(--lg-border)] pb-12 text-center">
          <div className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] text-[var(--brand-pine)]">
            <Bell className="h-5 w-5" />
          </div>
          <h1 className="text-3xl font-semibold tracking-[-0.03em] text-[var(--text-espresso)] sm:text-4xl">
            Notifications
          </h1>
          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-[var(--text-umber)]">
            Sign in to view your messages, skill swap requests, course approvals, and reward updates.
          </p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="mt-7 rounded-full bg-[var(--lg-cta-bg)] px-7 py-2.5 text-sm font-medium text-[var(--lg-cta-text)] transition-opacity hover:opacity-90"
          >
            Sign In
          </button>
        </div>
      </div>
    );
  }

  const handleMarkAllRead = async () => {
    if (!unreadNotifications.length || markingAll) return;
    setMarkingAll(true);
    try {
      await markAllNotificationsRead(unreadNotifications.map((n) => n.id));
      showToast('All notifications marked as read.', 'success');
    } catch {
      showToast('Could not mark notifications as read.', 'error');
    } finally {
      setMarkingAll(false);
    }
  };

  const handleMarkOneRead = async (notification: AppNotification) => {
    if (notification.read || busyId === notification.id) return;
    setBusyId(notification.id);
    try {
      await markNotificationRead(notification.id);
    } catch {
      showToast('Could not update notification.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (notification: AppNotification) => {
    if (busyId === notification.id) return;
    setBusyId(notification.id);
    try {
      await deleteNotification(notification.id);
    } catch {
      showToast('Could not remove notification.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenNotification = (notification: AppNotification) => {
    const meta = getNotificationMeta(notification.type);
    if (!notification.read) {
      void markNotificationRead(notification.id).catch(() => {});
    }
    if (meta.targetPage) {
      onNavigate(meta.targetPage);
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl min-w-0 px-4 py-10 pb-28 sm:px-6 sm:py-14 md:pb-16">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-[var(--lg-border)] pb-6 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-3xl font-semibold tracking-[-0.03em] text-[var(--text-espresso)] sm:text-4xl">
            Notifications
          </h1>
          <p className="mt-1.5 text-sm text-[var(--text-umber)]">
            {unreadNotifications.length > 0
              ? `You have ${unreadNotifications.length} unread update${unreadNotifications.length === 1 ? '' : 's'}.`
              : 'You’re all caught up.'}
          </p>
        </div>

        {unreadNotifications.length > 0 && (
          <button
            type="button"
            disabled={markingAll}
            onClick={() => void handleMarkAllRead()}
            className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 self-start rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] px-4 py-1.5 text-xs font-medium text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)] disabled:opacity-50 sm:self-auto"
          >
            <CheckCheck className="h-3.5 w-3.5 text-[var(--brand-pine)]" />
            {markingAll ? 'Marking...' : 'Mark all read'}
          </button>
        )}
      </div>

      {/* Filter Tabs */}
      <div className="flex items-center gap-6 border-b border-[var(--lg-border)]">
        <button
          type="button"
          onClick={() => setFilter('all')}
          className={`relative py-3 text-sm font-medium transition-colors ${
            filter === 'all'
              ? 'text-[var(--text-espresso)]'
              : 'text-[var(--text-muted)] hover:text-[var(--text-espresso)]'
          }`}
        >
          All
          <span className="font-mono-tabular ml-1.5 text-xs text-[var(--text-muted)]">
            {notifications.length}
          </span>
          {filter === 'all' && (
            <span className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-[var(--brand-pine)]" />
          )}
        </button>

        <button
          type="button"
          onClick={() => setFilter('unread')}
          className={`relative py-3 text-sm font-medium transition-colors ${
            filter === 'unread'
              ? 'text-[var(--text-espresso)]'
              : 'text-[var(--text-muted)] hover:text-[var(--text-espresso)]'
          }`}
        >
          Unread
          <span className="font-mono-tabular ml-1.5 text-xs text-[var(--text-muted)]">
            {unreadNotifications.length}
          </span>
          {filter === 'unread' && (
            <span className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-[var(--brand-pine)]" />
          )}
        </button>
      </div>

      {/* Notification List */}
      {visibleNotifications.length === 0 ? (
        <div className="px-6 py-16 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] text-[var(--text-muted)]">
            <Bell className="h-5 w-5" />
          </div>
          <p className="mt-4 text-base font-semibold text-[var(--text-espresso)]">
            {filter === 'unread' ? 'No unread notifications' : 'No notifications yet'}
          </p>
          <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-[var(--text-umber)]">
            {filter === 'unread'
              ? 'Switch back to All to browse earlier activity.'
              : 'Updates about your messages, skill swaps, courses, and rewards will appear here.'}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[var(--lg-border)]">
          {visibleNotifications.map((notification) => {
            const meta = getNotificationMeta(notification.type);
            const Icon = meta.icon;
            const timeLabel = formatRelativeTime(notification.createdAt);
            const isBusy = busyId === notification.id;

            return (
              <article
                key={notification.id}
                className={`group flex items-start gap-3.5 px-2 py-4 transition-colors sm:gap-4 sm:px-3 ${
                  notification.read
                    ? 'hover:bg-[var(--lg-surface-subtle)]/50'
                    : 'bg-[var(--lg-surface-subtle)]/75 hover:bg-[var(--lg-surface-subtle)]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => handleOpenNotification(notification)}
                  className="flex min-w-0 flex-1 items-start gap-3.5 text-left sm:gap-4"
                >
                  <div
                    className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                      notification.read
                        ? 'border-[var(--lg-border)] bg-[var(--lg-surface)] text-[var(--text-muted)]'
                        : 'border-[var(--brand-pine)]/25 bg-[var(--lg-surface)] text-[var(--brand-pine)]'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      {!notification.read && (
                        <span
                          aria-label="Unread"
                          className="h-2 w-2 shrink-0 rounded-full bg-[#FF5A36]"
                        />
                      )}
                      <h2
                        className={`text-sm leading-snug ${
                          notification.read
                            ? 'font-medium text-[var(--text-umber)]'
                            : 'font-semibold text-[var(--text-espresso)]'
                        }`}
                      >
                        {notification.title}
                      </h2>
                    </div>

                    <p className="mt-1 text-xs leading-relaxed text-[var(--text-umber)]">
                      {notification.body}
                    </p>

                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
                      <span>{meta.label}</span>
                      {timeLabel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-tabular">{timeLabel}</span>
                        </>
                      )}
                    </div>
                  </div>
                </button>

                <div className="flex shrink-0 items-center gap-1 pt-0.5">
                  {!notification.read && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleMarkOneRead(notification)}
                      className="rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-[var(--brand-pine)] transition-colors hover:bg-[var(--lg-surface-hover)] disabled:opacity-50"
                    >
                      Mark read
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleDelete(notification)}
                    aria-label="Delete notification"
                    title="Delete notification"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--lg-surface-hover)] hover:text-[#A1452C] disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
