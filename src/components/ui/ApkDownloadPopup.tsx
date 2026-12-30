import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Download, ShieldCheck, X } from 'lucide-react';
import { downloadSkillSwapApk, isInsideAndroidAppWrapper } from '@/src/lib/apkDownload';
import { useBodyScrollLock } from '@/src/hooks/useBodyScrollLock';
import { SkillSwapMark } from '@/src/components/ui/BrandMark';
import { useUiSettings } from '@/src/contexts/UiSettingsContext';
import { useToast } from '@/src/components/ui/Toast';

interface ApkDownloadPopupProps {
  open: boolean;
  onClose: () => void;
}

export function ApkDownloadPopup({ open, onClose }: ApkDownloadPopupProps) {
  const { showToast } = useToast();
  const { isDark } = useUiSettings();
  const [downloading, setDownloading] = useState(false);
  const insideWrapper = useMemo(() => isInsideAndroidAppWrapper(), []);

  useBodyScrollLock(Boolean(open && !insideWrapper), onClose);

  if (insideWrapper) {
    return null;
  }

  const handleDownload = async () => {
    setDownloading(true);
    try {
      await downloadSkillSwapApk();
      showToast('Starting SkillSwap Android APK download...', 'success');
      onClose();
    } catch {
      showToast('Could not start APK download. Please try again from Settings.', 'error');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="apk-popup-title"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.22, ease: 'easeOut' }}
          onClick={onClose}
          className="ss-modal-overlay"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ type: 'spring', stiffness: 320, damping: 26, mass: 0.85 }}
            onClick={(e) => e.stopPropagation()}
            className="lg-modal ss-modal-card max-w-md overflow-hidden rounded-[24px] p-6 sm:p-7"
          >
            <div className="absolute inset-x-0 top-0 flex h-1 overflow-hidden">
              <span className="h-full w-[52%] bg-[#004D40]" />
              <span className="h-full w-[30%] bg-[#00D68F]" />
              <span className="h-full w-[18%] bg-[#FF5A36]" />
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close download app prompt"
              className="absolute right-4 top-4 inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-umber)] transition-colors hover:bg-[var(--lg-surface-hover)] hover:text-[var(--text-espresso)]"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="flex items-center gap-3.5 pr-10">
              <SkillSwapMark size={40} tone={isDark ? 'dark' : 'light'} />
              <div className="min-w-0">
                <p className="text-xs font-medium text-[var(--brand-mint-ink)]">
                  Official Android App
                </p>
                <h2
                  id="apk-popup-title"
                  className="font-serif-display text-xl font-semibold text-[var(--text-espresso)]"
                >
                  Download SkillSwap APK
                </h2>
              </div>
            </div>

            <p className="mt-4 text-sm leading-relaxed text-[var(--text-umber)]">
              Install the official SkillSwap Android app for instant peer messages, course notifications, and faster access to your SkillCoins wallet.
            </p>

            <div className="mt-4 flex items-center gap-2 border-t border-[var(--lg-border)] pt-3.5 text-xs text-[var(--text-umber)]">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--brand-mint-ink)]" />
              <span>
                Direct download (<span className="font-mono-tabular font-medium text-[var(--text-espresso)]">skillswap.apk</span>) · You stay on SkillSwap
              </span>
            </div>

            <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
              <button
                type="button"
                disabled={downloading}
                onClick={() => void handleDownload()}
                className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-full bg-[var(--lg-cta-bg)] px-5 py-2.5 text-sm font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)] disabled:opacity-60"
              >
                <Download className="h-4 w-4" />
                {downloading ? 'Preparing APK...' : 'Download Android APK'}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="inline-flex min-h-[42px] items-center justify-center rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] px-5 py-2.5 text-sm font-medium text-[var(--text-umber)] transition-colors hover:bg-[var(--lg-surface-hover)] hover:text-[var(--text-espresso)]"
              >
                Not now
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
