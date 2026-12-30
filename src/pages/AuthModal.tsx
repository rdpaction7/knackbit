import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import { useToast } from '@/src/components/ui/Toast';
import { useBodyScrollLock } from '@/src/hooks/useBodyScrollLock';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
}

type AuthTab = 'signin' | 'signup' | 'reset';

export function AuthModal({ open, onClose }: AuthModalProps) {
  const { signInWithEmail, signUpWithEmail, signInWithGoogle, sendPasswordReset } = useAuth();
  const { showToast } = useToast();

  const [tab, setTab] = useState<AuthTab>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useBodyScrollLock(open, onClose);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setBusy(true);
    try {
      if (tab === 'signup') {
        if (!displayName.trim()) {
          throw new Error('Please enter your display name.');
        }
        if (password.length < 6) {
          throw new Error('Password must be at least 6 characters.');
        }
        await signUpWithEmail(email, password, displayName);
        showToast('Welcome to SkillSwap. Your account and 10 SkillCoin bonus are ready.', 'success');
        onClose();
      } else if (tab === 'signin') {
        await signInWithEmail(email, password);
        showToast('Signed in successfully.', 'success');
        onClose();
      } else {
        await sendPasswordReset(email);
        showToast('Password reset email sent. Check your inbox.', 'success');
        setTab('signin');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      setErrorMsg(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleGoogle = async () => {
    setErrorMsg(null);
    setBusy(true);
    try {
      await signInWithGoogle();
      showToast('Signed in with Google.', 'success');
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setBusy(false);
    }
  };



  const modalContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={onClose}
      className="ss-modal-overlay"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="lg-modal ss-modal-card max-w-md rounded-[24px] p-6 sm:p-8"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close authentication modal"
          className="absolute right-4 top-4 inline-flex h-8 w-8 items-center justify-center rounded-full text-[#5E5044] hover:bg-[#F3EDE2] hover:text-[#231B15]"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-3 pr-8">
          <img
            src="/favicon.png"
            alt="SkillSwap Logo"
            width={44}
            height={44}
            decoding="async"
            className="h-11 w-11 shrink-0 rounded-full border border-[#E2D8C8] object-cover shadow-xs"
          />
          <div>
            <h2 id="auth-modal-title" className="font-serif-display text-2xl font-semibold text-[#231B15]">
              {tab === 'signup' ? 'Join SkillSwap' : tab === 'reset' ? 'Reset Password' : 'Sign in to SkillSwap'}
            </h2>
          </div>
        </div>
        <p className="mt-2 text-sm text-[#5E5044]">
          {tab === 'signup'
            ? 'Create your profile immediately and receive 10 SkillCoins.'
            : tab === 'reset'
            ? 'Receive a password recovery link at your email.'
            : 'Access your skills, courses, swaps, and wallet across devices.'}
        </p>

        {/* Tab switcher */}
        <div className="mt-5 grid grid-cols-3 gap-1 rounded-full bg-[#F3EDE2] p-1">
          <button
            type="button"
            onClick={() => { setTab('signin'); setErrorMsg(null); }}
            className={`rounded-full py-1.5 text-xs font-medium transition-colors ${
              tab === 'signin' ? 'bg-[#FFFDF9] text-[#231B15] shadow-xs' : 'text-[#5E5044] hover:text-[#231B15]'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => { setTab('signup'); setErrorMsg(null); }}
            className={`rounded-full py-1.5 text-xs font-medium transition-colors ${
              tab === 'signup' ? 'bg-[#FFFDF9] text-[#231B15] shadow-xs' : 'text-[#5E5044] hover:text-[#231B15]'
            }`}
          >
            Create Account
          </button>
          <button
            type="button"
            onClick={() => { setTab('reset'); setErrorMsg(null); }}
            className={`rounded-full py-1.5 text-xs font-medium transition-colors ${
              tab === 'reset' ? 'bg-[#FFFDF9] text-[#231B15] shadow-xs' : 'text-[#5E5044] hover:text-[#231B15]'
            }`}
          >
            Reset
          </button>
        </div>

        {errorMsg && (
          <div className="mt-4 rounded-2xl border border-[#C86D51]/40 bg-[#FDF3EF] px-3.5 py-2.5 text-xs text-[#7B321C]">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          {tab === 'signup' && (
            <div>
              <label htmlFor="auth-name" className="block text-xs font-medium text-[#5E5044]">
                Display Name
              </label>
              <input
                id="auth-name"
                type="text"
                required
                maxLength={80}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Elena Vance"
                className="mt-1 w-full rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#231B15] focus:border-[#8C6239] focus:outline-none"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-xs font-medium text-[#5E5044]">
              Email Address
            </label>
            <input
              id="auth-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="mt-1 w-full rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#231B15] focus:border-[#8C6239] focus:outline-none"
            />
          </div>

          {tab !== 'reset' && (
            <div>
              <label htmlFor="auth-password" className="block text-xs font-medium text-[#5E5044]">
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="mt-1 w-full rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#231B15] focus:border-[#8C6239] focus:outline-none"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-full bg-[#231B15] px-4 py-2.5 text-sm font-medium text-[#FAF7F2] transition-colors hover:bg-[#3A2E25] disabled:opacity-50"
          >
            {busy
              ? 'Please wait...'
              : tab === 'signup'
              ? 'Create Account & Enter'
              : tab === 'reset'
              ? 'Send Reset Link'
              : 'Sign In'}
          </button>
        </form>

        <div className="my-4 flex items-center gap-3">
          <div className="h-px flex-1 bg-[#E2D8C8]" />
          <span className="text-xs text-[#847566]">or</span>
          <div className="h-px flex-1 bg-[#E2D8C8]" />
        </div>

        <div className="space-y-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={handleGoogle}
            className="inline-flex w-full items-center justify-center gap-2.5 rounded-full border border-[#E2D8C8] bg-[#FAF7F2] px-4 py-2.5 text-sm font-medium text-[#231B15] transition-colors hover:bg-[#F3EDE2] disabled:opacity-50"
          >
            <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.29A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.29v-3.1H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.39l4-3.1z"
              />
              <path
                fill="#EA4335"
                d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.94 1.19 15.23 0 12 0A12 12 0 0 0 1.28 6.61l4 3.1c.95-2.84 3.6-4.95 6.72-4.95z"
              />
            </svg>
            <span>Continue with Google</span>
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
