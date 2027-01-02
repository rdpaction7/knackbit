import React, { useEffect, useState } from 'react';
import { Calendar, Coins, Crown, Flame, Lock, PlayCircle, Sparkles } from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import { useToast } from '@/src/components/ui/Toast';
import { SKILLCOIN_RULES } from '@/src/lib/constants';
import {
  UNLOCKABLE_PROFILE_ANIMATIONS,
  getRarityBadgeClass,
  getRarityLabel,
  isProfileAnimationUnlocked,
} from '@/src/lib/profileAnimations';
import { ProfileAnimationOverlay } from '@/src/components/profile/ProfileAnimationOverlay';
import { verifyRewardedAdCompletion } from '@/src/services/apiService';
import {
  claimDailyStreak,
  getUtcDateKey,
  listUserTransactions,
} from '@/src/services/firestoreService';
import type { CoinTransaction } from '@/src/types';

interface WalletRewardsPageProps {
  onOpenAuth: () => void;
}

function formatTransactionType(type: CoinTransaction['type']): string {
  switch (type) {
    case 'welcome_bonus':
      return 'Welcome Bonus';
    case 'daily_streak':
      return 'Daily Streak';
    case 'course_purchase':
      return 'Course Purchase';
    case 'course_sale':
      return 'Course Sale';
    case 'creator_view_reward':
      return 'View Milestone';
    case 'admin_grant':
      return 'Admin Grant';
    case 'admin_deduct':
      return 'Admin Deduction';
    default:
      return type;
  }
}

