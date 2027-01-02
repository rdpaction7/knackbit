import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, FileText, Gauge, Moon, Smartphone, Sun, X } from 'lucide-react';
import { useUiSettings } from '@/src/contexts/UiSettingsContext';
import { downloadSkillSwapApk, isInsideAndroidAppWrapper } from '@/src/lib/apkDownload';
import { useToast } from '@/src/components/ui/Toast';
import { LiquidGlassSwitch } from '@/src/components/ui/LiquidGlassPrimitives';
import { useBodyScrollLock } from '@/src/hooks/useBodyScrollLock';
import { ProfileAnimationPicker } from '@/src/components/profile/ProfileAnimationPicker';
import type { AppPage } from '@/src/components/layout/TopNav';

interface DisplaySettingsPanelProps {
  onNavigate?: (page: AppPage) => void;
  onClose?: () => void;
  onPreviewAnimation?: (animationId: string) => void;
}

export function DisplaySettingsPanel({ onNavigate, onClose, onPreviewAnimation }: DisplaySettingsPanelProps) {
  const { theme, setTheme, lowAnimations, toggleLowAnimations } = useUiSettings();
  const { showToast } = useToast();
  const [downloadingApk, setDownloadingApk] = useState(false);
  const insideAndroidApp = useMemo(() => isInsideAndroidAppWrapper(), []);

  const handleApkDownload = async () => {
    setDownloadingApk(true);
    try {
      await downloadSkillSwapApk();
      showToast('Starting SkillSwap Android APK download...', 'success');
    } catch {
      showToast('Unable to start APK download right now.', 'error');
    } finally {
      setDownloadingApk(false);
    }
  };

  const openLegalPage = (page: 'privacy' | 'terms') => {
    onNavigate?.(page);
    onClose?.();
  };

  return (
    <div className="lg-modal w-full max-w-full min-w-0 p-5 sm:p-6">
      <div className="border-b border-[#E2D8C8] pb-3.5 pr-8">
        <h2 className="text-lg font-semibold tracking-tight text-[#231B15]">
          Appearance &amp; Settings
        </h2>
        <p className="mt-0.5 text-xs text-[#5E5044]">
          Choose Light or Dark mode, motion preferences, and mobile downloads.
        </p>
      </div>

      <div className="mt-3 divide-y divide-[#E2D8C8]/75">
        {/* Light / Dark Mode Switcher (No Glass Mode) */}
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 py-3.5 sm:flex-nowrap">
          <div className="flex min-w-0 items-start gap-3">
            {theme === 'dark' ? (
              <Moon className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-mint-ink)]" />
            ) : (
              <Sun className="mt-0.5 h-4 w-4 shrink-0 text-[#5E5044]" />
            )}
            <div className="min-w-0">
              <p className="text-sm font-medium text-[#231B15]">Theme</p>
              <p className="mt-0.5 text-xs text-[#5E5044]">
                Switch between Studio White and Deep Pine Dark.
              </p>
            </div>
          </div>

          <div
            role="radiogroup"
            aria-label="Color theme"
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#E2D8C8] bg-[#F3EDE2] p-1"
          >
            <button
              type="button"
              role="radio"
              aria-checked={theme === 'light'}
              onClick={() => setTheme('light')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                theme === 'light'
                  ? 'bg-[#231B15] text-[#FAF7F2]'
                  : 'text-[#5E5044] hover:text-[#231B15]'
              }`}
            >
              <Sun className="h-3.5 w-3.5" />
              Light
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={theme === 'dark'}
              onClick={() => setTheme('dark')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                theme === 'dark'
                  ? 'bg-[#231B15] text-[#FAF7F2]'
                  : 'text-[#5E5044] hover:text-[#231B15]'
              }`}
            >
              <Moon className="h-3.5 w-3.5" />
              Dark
            </button>
          </div>
        </div>

        {/* Reduced Motion Switch */}
        <div className="flex min-w-0 items-center justify-between gap-4 py-3.5">
          <div className="flex min-w-0 items-start gap-3">
            <Gauge className="mt-0.5 h-4 w-4 shrink-0 text-[#5E5044]" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-[#231B15]">Reduced Motion</p>
              <p className="mt-0.5 text-xs text-[#5E5044]">
                Disable page transitions and avatar entrance animations.
              </p>
            </div>
          </div>

          <LiquidGlassSwitch
            checked={lowAnimations}
            onToggle={toggleLowAnimations}
            ariaLabel="Toggle Reduced Motion Mode"
            accent="emerald"
          />
        </div>

        {/* Profile Entrance Animations (Discord-style) */}
        <ProfileAnimationPicker onPreview={onPreviewAnimation} />

        {/* Privacy & Terms */}
        {onNavigate && (
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 py-3.5 sm:flex-nowrap">
            <div className="flex min-w-0 items-start gap-3">
              <FileText className="mt-0.5 h-4 w-4 shrink-0 text-[#5E5044]" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#231B15]">Privacy &amp; Terms</p>
                <p className="mt-0.5 text-xs text-[#5E5044]">Policies for skillswap.is-a.dev.</p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => openLegalPage('privacy')}
                className="whitespace-nowrap rounded-full border border-[#E2D8C8] bg-[#FAF7F2] px-3.5 py-1.5 text-xs font-medium text-[#231B15] transition-colors hover:bg-[#F3EDE2]"
              >
                Privacy
              </button>
              <button
                type="button"
                onClick={() => openLegalPage('terms')}
                className="whitespace-nowrap rounded-full border border-[#E2D8C8] bg-[#FAF7F2] px-3.5 py-1.5 text-xs font-medium text-[#231B15] transition-colors hover:bg-[#F3EDE2]"
              >
                Terms
              </button>
            </div>
          </div>
        )}

        {/* Browser-only Android App (APK) Download Option */}
        {!insideAndroidApp && (
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 pt-3.5 sm:flex-nowrap">
            <div className="flex min-w-0 items-start gap-3">
              <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-[#5E5044]" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#231B15]">Android App</p>
                <p className="mt-0.5 text-xs text-[#5E5044]">Direct APK download from SkillSwap.</p>
              </div>
            </div>

            <button
              type="button"
              disabled={downloadingApk}
              onClick={() => void handleApkDownload()}
              className="inline-flex w-full shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-[#231B15] px-4 py-2 text-xs font-medium text-[#FAF7F2] transition-opacity hover:opacity-90 disabled:opacity-60 sm:w-auto"
            >
              <Download className="h-3.5 w-3.5" />
              {downloadingApk ? 'Preparing...' : 'Download APK'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function DisplaySettingsModal({
  open,
  onClose,
  onNavigate,
}: {
  open: boolean;
  onClose: () => void;
  onNavigate?: (page: AppPage) => void;
}) {
  useBodyScrollLock(open, onClose);

  if (!open) return null;

  const modalContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      onClick={onClose}
      className="ss-modal-overlay"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="ss-modal-card max-w-lg rounded-[24px] shadow-2xl"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close settings"
          className="absolute right-4 top-4 z-10 inline-flex h-8 w-8 items-center justify-center rounded-full text-[#5E5044] transition-colors hover:bg-[#F3EDE2] hover:text-[#231B15]"
        >
          <X className="h-4 w-4" />
        </button>
        <DisplaySettingsPanel onNavigate={onNavigate} onClose={onClose} />
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
