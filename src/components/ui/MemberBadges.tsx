import React from 'react';
import { BadgeCheck, Crown, Shield, ShieldCheck } from 'lucide-react';
import type { MemberRoleBadge, VerifiedMember } from '@/src/types';

export function resolveMemberBadgeState(
  badge?: Partial<VerifiedMember> | null,
  overrides?: { isOwner?: boolean; isAdmin?: boolean; isVerified?: boolean }
): { roleBadge: MemberRoleBadge; isVerified: boolean } {
  const rawRole = badge?.roleBadge;
  const roleBadge: MemberRoleBadge = overrides?.isOwner
    ? 'owner'
    : overrides?.isAdmin
    ? 'admin'
    : rawRole === 'owner' || rawRole === 'admin' || rawRole === 'moderator'
    ? rawRole
    : 'member';

  const isVerified = Boolean(
    overrides?.isVerified ||
      overrides?.isOwner ||
      overrides?.isAdmin ||
      badge?.verified ||
      roleBadge === 'owner' ||
      roleBadge === 'admin'
  );

  return { roleBadge, isVerified };
}

interface MemberNameBadgesProps {
  roleBadge?: MemberRoleBadge;
  isVerified?: boolean;
  size?: 'sm' | 'md';
  className?: string;
}

/**
 * Subtle inline identity icons next to a member's name:
 * - Crown for Owner
 * - ShieldCheck for Admin
 * - Shield for Moderator
 * - BadgeCheck tick for Verified SkillSwappers
 */
export function MemberNameBadges({
  roleBadge = 'member',
  isVerified = false,
  size = 'sm',
  className = '',
}: MemberNameBadgesProps) {
  const iconCls = size === 'md' ? 'h-4 w-4' : 'h-3.5 w-3.5';
  if (roleBadge === 'member' && !isVerified) return null;

  return (
    <span className={`inline-flex shrink-0 items-center gap-1 align-middle ${className}`}>
      {roleBadge === 'owner' && (
        <span
          title="Owner"
          aria-label="Owner"
          className="inline-flex items-center text-amber-500"
        >
          <Crown className={iconCls} strokeWidth={2.2} />
        </span>
      )}
      {roleBadge === 'admin' && (
        <span
          title="Admin"
          aria-label="Admin"
          className="inline-flex items-center text-sky-500"
        >
          <ShieldCheck className={iconCls} strokeWidth={2.2} />
        </span>
      )}
      {roleBadge === 'moderator' && (
        <span
          title="Moderator"
          aria-label="Moderator"
          className="inline-flex items-center text-indigo-400"
        >
          <Shield className={iconCls} strokeWidth={2.2} />
        </span>
      )}
      {isVerified && (
        <span
          title="Verified SkillSwapper"
          aria-label="Verified SkillSwapper"
          className="inline-flex items-center text-[var(--brand-mint-ink)]"
        >
          <BadgeCheck className={iconCls} strokeWidth={2.2} />
        </span>
      )}
    </span>
  );
}

interface MemberRoleBioTagsProps {
  roleBadge?: MemberRoleBadge;
  isVerified?: boolean;
  className?: string;
}

/**
 * Discord-style compact role tags displayed inside a member's profile bio / card.
 */
export function MemberRoleBioTags({
  roleBadge = 'member',
  isVerified = false,
  className = '',
}: MemberRoleBioTagsProps) {
  if (roleBadge === 'member' && !isVerified) return null;

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`} aria-label="Member roles">
      {roleBadge === 'owner' && (
        <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/35 bg-amber-500/12 px-2 py-0.5 text-[11px] font-semibold tracking-tight text-amber-500">
          <Crown className="h-3 w-3 shrink-0" strokeWidth={2.2} />
          Owner
        </span>
      )}
      {roleBadge === 'admin' && (
        <span className="inline-flex items-center gap-1.5 rounded-md border border-sky-500/35 bg-sky-500/12 px-2 py-0.5 text-[11px] font-semibold tracking-tight text-sky-400">
          <ShieldCheck className="h-3 w-3 shrink-0" strokeWidth={2.2} />
          Admin
        </span>
      )}
      {roleBadge === 'moderator' && (
        <span className="inline-flex items-center gap-1.5 rounded-md border border-indigo-400/35 bg-indigo-400/12 px-2 py-0.5 text-[11px] font-semibold tracking-tight text-indigo-300">
          <Shield className="h-3 w-3 shrink-0" strokeWidth={2.2} />
          Moderator
        </span>
      )}
      {isVerified && (
        <span className="inline-flex items-center gap-1.5 rounded-md border border-[#00D68F]/35 bg-[#00D68F]/10 px-2 py-0.5 text-[11px] font-semibold tracking-tight text-[var(--brand-mint-ink)]">
          <BadgeCheck className="h-3 w-3 shrink-0" strokeWidth={2.2} />
          Verified SkillSwapper
        </span>
      )}
    </div>
  );
}
