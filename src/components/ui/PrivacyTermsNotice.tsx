import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { AppPage } from '@/src/components/layout/TopNav';

interface PrivacyTermsNoticeProps {
  open: boolean;
  onReadPrivacyTerms: (page: AppPage) => void;
  onAccept: () => void;
}

export function PrivacyTermsNotice({
  open,
  onReadPrivacyTerms,
  onAccept,
}: PrivacyTermsNoticeProps) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="region"
          aria-label="Privacy Policy and Terms notice"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
          className="lg-glass fixed bottom-20 left-4 right-4 z-[55] mx-auto max-w-xl rounded-[26px] p-4 md:bottom-5"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs leading-relaxed text-[#5E5044]">
              Welcome to <span className="font-medium text-[#231B15]">skillswap.is-a.dev</span>. Review our Privacy Policy and Terms of Service before getting started.
            </p>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => onReadPrivacyTerms('privacy')}
                className="whitespace-nowrap rounded-full border border-[#E2D8C8] bg-[#FAF7F2] px-3.5 py-1.5 text-xs font-medium text-[#231B15] transition-colors hover:bg-[#F3EDE2]"
              >
                Read Privacy &amp; Terms
              </button>
              <button
                type="button"
                onClick={onAccept}
                className="whitespace-nowrap rounded-full bg-[#231B15] px-4 py-1.5 text-xs font-medium text-[#FAF7F2] transition-colors hover:bg-[#3A2E25]"
              >
                Accept
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
