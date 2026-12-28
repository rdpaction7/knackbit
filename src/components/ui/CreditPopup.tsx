import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Sparkles, X } from 'lucide-react';

interface CreditPopupProps {
  open: boolean;
  onClose: () => void;
}

export function CreditPopup({ open, onClose }: CreditPopupProps) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="skillswap-credit-title"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: 'easeOut' }}
          onClick={onClose}
          className="fixed inset-0 z-[70] flex items-center justify-center bg-[#231B15]/55 p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="lg-modal relative w-full max-w-md overflow-hidden p-7 text-center sm:p-8"
          >
            <div className="absolute inset-x-0 top-0 flex h-1 overflow-hidden">
              <span className="h-full w-[52%] bg-[#004D40]" />
              <span className="h-full w-[30%] bg-[#00D68F]" />
              <span className="h-full w-[18%] bg-[#FF5A36]" />
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close credit popup"
              className="absolute right-4 top-4 rounded-full p-2 text-[#5E5044] transition-colors hover:bg-[#F3EDE2]"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-[#E2D8C8] bg-[#F3EDE2] text-[#8C6239] shadow-xs">
              <Sparkles className="h-5 w-5" />
            </div>

            <p className="mt-4 text-xs font-medium uppercase tracking-[0.18em] text-[#8C6239]">
              SkillSwap Credits
            </p>

            <h2
              id="skillswap-credit-title"
              className="mt-2 font-serif-display text-2xl font-semibold leading-snug text-[#231B15]"
            >
              Made by Tanishq Lalwani and Japneet Singh
            </h2>

            <div className="mx-auto mt-3.5 h-px w-16 bg-[#E2D8C8]" />

            <p className="mt-3 text-sm text-[#5E5044]">
              Thank you for visiting SkillSwap!
            </p>

            <button
              type="button"
              onClick={onClose}
              className="mt-6 w-full rounded-full bg-[#231B15] px-5 py-2.5 text-sm font-medium text-[#FAF7F2] transition-colors hover:bg-[#3A2E25]"
            >
              Continue
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
