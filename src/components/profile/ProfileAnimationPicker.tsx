import React, { useEffect, useState } from 'react';
import { Check, Crown, Lock, Play, Shield, Sparkles } from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import { useToast } from '@/src/components/ui/Toast';
import {
  PROFILE_ANIMATIONS,
  getProfileAnimationDef,
  getRarityBadgeClass,
  getRarityLabel,
  isProfileAnimationUnlocked,
  type ProfileAnimationDef,
} from '@/src/lib/profileAnimations';
import { getVerifiedMemberBadge, updateProfileAnimation } from '@/src/services/firestoreService';
import { ProfileAnimationOverlay } from '@/src/components/profile/ProfileAnimationOverlay';

interface ProfileAnimationPickerProps {
  /** Optional callback triggered whenever an animation is equipped or previewed */
  onPreview?: (animationId: string) => void;
}

export function ProfileAnimationPicker({ onPreview }: ProfileAnimationPickerProps) {
  const { user, profile, streak, isDemo, isOwner, isAdmin, refreshUserData } = useAuth();
  const { showToast } = useToast();

  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [localPreview, setLocalPreview] = useState<{ id: string; key: number } | null>(null);
  const [isModerator, setIsModerator] = useState(false);

  useEffect(() => {
    if (!user || isDemo) {
      setIsModerator(false);
      return;
    }
    let active = true;
    getVerifiedMemberBadge(user.uid)
      .then((badge) => {
        if (active) setIsModerator(badge?.roleBadge === 'moderator');
      })
      .catch(() => {
        if (active) setIsModerator(false);
      });
    return () => {
      active = false;
    };
  }, [user, isDemo]);

  const longestStreak = Math.max(streak?.longestStreak ?? 0, streak?.currentStreak ?? 0);
  const hasAllAccess = isOwner || isAdmin;
  const equippedId = profile?.profileAnimation || 'none';
  const equippedDef = getProfileAnimationDef(equippedId);

  const triggerPreview = (animId: string) => {
    if (onPreview) {
      onPreview(animId);
    } else {
      setLocalPreview((prev) => ({ id: animId, key: (prev?.key ?? 0) + 1 }));
    }
  };

  const handleSelect = async (anim: ProfileAnimationDef) => {
    if (!user || isDemo) {
      triggerPreview(anim.id);
      showToast('Sign in to unlock and equip profile animations.', 'info');
      return;
    }

    const unlocked = isProfileAnimationUnlocked(anim.id, longestStreak, hasAllAccess, isModerator);
    if (!unlocked) {
      triggerPreview(anim.id);
      const remaining = Math.max(1, anim.requiredStreakDays - longestStreak);
      showToast(
        anim.modEligible
          ? `Previewing ${anim.name}. Unlocked for Moderators or at a ${anim.requiredStreakDays}-day streak (${remaining} more ${remaining === 1 ? 'day' : 'days'}).`
          : `Previewing ${anim.name}. Reach a ${anim.requiredStreakDays}-day daily streak (${remaining} more ${remaining === 1 ? 'day' : 'days'}) to unlock.`,
        'info'
      );
      return;
    }

    if (anim.id === equippedId) {
      triggerPreview(anim.id);
      return;
    }

    setSavingId(anim.id);
    try {
      await updateProfileAnimation(user.uid, anim.id);
      await refreshUserData();
      triggerPreview(anim.id);
      showToast(
        anim.id === 'none'
          ? 'Profile animation cleared.'
          : `${anim.name} equipped! It will play whenever anyone opens your profile.`,
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Unable to equip profile animation.',
        'error'
      );
    } finally {
      setSavingId(null);
    }
  };

  const unlockedCount = PROFILE_ANIMATIONS.filter((a) =>
    isProfileAnimationUnlocked(a.id, longestStreak, hasAllAccess, isModerator)
  ).length;

  return (
    <div className="pt-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-mint-ink)]" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-medium text-[var(--text-espresso)]">
                Profile Entrance Animations
              </p>
              {hasAllAccess ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#FBBF24]/18 px-2 py-0.5 text-[10px] font-semibold text-[#D97706] dark:text-[#FBBF24]">
                  <Crown className="h-2.5 w-2.5" />
                  {isOwner ? 'Owner · All Unlocked' : 'Admin · All Unlocked'}
                </span>
              ) : isModerator ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#0EA5E9]/18 px-2 py-0.5 text-[10px] font-semibold text-[#0284C7] dark:text-[#38BDF8]">
                  <Shield className="h-2.5 w-2.5" />
                  Moderator · Aegis Unlocked
                </span>
              ) : null}
            </div>
            <p className="mt-0.5 text-xs text-[var(--text-umber)]">
              Plays automatically whenever you or anyone opens your profile.{' '}
              <span className="font-mono-tabular font-medium text-[var(--text-espresso)]">
                {unlockedCount}/{PROFILE_ANIMATIONS.length}
              </span>{' '}
              unlocked · Best streak: <span className="font-mono-tabular">{longestStreak}d</span>
            </p>
          </div>
        </div>

        {equippedDef.id !== 'none' && (
          <button
            type="button"
            onClick={() => triggerPreview(equippedDef.id)}
            className="inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-3 py-1 text-xs font-medium text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)]"
          >
            <Play className="h-3 w-3 text-[var(--brand-mint-ink)]" />
            Preview
          </button>
        )}
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        {PROFILE_ANIMATIONS.map((anim) => {
          const unlocked = isProfileAnimationUnlocked(anim.id, longestStreak, hasAllAccess, isModerator);
          const equipped = user && !isDemo && equippedId === anim.id;
          const isHovered = hoveredId === anim.id;
          const isSaving = savingId === anim.id;

          return (
            <button
              key={anim.id}
              type="button"
              disabled={Boolean(savingId)}
              onMouseEnter={() => setHoveredId(anim.id)}
              onMouseLeave={() => setHoveredId((prev) => (prev === anim.id ? null : prev))}
              onFocus={() => setHoveredId(anim.id)}
              onBlur={() => setHoveredId((prev) => (prev === anim.id ? null : prev))}
              onClick={() => void handleSelect(anim)}
              className={`group relative flex flex-col overflow-hidden rounded-xl border text-left transition-all ${
                equipped
                  ? 'border-[var(--brand-mint)] ring-1 ring-[var(--brand-mint)] bg-[var(--lg-surface-subtle)]'
                  : unlocked
                    ? 'border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] hover:border-[var(--brand-mint)]/55'
                    : 'border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] opacity-80 hover:opacity-100'
              } disabled:opacity-60`}
            >
              {/* Animated Thumbnail */}
              <div
                className="relative h-20 w-full overflow-hidden"
                style={{ background: anim.swatchGradient }}
              >
                {anim.id !== 'none' && (isHovered || equipped) && (
                  <ProfileAnimationOverlay
                    animationId={anim.id}
                    mode="card"
                    loop={true}
                    forcePlay={true}
                  />
                )}
                {anim.id === 'none' && (
                  <div className="flex h-full items-center justify-center text-[11px] font-medium text-white/55">
                    Clean
                  </div>
                )}

                {/* Top corner status */}
                <div className="absolute right-1.5 top-1.5 flex items-center gap-1">
                  {equipped ? (
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#00D68F] text-[#041B16] shadow-sm">
                      <Check className="h-3 w-3 stroke-[2.75]" />
                    </span>
                  ) : !unlocked ? (
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-black/55 text-white/90">
                      <Lock className="h-2.5 w-2.5" />
                    </span>
                  ) : null}
                </div>

                {/* Bottom milestone pill */}
                {anim.requiredStreakDays > 0 && (
                  <span className="font-mono-tabular absolute bottom-1.5 left-1.5 rounded-full bg-black/55 px-1.5 py-0.5 text-[9px] font-semibold text-white/95">
                    {anim.modEligible
                      ? unlocked
                        ? 'Mod · Aegis ✓'
                        : `Mod / ${anim.requiredStreakDays}d`
                      : unlocked
                        ? `${anim.requiredStreakDays}d ✓`
                        : `${anim.requiredStreakDays}d streak`}
                  </span>
                )}
              </div>

              {/* Meta Footer */}
              <div className="flex flex-1 flex-col justify-between gap-1 p-2.5">
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate text-xs font-semibold text-[var(--text-espresso)]">
                    {isSaving ? 'Equipping...' : anim.name}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1">
                  <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${getRarityBadgeClass(anim.rarity)}`}>
                    {getRarityLabel(anim.rarity)}
                  </span>
                  <span className="text-[10px] text-[var(--text-muted)]">
                    {equipped ? 'Equipped' : unlocked ? 'Equip' : 'Preview'}
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {!onPreview && localPreview && (
        <ProfileAnimationOverlay
          animationId={localPreview.id}
          playKey={localPreview.key}
          mode="viewport"
          forcePlay={true}
        />
      )}
    </div>
  );
}
