import React, { useMemo, useState } from 'react';
import { Download, EyeOff, FileText, Gauge, Layers, MoonStar, Smartphone, X } from 'lucide-react';
import { useUiSettings } from '@/src/contexts/UiSettingsContext';
import { downloadSkillSwapApk, isInsideAndroidAppWrapper } from '@/src/lib/apkDownload';
import { useToast } from '@/src/components/ui/Toast';
import { LiquidGlassSwitch, useLiquidGlassSheen } from '@/src/components/ui/LiquidGlassPrimitives';
import type { AppPage } from '@/src/components/layout/TopNav';

interface DisplaySettingsPanelProps {
  onNavigate?: (page: AppPage) => void;
  onClose?: () => void;
}

export function DisplaySettingsPanel({ onNavigate, onClose }: DisplaySettingsPanelProps) {
  const {
    isClassicUi,
    isDarkGlass,
    reduceTransparency,
    lowAnimations,
    toggleClassicUi,
    toggleTheme,
    toggleReduceTransparency,
    toggleLowAnimations,
  } = useUiSettings();
  const { sheenProps } = useLiquidGlassSheen<HTMLDivElement>(
    isClassicUi || lowAnimations || reduceTransparency
  );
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
    <div
      {...sheenProps}
      className="lg-modal lg-sheen w-full max-w-full min-w-0 p-5 sm:p-6"
    >
      <div className="border-b border-[#E2D8C8] pb-3.5 pr-8">
        <h2 className="font-serif-display text-xl font-semibold text-[#231B15]">
          Appearance &amp; Settings
        </h2>
        <p className="mt-1 text-xs text-[#5E5044]">
          Choose the classic SkillSwap layout (default) or switch to Liquid Glass.
        </p>
      </div>

      <div className="mt-4 divide-y divide-[#E2D8C8]/75">
        {/* Classic Old UI (Default) Switch */}
        <div className="flex min-w-0 items-center justify-between gap-4 py-3.5 first:pt-0">
          <div className="flex min-w-0 items-start gap-3">
            <Layers className="mt-0.5 h-4 w-4 shrink-0 text-[#8C6239]" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-[#231B15]">Classic UI (Default)</p>
              <p className="mt-0.5 text-xs text-[#5E5044]">
                Warm parchment editorial layout. Turn off to enable Liquid Glass UI.
              </p>
            </div>
          </div>

          <LiquidGlassSwitch
            checked={isClassicUi}
            onToggle={toggleClassicUi}
            ariaLabel="Toggle Classic Old UI (Default)"
            accent="amber"
          />
        </div>

        {/* Adaptive Dark Liquid Glass Switch */}
        <div className="flex min-w-0 items-center justify-between gap-4 py-3.5">
          <div className="flex min-w-0 items-start gap-3">
            <MoonStar className="mt-0.5 h-4 w-4 shrink-0 text-[#8C6239]" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-[#231B15]">Dark Liquid Glass</p>
              <p className="mt-0.5 text-xs text-[#5E5044]">
                Smoked obsidian glass surfaces with calm high-contrast text.
              </p>
            </div>
          </div>

          <LiquidGlassSwitch
            checked={isDarkGlass}
            onToggle={toggleTheme}
            ariaLabel="Toggle Dark Liquid Glass appearance"
            accent="blue"
          />
        </div>

        {/* Apple HIG Reduce Transparency Switch */}
        <div className="flex min-w-0 items-center justify-between gap-4 py-3.5">
          <div className="flex min-w-0 items-start gap-3">
            <EyeOff className="mt-0.5 h-4 w-4 shrink-0 text-[#8C6239]" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-[#231B15]">Reduce Transparency</p>
              <p className="mt-0.5 text-xs text-[#5E5044]">
                Replaces frosted glass with high-contrast solid surfaces.
              </p>
            </div>
          </div>

          <LiquidGlassSwitch
            checked={reduceTransparency}
            onToggle={toggleReduceTransparency}
            ariaLabel="Toggle Reduce Transparency accessibility mode"
            accent="amber"
          />
        </div>

        {/* Low-End Device / Reduced Motion Switch */}
        <div className="flex min-w-0 items-center justify-between gap-4 py-3.5">
          <div className="flex min-w-0 items-start gap-3">
            <Gauge className="mt-0.5 h-4 w-4 shrink-0 text-[#4E5D42]" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-[#231B15]">Reduced Motion</p>
              <p className="mt-0.5 text-xs text-[#5E5044]">
                Disables blur filters, pointer sheen, and spring transitions.
              </p>
            </div>
          </div>

          <LiquidGlassSwitch
            checked={lowAnimations}
            onToggle={toggleLowAnimations}
            ariaLabel="Toggle Low-End Device Reduced Motion Mode"
            accent="emerald"
          />
        </div>

        {/* Privacy & Terms */}
        {onNavigate && (
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 py-3.5 sm:flex-nowrap">
            <div className="flex min-w-0 items-start gap-3">
              <FileText className="mt-0.5 h-4 w-4 shrink-0 text-[#8C6239]" />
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
                Read Privacy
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

        {/* Browser-only Android App (APK) Download Option — hidden inside Web-to-APK wrapper */}
        {!insideAndroidApp && (
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 pt-3.5 sm:flex-nowrap">
            <div className="flex min-w-0 items-start gap-3">
              <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-[#8C6239]" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#231B15]">Android App (APK)</p>
                <p className="mt-0.5 text-xs text-[#5E5044]">Direct APK download from SkillSwap.</p>
              </div>
            </div>

            <button
              type="button"
              disabled={downloadingApk}
              onClick={() => void handleApkDownload()}
              className="inline-flex w-full shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-[#231B15] px-4 py-2 text-xs font-medium text-[#FAF7F2] transition-colors hover:bg-[#3A2E25] disabled:opacity-60 sm:w-auto"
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
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      onClick={onClose}
      className="fixed inset-0 z-[60] flex items-end justify-center bg-[#231B15]/55 p-0 sm:items-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-[28px] shadow-2xl sm:max-h-[90vh] sm:rounded-[28px]"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close settings"
          className="absolute right-4 top-4 z-10 rounded-full p-2 text-[#5E5044] transition-colors hover:bg-[#F3EDE2]"
        >
          <X className="h-4 w-4" />
        </button>
        <DisplaySettingsPanel onNavigate={onNavigate} onClose={onClose} />
      </div>
    </div>
  );
}
