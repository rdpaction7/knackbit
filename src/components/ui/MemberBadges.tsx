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
 * Crisp inline identity icons next to a member's name:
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
          title="Platform Owner"
          aria-label="Owner"
          className="ss-role-icon-owner inline-flex items-center"
        >
          <Crown className={iconCls} strokeWidth={2.3} />
        </span>
      )}
      {roleBadge === 'admin' && (
        <span
          title="Administrator"
          aria-label="Admin"
          className="ss-role-icon-admin inline-flex items-center"
        >
          <ShieldCheck className={iconCls} strokeWidth={2.3} />
        </span>
      )}
      {roleBadge === 'moderator' && (
        <span
          title="Community Moderator"
          aria-label="Moderator"
          className="ss-role-icon-mod inline-flex items-center"
        >
          <Shield className={iconCls} strokeWidth={2.3} />
        </span>
      )}
      {isVerified && (
        <span
          title="Verified SkillSwapper"
          aria-label="Verified SkillSwapper"
          className="ss-role-icon-verified inline-flex items-center"
        >
          <BadgeCheck className={iconCls} strokeWidth={2.3} />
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
 * Discord-style role tags displayed inside a member's bio / profile card.
 * Styled with dual-theme CSS tokens for crisp contrast in both Light and Dark mode.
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
        <span className="ss-role-tag ss-role-owner">
          <span className="ss-role-tag-dot" aria-hidden="true">
            <Crown className="h-3 w-3" strokeWidth={2.4} />
          </span>
          Owner
        </span>
      )}
      {roleBadge === 'admin' && (
        <span className="ss-role-tag ss-role-admin">
          <span className="ss-role-tag-dot" aria-hidden="true">
            <ShieldCheck className="h-3 w-3" strokeWidth={2.4} />
          </span>
          Admin
        </span>
      )}
      {roleBadge === 'moderator' && (
        <span className="ss-role-tag ss-role-mod">
          <span className="ss-role-tag-dot" aria-hidden="true">
            <Shield className="h-3 w-3" strokeWidth={2.4} />
          </span>
          Moderator
        </span>
      )}
      {isVerified && (
        <span className="ss-role-tag ss-role-verified">
          <span className="ss-role-tag-dot" aria-hidden="true">
            <BadgeCheck className="h-3 w-3" strokeWidth={2.4} />
          </span>
          Verified SkillSwapper
        </span>
      )}
    </div>
  );
}
