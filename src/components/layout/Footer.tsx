import React, { useMemo, useState } from 'react';
import { Moon, Smartphone, Sun } from 'lucide-react';
import { useUiSettings } from '@/src/contexts/UiSettingsContext';
import { downloadSkillSwapApk, isInsideAndroidAppWrapper } from '@/src/lib/apkDownload';
import { useToast } from '@/src/components/ui/Toast';
import { SkillSwapRibbon, SkillSwapWordmark } from '@/src/components/ui/BrandMark';
import type { AppPage } from './TopNav';

interface FooterProps {
  onNavigate: (page: AppPage) => void;
  onOpenDisplaySettings: () => void;
  onOpenApkPopup?: () => void;
  isAdmin: boolean;
}

export function Footer({ onNavigate, onOpenDisplaySettings, onOpenApkPopup, isAdmin }: FooterProps) {
  const { isDark, toggleTheme } = useUiSettings();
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

  const navLink = (page: AppPage, label: string) => (
    <a
      href={`/${page === 'landing' ? '' : page}`}
      onClick={(e) => {
        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
          e.preventDefault();
          onNavigate(page);
        }
      }}
      className="brand-footer-link text-[13px] transition-colors"
    >
      {label}
    </a>
  );

  return (
    <footer className="brand-footer-pine mt-24 w-full">
      <SkillSwapRibbon />
      <div className="mx-auto max-w-6xl px-5 py-14 pb-28 sm:px-8 md:pb-14">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-12">
          {/* Brand Column */}
          <div className="md:col-span-5">
            <a
              href="/"
              onClick={(e) => {
                if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                  e.preventDefault();
                  onNavigate('landing');
                }
              }}
              className="inline-flex items-center"
            >
              <SkillSwapWordmark tone="dark" markSize={28} textClassName="text-[20px]" />
            </a>
            <p className="brand-footer-muted mt-3 max-w-xs text-[13px] leading-relaxed">
              A peer-to-peer studio where verified makers exchange skills directly and publish structured courses.
            </p>
          </div>

          {/* Link Columns */}
          <nav
            aria-label="Footer navigation"
            className="grid grid-cols-2 gap-8 sm:grid-cols-3 md:col-span-7"
          >
            <div className="flex flex-col gap-2.5">
              <p className="text-xs font-semibold text-white">Explore</p>
              {navLink('discover', 'Discover Skills')}
              {navLink('courses', 'Courses')}
              {navLink('community', 'Community')}
              {navLink('messages', 'Messages')}
              {navLink('wallet', 'Rewards')}
            </div>

            <div className="flex flex-col gap-2.5">
              <p className="text-xs font-semibold text-white">Trust &amp; Legal</p>
              {navLink('verify', 'Verify Certificate')}
              {navLink('privacy', 'Privacy Policy')}
              {navLink('terms', 'Terms of Service')}
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => onNavigate('admin')}
                  className="w-fit text-left text-[13px] text-[#00D68F] transition-colors hover:text-white"
                >
                  Admin Console
                </button>
              )}
            </div>

            <div className="flex flex-col gap-2.5">
              <p className="text-xs font-semibold text-white">Preferences</p>
              <button
                type="button"
                onClick={toggleTheme}
                className="brand-footer-link inline-flex w-fit items-center gap-1.5 text-left text-[13px] transition-colors"
              >
                {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                {isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              </button>
              <button
                type="button"
                onClick={onOpenDisplaySettings}
                className="brand-footer-link w-fit text-left text-[13px] transition-colors"
              >
                Motion &amp; Settings
              </button>
              {!insideAndroidApp && (
                <button
                  type="button"
                  disabled={downloadingApk}
                  onClick={() => void handleDownloadApk()}
                  className="inline-flex w-fit items-center gap-1.5 text-left text-[13px] text-[#FF8A70] transition-colors hover:text-white disabled:opacity-60"
                >
                  <Smartphone className="h-3.5 w-3.5" />
                  {downloadingApk ? 'Preparing...' : 'Android App'}
                </button>
              )}
            </div>
          </nav>
        </div>

        <div className="brand-footer-rule mt-12 flex flex-col justify-between gap-2 border-t pt-6 text-xs sm:flex-row sm:items-center">
          <span className="brand-footer-muted">&copy; 2026 SkillSwap. All rights reserved.</span>
          <span className="brand-footer-muted">skillswap.is-a.dev</span>
        </div>
      </div>
    </footer>
  );
}
