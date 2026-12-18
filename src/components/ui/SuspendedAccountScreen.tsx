import React, { useState } from 'react';
import { LogOut, RefreshCw, ShieldAlert } from 'lucide-react';
import type { UserAccount } from '@/src/types';

interface SuspendedAccountScreenProps {
  account: UserAccount | null;
  email: string | null | undefined;
  onRefresh: () => Promise<void>;
  onLogout: () => Promise<void>;
}

export function SuspendedAccountScreen({
  account,
  email,
  onRefresh,
  onLogout,
}: SuspendedAccountScreenProps) {
  const [refreshing, setRefreshing] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const resolvedEmail = account?.email || email || 'Signed-in account';
  const resolvedName = account?.displayName || 'Member';

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  const handleLogout = async () => {
    setSigningOut(true);
    try {
      await onLogout();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-[#FAF7F2] px-4 py-12 text-[#231B15]">
      <div className="w-full max-w-lg rounded-3xl border border-[#E2D8C8] bg-[#FFFDF9] p-8 shadow-sm sm:p-10">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#C86D51]/30 bg-[#FDF3EF] text-[#A1452C]">
          <ShieldAlert className="h-6 w-6" />
        </div>

        <h1 className="font-serif-display mt-5 text-3xl font-semibold tracking-tight text-[#231B15]">
          Account Suspended
        </h1>

        <p className="mt-3 text-sm leading-relaxed text-[#5E5044]">
          Access to SkillSwap has been suspended for{' '}
          <span className="font-medium text-[#231B15]">{resolvedName}</span> ({resolvedEmail}).
          While suspended, browsing, messaging, enrollments, course uploads, rewards, and profile actions are disabled.
        </p>

        <div className="mt-6 rounded-2xl border border-[#E2D8C8] bg-[#FAF7F2] px-4 py-3 text-xs text-[#5E5044]">
          If you believe this restriction was applied in error, contact a platform administrator to review and restore your account status.
        </div>

        <div className="mt-7 flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            disabled={refreshing || signingOut}
            onClick={() => void handleRefresh()}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] px-4 py-2.5 text-sm font-medium text-[#231B15] transition-colors hover:bg-[#F3EDE2] disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'Checking Status...' : 'Check Status'}
          </button>

          <button
            type="button"
            disabled={signingOut || refreshing}
            onClick={() => void handleLogout()}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#231B15] px-4 py-2.5 text-sm font-medium text-[#FAF7F2] transition-colors hover:bg-[#3A2E25] disabled:opacity-50"
          >
            <LogOut className="h-4 w-4" />
            {signingOut ? 'Signing Out...' : 'Sign Out'}
          </button>
        </div>
      </div>
    </div>
  );
}