export function WalletRewardsPage({ onOpenAuth }: WalletRewardsPageProps) {
  const { user, wallet, streak, profile, isDemo, isOwner, isAdmin, refreshUserData } = useAuth();
  const { showToast } = useToast();

  const [transactions, setTransactions] = useState<CoinTransaction[]>([]);
  const [loadingTx, setLoadingTx] = useState(true);
  const [claiming, setClaiming] = useState(false);
  const [adStatusMsg, setAdStatusMsg] = useState<string | null>(null);
  const [checkingAd, setCheckingAd] = useState(false);
  const [previewAnim, setPreviewAnim] = useState<{ id: string; key: number } | null>(null);
  const [hoveredAnimId, setHoveredAnimId] = useState<string | null>(null);

  const loadTransactions = async () => {
    if (!user) {
      setTransactions([]);
      setLoadingTx(false);
      return;
    }
    setLoadingTx(true);
    try {
      const list = await listUserTransactions(user.uid);
      setTransactions(list);
    } catch {
      setTransactions([]);
    } finally {
      setLoadingTx(false);
    }
  };

  useEffect(() => {
    void loadTransactions();
  }, [user?.uid, wallet?.balance]);

  if (!user || isDemo) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16 pb-24 text-center sm:px-6 sm:py-24 md:pb-16">
        <h1 className="text-4xl font-semibold tracking-[-0.03em] text-[#231B15] sm:text-5xl">
          SkillCoin Wallet
        </h1>
        <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-[#5E5044]">
          Sign in to claim your 10 SkillCoin welcome bonus, track daily check-in streaks, and inspect your transaction ledger.
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="mt-7 rounded-full bg-[#231B15] px-7 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90"
        >
          Sign In to View Wallet
        </button>
      </div>
    );
  }

  const todayKey = getUtcDateKey();
  const claimedToday = streak?.lastClaimDate === todayKey;

  const last14Days = Array.from({ length: 14 }, (_, i) => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - (13 - i));
    return d.toISOString().slice(0, 10);
  });
  const claimSet = new Set(streak?.claimHistory || []);

  const handleDailyCheckIn = async () => {
    if (claiming || claimedToday) return;
    setClaiming(true);
    try {
      const res = await claimDailyStreak(user.uid);
      if (res.alreadyClaimed) {
        showToast('Today’s daily streak reward was already claimed.', 'info');
      } else {
        const unlockedNow = UNLOCKABLE_PROFILE_ANIMATIONS.find(
          (a) => a.requiredStreakDays === res.currentStreak
        );
        if (unlockedNow) {
          setPreviewAnim((prev) => ({ id: unlockedNow.id, key: (prev?.key ?? 0) + 1 }));
          showToast(
            `Day ${res.currentStreak}! You unlocked the "${unlockedNow.name}" profile animation + ${SKILLCOIN_RULES.DAILY_STREAK_REWARD} SC! Equip it in Profile → Appearance.`,
            'success'
          );
        } else {
          showToast(
            `Checked in! +${SKILLCOIN_RULES.DAILY_STREAK_REWARD} SkillCoins added (Day ${res.currentStreak} streak).`,
            'success'
          );
        }
      }
      await refreshUserData();
      await loadTransactions();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to claim daily streak.', 'error');
    } finally {
      setClaiming(false);
    }
  };

  const handleRewardedAdCheck = async () => {
    setCheckingAd(true);
    setAdStatusMsg(null);
    try {
      const res = await verifyRewardedAdCompletion();
      setAdStatusMsg(
        res.error ||
          'Rewarded-ad server-side verification (SSV) is not configured yet. No coins were awarded.'
      );
    } catch (err) {
      setAdStatusMsg(
        err instanceof Error ? err.message : 'Rewarded-ad verification is currently unavailable.'
      );
    } finally {
      setCheckingAd(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-5xl min-w-0 px-4 py-10 pb-28 sm:px-6 sm:py-14 md:pb-16 lg:px-8">
      {/* Monumental Balance Masthead directly on canvas */}
      <header className="flex flex-col justify-between gap-6 border-b border-[#E2D8C8] pb-10 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium text-[#847566]">Available Balance</p>
          <p className="font-mono-tabular mt-2 text-5xl font-semibold tracking-[-0.04em] text-[#231B15] sm:text-7xl">
            {wallet?.balance ?? 0}{' '}
            <span className="text-2xl font-normal tracking-normal text-[#8C6239] sm:text-3xl">SC</span>
          </p>
          <p className="mt-3 max-w-lg text-sm text-[#5E5044]">
            SkillCoins are reserved strictly for paid courses (1–50 SC). Direct swaps and messages are always free.
          </p>
        </div>

        <button
          type="button"
          disabled={claiming || claimedToday}
          onClick={handleDailyCheckIn}
          className="inline-flex min-h-[44px] w-full shrink-0 items-center justify-center whitespace-nowrap rounded-full bg-[#231B15] px-7 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:bg-[#E2D8C8] disabled:text-[#5E5044] sm:w-auto"
        >
          {claimedToday
            ? 'Checked In Today'
            : claiming
            ? 'Checking in...'
            : `Claim Daily +${SKILLCOIN_RULES.DAILY_STREAK_REWARD} SC`}
        </button>
      </header>

      {/* Open Hairline 3-Col Summary Strip */}
      <section className="grid grid-cols-1 divide-y divide-[#E2D8C8] border-b border-[#E2D8C8] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="py-6 sm:pr-8">
          <div className="flex items-center gap-2 text-xs text-[#847566]">
            <Coins className="h-3.5 w-3.5 text-[#8C6239]" />
            <span>Lifetime Flow</span>
          </div>
          <p className="font-mono-tabular mt-2 text-2xl font-semibold tracking-tight text-[#231B15]">
            {wallet?.totalEarned ?? 0}{' '}
            <span className="text-sm font-normal text-[#847566]">earned</span>
          </p>
          <p className="font-mono-tabular mt-0.5 text-xs text-[#5E5044]">
            {wallet?.totalSpent ?? 0} SC spent on courses
          </p>
        </div>

        <div className="py-6 sm:px-8">
          <div className="flex items-center gap-2 text-xs text-[#847566]">
            <Flame className="h-3.5 w-3.5 text-[#8C6239]" />
            <span>Daily Streak (UTC)</span>
          </div>
          <p className="font-mono-tabular mt-2 text-2xl font-semibold tracking-tight text-[#231B15]">
            {streak?.currentStreak ?? 0}{' '}
            <span className="text-sm font-normal text-[#847566]">days</span>
          </p>
          <p className="font-mono-tabular mt-0.5 text-xs text-[#5E5044]">
            Longest: {streak?.longestStreak ?? 0} days · +{SKILLCOIN_RULES.DAILY_STREAK_REWARD} SC/day
          </p>
        </div>

        <div className="py-6 sm:pl-8">
          <div className="flex items-center gap-2 text-xs text-[#847566]">
            <Calendar className="h-3.5 w-3.5 text-[#4E5D42]" />
            <span>League &amp; Standing</span>
          </div>
          <p className="mt-2 text-2xl font-semibold tracking-[-0.02em] text-[#231B15]">
            {profile?.league || 'Bronze'}
          </p>
          <p className="font-mono-tabular mt-0.5 text-xs text-[#5E5044]">
            {profile?.xp ?? 0} XP · {profile?.swapsCompleted ?? 0} completed swaps
          </p>
        </div>
      </section>

      {/* Open 14-Day Check-In Strip */}
      <section className="border-b border-[#E2D8C8] py-10">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-baseline">
          <h2 className="text-xl font-semibold tracking-[-0.02em] text-[#231B15]">
            14-Day Check-In Rhythm
          </h2>
          <p className="font-mono-tabular text-xs text-[#847566]">UTC day · {todayKey}</p>
        </div>

        <div className="mt-6 grid grid-cols-7 gap-2 sm:grid-cols-14">
          {last14Days.map((day) => {
            const hit = claimSet.has(day);
            const isToday = day === todayKey;
            return (
              <div
                key={day}
                title={`${day}${hit ? ' — Claimed' : isToday ? ' — Today' : ''}`}
                className={`flex min-w-0 flex-col items-center justify-center rounded-xl py-3 text-center transition-colors ${
                  hit
                    ? 'bg-[#F2F5EE] text-[#324028]'
                    : isToday
                    ? 'bg-[#F3EDE2] text-[#231B15] ring-1 ring-[#8C6239]'
                    : 'bg-[#FAF7F2] text-[#847566]'
                }`}
              >
                <span className="font-mono-tabular text-[11px] font-semibold leading-none">
                  {day.slice(8)}
                </span>
                <span className="mt-1.5 text-[10px] leading-none opacity-80">
                  {hit ? '✓' : isToday ? '•' : '—'}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Profile Animation Streak Milestones */}
      {(() => {
        const longestStreak = Math.max(streak?.longestStreak ?? 0, streak?.currentStreak ?? 0);
        const hasAllAccess = isOwner || isAdmin;
        const nextMilestone = UNLOCKABLE_PROFILE_ANIMATIONS.find(
          (a) => a.requiredStreakDays > longestStreak
        );
        const unlockedCount = UNLOCKABLE_PROFILE_ANIMATIONS.filter((a) =>
          isProfileAnimationUnlocked(a.id, longestStreak, hasAllAccess)
        ).length;
        const pctToNext = nextMilestone
          ? Math.min(100, Math.round((longestStreak / nextMilestone.requiredStreakDays) * 100))
          : 100;

        return (
          <section className="border-b border-[#E2D8C8] py-10">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[var(--brand-mint-ink)]" />
                  <h2 className="text-xl font-semibold tracking-[-0.02em] text-[#231B15]">
                    Profile Animation Rewards
                  </h2>
                  {hasAllAccess && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#FBBF24]/18 px-2.5 py-0.5 text-[11px] font-semibold text-[#D97706] dark:text-[#FBBF24]">
                      <Crown className="h-3 w-3" />
                      {isOwner ? `Owner · All ${UNLOCKABLE_PROFILE_ANIMATIONS.length} Unlocked` : 'Admin · All Unlocked'}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-[#5E5044]">
                  {nextMilestone && !hasAllAccess
                    ? `${nextMilestone.requiredStreakDays - longestStreak} more streak day(s) to unlock ${nextMilestone.name}. Tap any card to preview, equip unlocked ones in Profile → Appearance.`
                    : 'All streak animations unlocked! Equip your favorite anytime in Profile → Appearance.'}
                </p>
              </div>
              <span className="font-mono-tabular text-xs font-semibold text-[#5E5044]">
                {unlockedCount}/{UNLOCKABLE_PROFILE_ANIMATIONS.length} unlocked
              </span>
            </div>

            {!hasAllAccess && nextMilestone && (
              <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-[#F3EDE2]">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${pctToNext}%`,
                    background: 'linear-gradient(90deg, #00D68F 0%, #34E5AB 100%)',
                  }}
                />
              </div>
            )}

            <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {UNLOCKABLE_PROFILE_ANIMATIONS.map((anim) => {
                const unlocked = isProfileAnimationUnlocked(anim.id, longestStreak, hasAllAccess);
                const isHovered = hoveredAnimId === anim.id;
                const equipped = profile?.profileAnimation === anim.id;
                return (
                  <button
                    key={anim.id}
                    type="button"
                    onMouseEnter={() => setHoveredAnimId(anim.id)}
                    onMouseLeave={() => setHoveredAnimId((prev) => (prev === anim.id ? null : prev))}
                    onClick={() => {
                      setPreviewAnim((prev) => ({ id: anim.id, key: (prev?.key ?? 0) + 1 }));
                      showToast(
                        unlocked
                          ? `Previewing ${anim.name}. Equip it in Profile → Appearance.`
                          : `Previewing ${anim.name}. Unlocks at ${anim.requiredStreakDays}-day streak.`,
                        'info'
                      );
                    }}
                    className={`group overflow-hidden rounded-xl border text-left transition-all ${
                      equipped
                        ? 'border-[var(--brand-mint)] ring-1 ring-[var(--brand-mint)]'
                        : unlocked
                          ? 'border-[var(--lg-border)] hover:border-[var(--brand-mint)]/60'
                          : 'border-[var(--lg-border)] opacity-85 hover:opacity-100'
                    }`}
                  >
                    <div
                      className="relative h-20 w-full overflow-hidden"
                      style={{ background: anim.swatchGradient }}
                    >
                      {(isHovered || equipped) && (
                        <ProfileAnimationOverlay
                          animationId={anim.id}
                          mode="card"
                          loop={true}
                          forcePlay={true}
                        />
                      )}
                      <span className="font-mono-tabular absolute bottom-1.5 left-1.5 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-semibold text-white">
                        Day {anim.requiredStreakDays}
                      </span>
                      {!unlocked && (
                        <span className="absolute right-1.5 top-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-black/55 text-white">
                          <Lock className="h-2.5 w-2.5" />
                        </span>
                      )}
                    </div>
                    <div className="bg-[var(--lg-surface)] p-2.5">
                      <p className="truncate text-xs font-semibold text-[#231B15]">{anim.name}</p>
                      <div className="mt-1 flex items-center justify-between gap-1">
                        <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${getRarityBadgeClass(anim.rarity)}`}>
                          {getRarityLabel(anim.rarity)}
                        </span>
                        <span className="text-[10px] font-medium text-[#847566]">
                          {equipped ? 'Equipped' : unlocked ? 'Unlocked' : `${Math.max(0, anim.requiredStreakDays - longestStreak)}d left`}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        );
      })()}

      {/* Quiet Optional Rewarded Ad Verification Row */}
      <section className="flex flex-col justify-between gap-5 border-b border-[#E2D8C8] py-8 sm:flex-row sm:items-center">
        <div className="max-w-xl">
          <p className="text-xs font-medium text-[#8C6239]">Optional · Server-Side Verified</p>
          <h2 className="mt-1 text-base font-semibold text-[#231B15]">Rewarded Ad Verification</h2>
          <p className="mt-1 text-xs leading-relaxed text-[#5E5044]">
            Video ad credits require a verified server-side callback (SSV) from an ad provider before SkillCoins are granted.
          </p>
          {adStatusMsg && (
            <p className="mt-2.5 text-xs font-medium text-[#5E5044]">{adStatusMsg}</p>
          )}
        </div>

        <button
          type="button"
          disabled={checkingAd}
          onClick={handleRewardedAdCheck}
          className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full border border-[#E2D8C8] px-4 py-1.5 text-xs font-medium text-[#231B15] transition-colors hover:bg-[#F3EDE2] disabled:opacity-60"
        >
          <PlayCircle className="h-3.5 w-3.5 text-[#8C6239]" />
          {checkingAd ? 'Checking...' : 'Check Ad Status'}
        </button>
      </section>

      {/* Open Hairline Transaction Ledger */}
      <section className="pt-10">
        <h2 className="text-xl font-semibold tracking-[-0.02em] text-[#231B15]">
          Transaction Ledger
        </h2>

        {loadingTx ? (
          <p className="mt-5 text-sm text-[#847566]">Loading transaction history...</p>
        ) : transactions.length === 0 ? (
          <p className="mt-5 text-sm text-[#5E5044]">No wallet transactions recorded yet.</p>
        ) : (
          <>
            {/* Mobile Stacked Rows */}
            <div className="mt-4 divide-y divide-[#E2D8C8]/75 sm:hidden">
              {transactions.map((tx) => (
                <div key={tx.id} className="space-y-1 py-4">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs font-medium text-[#8C6239]">
                      {formatTransactionType(tx.type)}
                    </span>
                    <span
                      className={`font-mono-tabular whitespace-nowrap text-sm font-semibold ${
                        tx.amount >= 0 ? 'text-[#4E5D42]' : 'text-[#A1452C]'
                      }`}
                    >
                      {tx.amount >= 0 ? `+${tx.amount}` : tx.amount} SC
                    </span>
                  </div>
                  <p className="text-sm text-[#231B15]">{tx.reason}</p>
                  <p className="font-mono-tabular text-xs text-[#847566]">
                    Balance after: {tx.balanceAfter} SC
                  </p>
                </div>
              ))}
            </div>

            {/* Desktop Tabular Ledger */}
            <div className="mt-5 hidden overflow-x-auto sm:block">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E2D8C8] text-xs text-[#847566]">
                    <th className="whitespace-nowrap py-3 pr-4 font-medium">Type</th>
                    <th className="py-3 pr-4 font-medium">Details</th>
                    <th className="whitespace-nowrap py-3 pr-4 text-right font-medium">Amount</th>
                    <th className="whitespace-nowrap py-3 text-right font-medium">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2D8C8]/70">
                  {transactions.map((tx) => (
                    <tr key={tx.id}>
                      <td className="whitespace-nowrap py-4 pr-4 text-xs font-medium text-[#5E5044]">
                        {formatTransactionType(tx.type)}
                      </td>
                      <td className="py-4 pr-4 text-sm text-[#231B15]">{tx.reason}</td>
                      <td
                        className={`font-mono-tabular whitespace-nowrap py-4 pr-4 text-right text-sm font-semibold ${
                          tx.amount >= 0 ? 'text-[#4E5D42]' : 'text-[#A1452C]'
                        }`}
                      >
                        {tx.amount >= 0 ? `+${tx.amount}` : tx.amount} SC
                      </td>
                      <td className="font-mono-tabular whitespace-nowrap py-4 text-right text-sm text-[#231B15]">
                        {tx.balanceAfter} SC
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {previewAnim && (
        <ProfileAnimationOverlay
          animationId={previewAnim.id}
          playKey={previewAnim.key}
          mode="viewport"
          forcePlay={true}
        />
      )}
    </div>
  );
}
