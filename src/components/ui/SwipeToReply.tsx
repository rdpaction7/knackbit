import React, { useRef, useState } from 'react';
import { CornerUpLeft, Reply, X } from 'lucide-react';

export interface ReplyTarget {
  id: string;
  senderName: string;
  text: string;
}

interface SwipeToReplyWrapperProps {
  children: React.ReactNode;
  onReply: () => void;
  disabled?: boolean;
  highlighted?: boolean;
  domId?: string;
  alignRight?: boolean;
}

const SWIPE_TRIGGER_PX = 46;
const SWIPE_MAX_PX = 68;

export function SwipeToReplyWrapper({
  children,
  onReply,
  disabled = false,
  highlighted = false,
  domId,
  alignRight = false,
}: SwipeToReplyWrapperProps) {
  const [offsetX, setOffsetX] = useState(0);
  const [dragging, setDragging] = useState(false);

  const startXRef = useRef(0);
  const startYRef = useRef(0);
  const lockedHorizontalRef = useRef(false);
  const rejectedRef = useRef(false);
  const triggeredRef = useRef(false);
  const activePointerIdRef = useRef<number | null>(null);

  const resetSwipe = () => {
    activePointerIdRef.current = null;
    lockedHorizontalRef.current = false;
    rejectedRef.current = false;
    setDragging(false);
    setOffsetX(0);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const tag = (e.target as HTMLElement | null)?.closest('button, a, input, textarea, video, audio');
    if (tag) return;

    activePointerIdRef.current = e.pointerId;
    startXRef.current = e.clientX;
    startYRef.current = e.clientY;
    lockedHorizontalRef.current = false;
    rejectedRef.current = false;
    triggeredRef.current = false;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || activePointerIdRef.current !== e.pointerId || rejectedRef.current) return;
    const dx = e.clientX - startXRef.current;
    const dy = e.clientY - startYRef.current;

    if (!lockedHorizontalRef.current) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        rejectedRef.current = true;
        return;
      }
      if (dx > 10 && dx > Math.abs(dy) * 1.25) {
        lockedHorizontalRef.current = true;
        setDragging(true);
      } else {
        if (dx < -10) rejectedRef.current = true;
        return;
      }
    }

    if (dx <= 0) {
      setOffsetX(0);
      return;
    }

    const damped = Math.min(SWIPE_MAX_PX, dx * 0.72);
    setOffsetX(damped);
    if (damped >= SWIPE_TRIGGER_PX && !triggeredRef.current) {
      triggeredRef.current = true;
    }
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    const shouldReply = lockedHorizontalRef.current && offsetX >= SWIPE_TRIGGER_PX * 0.8;
    resetSwipe();
    if (shouldReply && !disabled) {
      onReply();
    }
  };

  const progress = Math.min(1, offsetX / SWIPE_TRIGGER_PX);

  return (
    <div
      id={domId}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      className={`group/msg relative touch-pan-y select-text rounded-2xl transition-colors duration-300 ${
        highlighted ? 'bg-[var(--brand-mint)]/14 ring-1 ring-[var(--brand-mint)]/45' : ''
      }`}
    >
      {/* Left swipe indicator pill revealed when sliding right */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] text-[var(--brand-mint-ink)] shadow-sm transition-transform"
        style={{
          opacity: progress,
          transform: `translateY(-50%) scale(${0.65 + progress * 0.35})`,
        }}
      >
        <CornerUpLeft className="h-3.5 w-3.5" />
      </div>

      {/* Sliding content container */}
      <div
        className={dragging ? '' : 'transition-transform duration-200 ease-out'}
        style={{ transform: offsetX > 0 ? `translateX(${offsetX}px)` : undefined }}
      >
        {children}
      </div>

      {/* Subtle quick-reply action button for desktop hover/focus */}
      {!disabled && (
        <button
          type="button"
          onClick={onReply}
          title="Reply to message"
          aria-label="Reply to message"
          className={`absolute top-1.5 ${
            alignRight ? 'left-1.5' : 'right-1.5'
          } inline-flex h-6 w-6 items-center justify-center rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] text-[var(--text-muted)] opacity-0 shadow-sm transition-opacity hover:text-[var(--brand-mint-ink)] focus:opacity-100 group-hover/msg:opacity-100`}
        >
          <Reply className="h-3 w-3" />
        </button>
      )}
    </div>
  );
}

interface ReplyQuotePreviewProps {
  senderName?: string;
  text?: string;
  onDarkBubble?: boolean;
  onClick?: () => void;
}

export function ReplyQuotePreview({
  senderName,
  text,
  onDarkBubble = false,
  onClick,
}: ReplyQuotePreviewProps) {
  if (!text) return null;
  const Container = onClick ? 'button' : 'div';
  return (
    <Container
      {...(onClick ? { type: 'button' as const, onClick } : {})}
      className={`mb-1.5 block w-full rounded-lg border-l-[3px] px-2.5 py-1.5 text-left transition-opacity ${
        onClick ? 'cursor-pointer hover:opacity-85' : ''
      } ${
        onDarkBubble
          ? 'border-[#00D68F] bg-black/15 text-white'
          : 'border-[var(--brand-mint)] bg-[var(--lg-surface)]/80 text-[var(--text-espresso)]'
      }`}
    >
      {senderName && (
        <span
          className={`block truncate text-[11px] font-semibold ${
            onDarkBubble ? 'text-[#7CF4C6]' : 'text-[var(--brand-mint-ink)]'
          }`}
        >
          {senderName}
        </span>
      )}
      <span
        className={`block truncate text-[11px] leading-snug ${
          onDarkBubble ? 'text-white/80' : 'text-[var(--text-umber)]'
        }`}
      >
        {text}
      </span>
    </Container>
  );
}

interface ReplyComposerBarProps {
  replyingTo: ReplyTarget | null;
  onCancel: () => void;
}

export function ReplyComposerBar({ replyingTo, onCancel }: ReplyComposerBarProps) {
  if (!replyingTo) return null;
  return (
    <div className="flex items-center justify-between gap-2.5 border-b border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-3.5 py-2 sm:px-5">
      <div className="min-w-0 flex-1 border-l-[3px] border-[var(--brand-mint)] pl-2.5">
        <p className="truncate text-[11px] font-semibold text-[var(--brand-mint-ink)]">
          Replying to {replyingTo.senderName}
        </p>
        <p className="truncate text-xs text-[var(--text-umber)]">{replyingTo.text}</p>
      </div>
      <button
        type="button"
        onClick={onCancel}
        aria-label="Cancel reply"
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--lg-border)] text-[var(--text-muted)] transition-colors hover:bg-[var(--lg-surface-hover)] hover:text-[var(--text-espresso)]"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
