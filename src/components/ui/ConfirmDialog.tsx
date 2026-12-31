import React from 'react';
import { createPortal } from 'react-dom';
import { useBodyScrollLock } from '@/src/hooks/useBodyScrollLock';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'default' | 'danger';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children?: React.ReactNode;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'default',
  busy = false,
  onConfirm,
  onCancel,
  children,
}: ConfirmDialogProps) {
  useBodyScrollLock(open, busy ? undefined : onCancel);

  if (!open) return null;

  const modalContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      onClick={busy ? undefined : onCancel}
      className="ss-modal-overlay"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="lg-modal ss-modal-card max-w-md rounded-[24px] p-6"
      >
        <h3 id="confirm-dialog-title" className="font-serif-display text-xl font-semibold text-[#231B15]">
          {title}
        </h3>
        <p className="mt-2 text-sm leading-relaxed text-[#5E5044]">{description}</p>
        {children && <div className="mt-4">{children}</div>}
        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="whitespace-nowrap rounded-full border border-[#E2D8C8] bg-[#FAF7F2] px-4 py-2 text-sm font-medium text-[#231B15] transition-colors hover:bg-[#F3EDE2] focus-visible:outline-2 focus-visible:outline-[#0066D6]"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`whitespace-nowrap rounded-full px-5 py-2 text-sm font-medium text-white transition-colors focus-visible:outline-2 focus-visible:outline-[#0066D6] disabled:opacity-50 ${
              tone === 'danger'
                ? 'bg-[#A1452C] hover:bg-[#8A3923]'
                : 'bg-[#231B15] hover:bg-[#3A2E25]'
            }`}
          >
            {busy ? 'Working...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
