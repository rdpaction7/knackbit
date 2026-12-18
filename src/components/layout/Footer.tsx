import React, { useMemo, useState } from 'react';
import { Smartphone } from 'lucide-react';
import { downloadSkillSwapApk, isInsideAndroidAppWrapper } from '@/src/lib/apkDownload';
import { useToast } from '@/src/components/ui/Toast';
import { useUiSettings } from '@/src/contexts/UiSettingsContext';
import type { AppPage } from './TopNav';

interface FooterProps {
  onNavigate: (page: AppPage) => void;
  onOpenDisplaySettings: () => void;
  onOpenApkPopup?: () => void;
  isAdmin: boolean;
}

export function Footer({ onNavigate, onOpenDisplaySettings, onOpenApkPopup, isAdmin }: FooterProps) {
  const { isClassicUi, toggleClassicUi } = useUiSettings();
  const { showToast } = useToast();
  const [downloadingApk, setDownloadingApk] = useState(false);
  const insideAndroidApp = useMemo(() => isInsideAndroidAppWrapper(), []);

  const handleDownloadApk = async () => {
    if (onOpenApkPopup) {
      onOpenApkPopup();
      return;
    }
    setDownloadingApk(true);
    try {
      await downloadSkillSwapApk();
      showToast('Starting SkillSwap Android APK download...', 'success');
    } catch {
      showToast('Could not start APK download. Please try again.', 'error');
    } finally {
      setDownloadingApk(false);
    }
  };

  return (
    <footer
      className={
        isClassicUi
          ? 'mt-16 border-t border-[#E2D8C8] bg-[#F3EDE2]/60 px-4 py-8 pb-24 sm:px-6 md:pb-8 lg:px-8'
          : 'mt-16 px-3 pb-24 sm:px-6 md:pb-8 lg:px-8'
      }
    >
      <div
        className={
          isClassicUi
            ? 'mx-auto flex max-w-7xl flex-col gap-4 md:flex-row md:items-center md:justify-between'
            : 'lg-glass mx-auto flex max-w-7xl flex-col gap-4 rounded-[28px] px-5 py-6 sm:px-7 md:flex-row md:items-center md:justify-between'
        }
      >
        <div className="flex flex-wrap items-center gap-2 text-sm text-[#5E5044]">
          <span className="font-serif-display text-base font-semibold text-[#231B15]">SkillSwap</span>
          <span aria-hidden="true">·</span>
          <span>skillswap.is-a.dev</span>
          <span aria-hidden="true">·</span>
          <span>&copy; 2026</span>
        </div>

        <nav
          aria-label="Footer navigation"
          className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-medium text-[#5E5044]"
        >
          <a
            href="/discover"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                onNavigate('discover');
              }
            }}
            className="hover:text-[#231B15]"
          >
            Discover
          </a>
          <a
            href="/courses"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                onNavigate('courses');
              }
            }}
            className="hover:text-[#231B15]"
          >
            Courses
          </a>
          <a
            href="/verify"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                onNavigate('verify');
              }
            }}
            className="hover:text-[#231B15]"
          >
            Verify Certificate
          </a>
          <a
            href="/privacy"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                onNavigate('privacy');
              }
            }}
            className="hover:text-[#231B15]"
          >
            Privacy
          </a>
          <a
            href="/terms"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                onNavigate('terms');
              }
            }}
            className="hover:text-[#231B15]"
          >
            Terms
          </a>
          {!insideAndroidApp && (
            <button
              type="button"
              disabled={downloadingApk}
              onClick={() => void handleDownloadApk()}
              className="inline-flex items-center gap-1 text-[#8C6239] hover:text-[#231B15] disabled:opacity-60"
            >
              <Smartphone className="h-3.5 w-3.5" />
              {downloadingApk ? 'Preparing...' : 'Android App'}
            </button>
          )}
          <button
            type="button"
            onClick={toggleClassicUi}
            className="text-[#8C6239] hover:text-[#231B15]"
          >
            {isClassicUi ? 'Liquid Glass UI' : 'Classic UI'}
          </button>
          <button type="button" onClick={onOpenDisplaySettings} className="hover:text-[#231B15]">
            Settings
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => onNavigate('admin')}
              className="text-[#8C6239] hover:text-[#231B15]"
            >
              Admin
            </button>
          )}
        </nav>
      </div>
    </footer>
  );
}
