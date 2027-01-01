import React from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Megaphone, Pin, Sparkles, X } from 'lucide-react';
import type { AppPage } from '@/src/components/layout/TopNav';
import { AnnouncementRenderer } from '@/src/components/announcements/AnnouncementRenderer';
import { useBodyScrollLock } from '@/src/hooks/useBodyScrollLock';
import type { PlatformBroadcast } from '@/src/types';

interface BroadcastHeaderBoxProps {
  broadcast: PlatformBroadcast | null;
  onDismiss: (revision: number) => void;
  onNavigate?: (page: AppPage) => void;
  isSignedIn?: boolean;
  isAdmin?: boolean;
}

export function BroadcastHeaderBox({
  broadcast,
  onDismiss,
  onNavigate,
  isSignedIn,
  isAdmin,
}: BroadcastHeaderBoxProps) {
  const hasContent = Boolean(
    broadcast &&
      broadcast.active &&
      (broadcast.format === 'sml' ? broadcast.smlSource?.trim() : broadcast.message?.trim())
  );

  if (!broadcast || !hasContent) return null;

  return (
    <div className="mx-auto mt-3 w-[calc(100%-1.5rem)] max-w-7xl shrink-0 rounded-2xl border border-[#8C6239]/30 bg-[#F3EDE2] px-4 py-2.5 text-[#231B15]">
      <div className="flex items-start justify-between gap-3 sm:items-center">
        <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:items-center">
          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[#8C6239]/30 bg-[#FFFDF9] text-[#8C6239] sm:mt-0">
            {broadcast.pinned ? <Pin className="h-3.5 w-3.5" /> : <Megaphone className="h-3.5 w-3.5" />}
          </span>
          <div className="min-w-0 flex-1">
            <AnnouncementRenderer
              broadcast={broadcast}
              variant="banner"
              onNavigate={onNavigate}
              viewerIsSignedIn={isSignedIn}
              viewerIsAdmin={isAdmin}
            />
          </div>
        </div>
        <button
          type="button"
          onClick={() => onDismiss(broadcast.revision)}
          aria-label="Dismiss announcement banner"
          className="shrink-0 rounded-md p-1 text-[#5E5044] transition-colors hover:bg-[#E2D8C8]/60 hover:text-[#231B15]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

interface BroadcastPopupModalProps {
  open: boolean;
  broadcast: PlatformBroadcast | null;
  onClose: () => void;
  onNavigate?: (page: AppPage) => void;
  isSignedIn?: boolean;
  isAdmin?: boolean;
}

export function BroadcastPopupModal({
  open,
  broadcast,
  onClose,
  onNavigate,
  isSignedIn,
  isAdmin,
}: BroadcastPopupModalProps) {
  const isVisible = Boolean(open && broadcast && broadcast.active);
  useBodyScrollLock(isVisible, onClose);

  const isRich = Boolean(
    broadcast &&
      ((broadcast.format === 'markdown' && Boolean(broadcast.message?.trim())) ||
        (broadcast.format === 'sml' && Boolean(broadcast.smlSource?.trim())))
  );

  const content = (
    <AnimatePresence>
      {isVisible && broadcast && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="skillswap-broadcast-popup-title"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.22, ease: 'easeOut' }}
          onClick={onClose}
          className="ss-modal-overlay z-[68]"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ type: 'spring', stiffness: 320, damping: 26, mass: 0.85 }}
            onClick={(e) => e.stopPropagation()}
            className={`ss-modal-frame lg-modal ${
              isRich ? 'max-w-xl text-left' : 'max-w-md text-center'
            }`}
          >
            <div className="flex h-1 w-full shrink-0 overflow-hidden">
              <span className="h-full w-[52%] bg-[#004D40]" />
              <span className="h-full w-[30%] bg-[#00D68F]" />
              <span className="h-full w-[18%] bg-[#FF5A36]" />
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close announcement"
              className="absolute right-4 top-4 z-10 rounded-full p-2 text-[#5E5044] hover:bg-[#F3EDE2]"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-6 sm:p-7">
              <div className={isRich ? 'flex items-center gap-3 pr-8' : ''}>
                <div
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#E2D8C8] bg-[#F3EDE2] text-[#8C6239] ${
                    isRich ? '' : 'mx-auto'
                  }`}
                >
                  {broadcast.pinned ? <Pin className="h-5 w-5" /> : <Sparkles className="h-5 w-5" />}
                </div>

                <div className={isRich ? 'min-w-0' : 'mt-3'}>
                  <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-[#8C6239]">
                    {broadcast.pinned ? 'Pinned Announcement' : 'Platform Broadcast'}
                  </p>
                  <h2
                    id="skillswap-broadcast-popup-title"
                    className="mt-0.5 font-serif-display text-xl font-semibold leading-snug text-[#231B15] sm:text-2xl"
                  >
                    {broadcast.title || 'SkillSwap Announcement'}
                  </h2>
                </div>
              </div>

              <AnnouncementRenderer
                broadcast={broadcast}
                variant="popup"
                onNavigate={onNavigate}
                onActionComplete={onClose}
                viewerIsSignedIn={isSignedIn}
                viewerIsAdmin={isAdmin}
              />

              <button
                type="button"
                onClick={onClose}
                className="mt-6 w-full rounded-full bg-[#231B15] px-5 py-2.5 text-sm font-medium text-[#FAF7F2] transition-colors hover:bg-[#3A2E25]"
              >
                Got It
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
}
