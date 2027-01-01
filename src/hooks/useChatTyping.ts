import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { setChatTypingStatus, subscribeToChatTyping } from '@/src/services/firestoreService';
import type { ChatTypingStatus } from '@/src/types';

const TYPING_HEARTBEAT_MS = 3500;
const TYPING_IDLE_MS = 4500;
const TYPING_LOCAL_STALE_MS = 10000;
const TYPING_SERVER_STALE_MS = 20000;

function extractTimestampMs(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts) {
    try {
      return (ts as { toMillis: () => number }).toMillis();
    } catch {
      return 0;
    }
  }
  if (typeof ts === 'object' && ts !== null && 'seconds' in ts) {
    return ((ts as { seconds: number }).seconds || 0) * 1000;
  }
  if (typeof ts === 'number') return ts;
  return 0;
}

export interface ActiveTyper {
  userId: string;
  displayName: string;
}

interface UseChatTypingParams {
  collectionKind: 'conversations' | 'studyGroups';
  targetId: string | null | undefined;
  enabled: boolean;
  userId: string | null | undefined;
  displayName: string;
}

export function useChatTyping({
  collectionKind,
  targetId,
  enabled,
  userId,
  displayName,
}: UseChatTypingParams) {
  const [rawStatuses, setRawStatuses] = useState<ChatTypingStatus[]>([]);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const isTypingRef = useRef(false);
  const lastSentAtRef = useRef(0);
  const idleTimerRef = useRef<number | null>(null);
  const seenMapRef = useRef<Map<string, { serverMs: number; localMs: number }>>(new Map());

  const latestRef = useRef({
    collectionKind,
    targetId,
    enabled,
    userId,
    displayName,
  });
  latestRef.current = { collectionKind, targetId, enabled, userId, displayName };

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  const stopTyping = useCallback(() => {
    clearIdleTimer();
    const { collectionKind: kind, targetId: tid, userId: uid, displayName: name } = latestRef.current;
    if (isTypingRef.current && tid && uid) {
      isTypingRef.current = false;
      lastSentAtRef.current = 0;
      void setChatTypingStatus({
        collectionKind: kind,
        targetId: tid,
        userId: uid,
        displayName: name,
        typing: false,
      });
    }
  }, [clearIdleTimer]);

  const notifyTyping = useCallback(
    (hasText: boolean) => {
      const {
        collectionKind: kind,
        targetId: tid,
        enabled: isEnabled,
        userId: uid,
        displayName: name,
      } = latestRef.current;
      if (!isEnabled || !tid || !uid) return;

      if (!hasText) {
        stopTyping();
        return;
      }

      clearIdleTimer();
      idleTimerRef.current = window.setTimeout(() => {
        stopTyping();
      }, TYPING_IDLE_MS);

      const now = Date.now();
      if (!isTypingRef.current || now - lastSentAtRef.current >= TYPING_HEARTBEAT_MS) {
        isTypingRef.current = true;
        lastSentAtRef.current = now;
        void setChatTypingStatus({
          collectionKind: kind,
          targetId: tid,
          userId: uid,
          displayName: name,
          typing: true,
        });
      }
    },
    [clearIdleTimer, stopTyping]
  );

  // Subscribe to typing documents for the active chat and clean up our own typing state on switch/unmount
  useEffect(() => {
    seenMapRef.current.clear();
    if (!enabled || !targetId || !userId) {
      setRawStatuses([]);
      return;
    }

    const activeKind = collectionKind;
    const activeTargetId = targetId;
    const activeUserId = userId;
    const activeName = displayName;

    const unsubscribe = subscribeToChatTyping(activeKind, activeTargetId, (list) => {
      const now = Date.now();
      const nextMap = new Map<string, { serverMs: number; localMs: number }>();
      for (const item of list) {
        if (!item.typing || !item.userId || item.userId === activeUserId) continue;
        const serverMs = extractTimestampMs(item.updatedAt);
        const prev = seenMapRef.current.get(item.userId);
        if (prev && prev.serverMs === serverMs) {
          nextMap.set(item.userId, prev);
        } else {
          nextMap.set(item.userId, { serverMs, localMs: now });
        }
      }
      seenMapRef.current = nextMap;
      setNowTick(now);
      setRawStatuses(list);
    });

    const handlePageHide = () => {
      if (isTypingRef.current) {
        isTypingRef.current = false;
        lastSentAtRef.current = 0;
        void setChatTypingStatus({
          collectionKind: activeKind,
          targetId: activeTargetId,
          userId: activeUserId,
          displayName: activeName,
          typing: false,
        });
      }
    };

    window.addEventListener('pagehide', handlePageHide);
    return () => {
      window.removeEventListener('pagehide', handlePageHide);
      clearIdleTimer();
      unsubscribe();
      if (isTypingRef.current) {
        isTypingRef.current = false;
        lastSentAtRef.current = 0;
        void setChatTypingStatus({
          collectionKind: activeKind,
          targetId: activeTargetId,
          userId: activeUserId,
          displayName: activeName,
          typing: false,
        });
      }
    };
  }, [collectionKind, targetId, enabled, userId, clearIdleTimer]);

  const hasRemoteTypingCandidate = useMemo(
    () => rawStatuses.some((item) => item.typing && item.userId && item.userId !== userId),
    [rawStatuses, userId]
  );

  // Expire stale remote typing indicators even if a client disconnected abruptly
  useEffect(() => {
    if (!hasRemoteTypingCandidate) return;
    const timer = window.setInterval(() => {
      setNowTick(Date.now());
    }, 2000);
    return () => window.clearInterval(timer);
  }, [hasRemoteTypingCandidate]);

  const typingUsers = useMemo<ActiveTyper[]>(() => {
    if (!enabled || !userId) return [];
    const active: ActiveTyper[] = [];
    for (const item of rawStatuses) {
      if (!item.typing || !item.userId || item.userId === userId) continue;
      const seen = seenMapRef.current.get(item.userId);
      if (!seen) continue;
      const localFresh = nowTick - seen.localMs < TYPING_LOCAL_STALE_MS;
      const serverFresh =
        seen.serverMs === 0 || nowTick - seen.serverMs < TYPING_SERVER_STALE_MS;
      if (localFresh && serverFresh) {
        active.push({
          userId: item.userId,
          displayName: item.displayName || 'Member',
        });
      }
    }
    return active;
  }, [enabled, userId, rawStatuses, nowTick]);

  return { typingUsers, notifyTyping, stopTyping };
}
