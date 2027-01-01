import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Mail, RefreshCw, Send, LogOut } from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import { useToast } from '@/src/components/ui/Toast';
import { useBodyScrollLock } from '@/src/hooks/useBodyScrollLock';

export function EmailVerificationModal() {
  const { user, resendVerificationEmail, refreshUserData, logout, isDemo } = useAuth();
  const { showToast } = useToast();
  const [sending, setSending] = useState(false);
  const [checking, setChecking] = useState(false);

  const shouldShow = Boolean(user && !user.emailVerified && !isDemo);
  useBodyScrollLock(shouldShow);

  if (!shouldShow || !user) {
    return null;
  }

  const handleResend = async () => {
    setSending(true);
    try {
      await resendVerificationEmail();
      showToast('Verification email link sent again. Please check your inbox and spam folder.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to send verification email.', 'error');
    } finally {
      setSending(false);
    }
  };

  const handleCheckVerified = async () => {
    setChecking(true);
    try {
      await user.reload();
      if (user.emailVerified) {
        await user.getIdToken(true);
      }
      await refreshUserData();
      if (user.emailVerified) {
        showToast('Email successfully verified! Welcome to SkillSwap.', 'success');
      } else {
        showToast('Email not verified yet. Please click the link in the email we sent you.', 'info');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to check verification status.', 'error');
    } finally {
      setChecking(false);
    }
  };

  const modal = (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="email-verify-title"
      className="ss-modal-overlay z-[100]"
    >
      <div className="ss-modal-card lg-modal max-w-md p-6 text-center sm:p-8">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-[#E2D8C8] bg-[#F3EDE2] text-[#E84A1A]">
          <Mail className="h-8 w-8" />
        </div>

        <h2 id="email-verify-title" className="mt-4 font-serif-display text-2xl font-semibold text-[#231B15]">
          Verify Your Email
        </h2>
        
        <p className="mt-2 text-sm text-[#5E5044]">
          We sent a verification link to <span className="font-semibold text-[#231B15]">{user.email || 'your email'}</span>.
        </p>
        <p className="mt-1 text-xs text-[#847566]">
          You must verify your email address before you can access courses, swaps, or your wallet.
        </p>

        <div className="mt-6 space-y-3">
          <button
            type="button"
            onClick={handleCheckVerified}
            disabled={checking}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-[#231B15] px-4 py-3 text-sm font-medium text-[#FAF7F2] shadow-sm transition-colors hover:bg-[#3A2E25] disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${checking ? 'animate-spin' : ''}`} />
            {checking ? 'Checking Verification...' : "I've Verified My Email (Refresh)"}
          </button>

          <button
            type="button"
            onClick={handleResend}
            disabled={sending}
            className="flex w-full items-center justify-center gap-2 rounded-full border border-[#E2D8C8] bg-[#FAF7F2] px-4 py-3 text-sm font-medium text-[#231B15] transition-colors hover:bg-[#F3EDE2] disabled:opacity-50"
          >
            <Send className="h-4 w-4 text-[#8C6239]" />
            {sending ? 'Sending Link...' : 'Resend Verification Email'}
          </button>

          <button
            type="button"
            onClick={() => void logout()}
            className="flex w-full items-center justify-center gap-2 rounded-full px-4 py-2 text-xs font-medium text-[#7B321C] transition-colors hover:bg-[#FDF3EF]"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out / Switch Account
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}
