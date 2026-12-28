import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Download, ShieldCheck, X } from 'lucide-react';
import { downloadSkillSwapApk, isInsideAndroidAppWrapper } from '@/src/lib/apkDownload';
import { useToast } from '@/src/components/ui/Toast';

interface ApkDownloadPopupProps {
  open: boolean;
  onClose: () => void;
}

export function ApkDownloadPopup({ open, onClose }: ApkDownloadPopupProps) {
  const { showToast } = useToast();
  const [downloading, setDownloading] = useState(false);
  const insideWrapper = useMemo(() => isInsideAndroidAppWrapper(), []);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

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
          className="fixed inset-0 z-[72] flex items-center justify-center bg-[#231B15]/55 p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ type: 'spring', stiffness: 320, damping: 26, mass: 0.85 }}
            onClick={(e) => e.stopPropagation()}
            className="lg-modal relative w-full max-w-md overflow-hidden p-6 sm:p-7"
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
              className="absolute right-4 top-4 rounded-full p-2 text-[#5E5044] transition-colors hover:bg-[#F3EDE2] hover:text-[#231B15]"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="flex items-center gap-3.5 pr-8">
              <img
                src="/favicon.png"
                alt="SkillSwap App Logo"
                width={48}
                height={48}
                decoding="async"
                className="h-12 w-12 shrink-0 rounded-2xl border border-[#E2D8C8] object-cover shadow-xs"
              />
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#8C6239]">
                  Official Android App
                </p>
                <h2
                  id="apk-popup-title"
                  className="font-serif-display text-xl font-semibold text-[#231B15]"
                >
                  Download SkillSwap APK
                </h2>
              </div>
            </div>

            <p className="mt-4 text-sm leading-relaxed text-[#5E5044]">
              Install the official SkillSwap Android app for instant peer messages, course notifications, and faster access to your SkillCoins wallet.
            </p>

            <div className="mt-4 flex items-center gap-2 rounded-2xl border border-[#E2D8C8] bg-[#FAF7F2] px-3.5 py-2.5 text-xs text-[#5E5044]">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#4E5D42]" />
              <span>
                Direct download (<span className="font-mono-tabular font-medium text-[#231B15]">skillswap.apk</span>) · You stay on SkillSwap
              </span>
            </div>

            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
              <button
                type="button"
                disabled={downloading}
                onClick={() => void handleDownload()}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-[#231B15] px-4 py-2.5 text-sm font-medium text-[#FAF7F2] transition-colors hover:bg-[#3A2E25] disabled:opacity-60"
              >
                <Download className="h-4 w-4" />
                {downloading ? 'Preparing APK...' : 'Download Android APK'}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-full border border-[#E2D8C8] bg-[#FAF7F2] px-4 py-2.5 text-sm font-medium text-[#5E5044] transition-colors hover:bg-[#F3EDE2] hover:text-[#231B15]"
              >
                Not Now
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
