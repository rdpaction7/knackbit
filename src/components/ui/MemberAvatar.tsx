import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { AvatarVariant, PaletteName, ProfileReaction } from '@winkfold/avatars';
import { useUiSettings } from '@/src/contexts/UiSettingsContext';
import { getCachedWinkfoldAvatar, loadWinkfoldAvatar } from '@/src/lib/winkfoldLoader';

export const WINKFOLD_STYLES: ReadonlyArray<{ id: Exclude<AvatarVariant, 'all'>; label: string }> = [
  { id: 'profiles', label: 'Profiles' },
  { id: 'blocks', label: 'Blocks' },
  { id: 'doodles', label: 'Doodles' },
  { id: 'bloom', label: 'Bloom' },
  { id: 'bauhaus', label: 'Bauhaus' },
  { id: 'planets', label: 'Planets' },
  { id: 'petals', label: 'Petals' },
  { id: 'pixels', label: 'Pixels' },
  { id: 'blots', label: 'Blots' },
  { id: 'stamps', label: 'Stamps' },
];

export const WINKFOLD_PALETTES: ReadonlyArray<{ id: PaletteName; label: string; swatch: string }> = [
  { id: 'ocean', label: 'Ocean', swatch: '#0077B6' },
  { id: 'mono', label: 'Mono', swatch: '#3F3F46' },
  { id: 'vivid', label: 'Vivid', swatch: '#108DFB' },
  { id: 'pastel', label: 'Pastel', swatch: '#BDB2FF' },
  { id: 'editorial', label: 'Stone', swatch: '#93A8AC' },
  { id: 'sunny', label: 'Warm', swatch: '#EE774D' },
];

const REACTION_SEQUENCE: readonly ProfileReaction[] = ['delight', 'curious', 'sleepy'];
const REACTION_DURATION_MS: Record<ProfileReaction, number> = {
  delight: 980,
  curious: 1100,
  sleepy: 1510,
};
const DEFAULT_PLAY_MS = 820;

export interface ParsedWinkfoldAvatar {
  isWinkfold: boolean;
  variant: AvatarVariant;
  palette: PaletteName;
  photoSrc?: string;
}

const VALID_VARIANTS = new Set<string>(WINKFOLD_STYLES.map((s) => s.id));
const VALID_PALETTES = new Set<string>(WINKFOLD_PALETTES.map((p) => p.id));

/**
 * Encodes a user-selected Winkfold style & palette inside the existing `avatarUrl` string field
 * so no Firestore schema or rule migration is needed.
 */
export function encodeWinkfoldAvatar(
  variant: Exclude<AvatarVariant, 'all'>,
  palette: PaletteName
): string {
  return `winkfold:${variant}:${palette}`;
}

export function parseMemberAvatarUrl(
  rawUrl?: string | null,
  defaultVariant: AvatarVariant = 'profiles',
  defaultPalette: PaletteName = 'ocean'
): ParsedWinkfoldAvatar {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { isWinkfold: true, variant: defaultVariant, palette: defaultPalette };
  }
  if (trimmed.startsWith('winkfold:')) {
    const parts = trimmed.split(':');
    const rawVariant = parts[1] || '';
    const rawPalette = parts[2] || '';
    return {
      isWinkfold: true,
      variant: VALID_VARIANTS.has(rawVariant) ? (rawVariant as AvatarVariant) : defaultVariant,
      palette: VALID_PALETTES.has(rawPalette) ? (rawPalette as PaletteName) : defaultPalette,
    };
  }
  return {
    isWinkfold: false,
    variant: defaultVariant,
    palette: defaultPalette,
    photoSrc: trimmed,
  };
}

interface MemberAvatarProps {
  name: string;
  seed?: string;
  src?: string | null;
  size?: number;
  variant?: AvatarVariant;
  palette?: PaletteName;
  shape?: 'circle' | 'square' | 'squircle';
  interactive?: boolean;
  /** Play the entrance animation once when this avatar mounts or changes identity. */
  playOnEnter?: boolean;
  className?: string;
  title?: string;
}

/**
 * Unified SkillSwap member avatar powered by @winkfold/avatars.
 * Runs a single lively animation on enter (for interactive profile avatars) and replays once
 * on tap/click. Rapid taps during an active animation are ignored and never stack.
 */
export function MemberAvatar({
  name,
  seed,
  src,
  size = 40,
  variant = 'profiles',
  palette = 'ocean',
  shape = 'circle',
  interactive = true,
  playOnEnter,
  className = '',
  title,
}: MemberAvatarProps) {
  const { lowAnimations } = useUiSettings();
  const parsed = parseMemberAvatarUrl(src, variant, palette);
  const resolvedSeed = (seed || name || 'SkillSwap Member').trim();
  const shouldPlayOnEnter = playOnEnter ?? interactive;

  const isAnimatingRef = useRef(false);
  const reactionIndexRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const [AvatarComp, setAvatarComp] = useState<ReturnType<typeof getCachedWinkfoldAvatar>>(() =>
    parsed.photoSrc ? null : getCachedWinkfoldAvatar()
  );
  const [activeReaction, setActiveReaction] = useState<ProfileReaction | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);

  useEffect(() => {
    if (parsed.photoSrc || AvatarComp) return;
    let cancelled = false;
    void loadWinkfoldAvatar()
      .then((comp) => {
        if (!cancelled) setAvatarComp(() => comp);
      })
      .catch(() => {
        // Keep clean initial placeholder if chunk fails to load
      });
    return () => {
      cancelled = true;
    };
  }, [parsed.photoSrc, AvatarComp]);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const triggerAnimation = useCallback(() => {
    // Strictly non-stacking: ignore taps until the previous animation completely finishes
    if (lowAnimations || isAnimatingRef.current) return;

    const nextReaction = REACTION_SEQUENCE[reactionIndexRef.current % REACTION_SEQUENCE.length];
    reactionIndexRef.current += 1;

    const isProfilePack = !parsed.photoSrc && parsed.variant === 'profiles';
    const durationMs = isProfilePack ? REACTION_DURATION_MS[nextReaction] : DEFAULT_PLAY_MS;

    isAnimatingRef.current = true;
    setActiveReaction(isProfilePack ? nextReaction : null);
    setIsPlaying(true);

    clearTimer();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      isAnimatingRef.current = false;
      setIsPlaying(false);
      setActiveReaction(null);
    }, durationMs);
  }, [clearTimer, lowAnimations, parsed.photoSrc, parsed.variant]);

  // Play once on enter (mount) or when switching to a different member profile (after avatar chunk is ready)
  useEffect(() => {
    if (!shouldPlayOnEnter || lowAnimations) return;
    if (!parsed.photoSrc && !AvatarComp) return;
    const raf = window.requestAnimationFrame(() => {
      triggerAnimation();
    });
    return () => {
      window.cancelAnimationFrame(raf);
    };
    // Only re-trigger when entering this avatar / changing person identity, not on every style tweak
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedSeed, shouldPlayOnEnter, lowAnimations, Boolean(AvatarComp), Boolean(parsed.photoSrc)]);

  useEffect(() => {
    return () => {
      clearTimer();
      isAnimatingRef.current = false;
    };
  }, [clearTimer]);

  const handleActivate = (e: React.MouseEvent | React.KeyboardEvent) => {
    if (!interactive) return;
    e.stopPropagation();
    triggerAnimation();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!interactive) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleActivate(e);
    }
  };

  const shapeCls =
    shape === 'circle' ? 'rounded-full' : shape === 'squircle' ? 'rounded-[28%]' : 'rounded-lg';

  return (
    <span
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      aria-label={interactive ? `Animate ${name}'s avatar` : undefined}
      onClick={interactive ? handleActivate : undefined}
      onKeyDown={interactive ? handleKeyDown : undefined}
      className={`inline-flex shrink-0 select-none items-center justify-center overflow-hidden ${shapeCls} ${
        interactive ? 'cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#008A5B]' : ''
      } ${isPlaying ? 'ss-pfp-play' : ''} ${className}`}
      style={{ width: size, height: size }}
    >
      <span className="pointer-events-none inline-flex h-full w-full items-center justify-center">
        {parsed.photoSrc ? (
          <img
            src={parsed.photoSrc}
            alt={title || `${name} profile picture`}
            title={title || name}
            width={size}
            height={size}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover"
          />
        ) : AvatarComp ? (
          <AvatarComp
            name={resolvedSeed}
            src={null}
            alt={title || `${name} profile picture`}
            title={title || name}
            size={size}
            variant={parsed.variant}
            colors={parsed.palette}
            shape={shape}
            interactive={false}
            reaction={activeReaction}
            motion={lowAnimations || !isPlaying ? 'off' : 'always'}
          />
        ) : (
          <span
            aria-hidden="true"
            className="flex h-full w-full items-center justify-center bg-[#00D68F]/14 font-semibold text-[var(--brand-pine)]"
            style={{ fontSize: Math.max(10, Math.round(size * 0.4)) }}
          >
            {(name || 'M').trim().slice(0, 1).toUpperCase()}
          </span>
        )}
      </span>
    </span>
  );
}
