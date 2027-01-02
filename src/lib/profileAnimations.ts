export type ProfileAnimationId =
  | 'none'
  | 'sakura_drift'
  | 'emerald_aurora'
  | 'ember_sparks'
  | 'cyber_matrix'
  | 'lightning_pulse'
  | 'frost_crystals'
  | 'golden_confetti'
  | 'neon_plasma'
  | 'bioluminescence'
  | 'water_vortex'
  | 'meteor_shower'
  | 'solar_eclipse'
  | 'sentinel_aegis'
  | 'sovereign_rift';

export type ProfileAnimationRarity = 'default' | 'common' | 'rare' | 'epic' | 'legendary' | 'mythic' | 'mod';

export interface ProfileAnimationDef {
  id: ProfileAnimationId;
  name: string;
  description: string;
  requiredStreakDays: number;
  rarity: ProfileAnimationRarity;
  accentColor: string;
  swatchGradient: string;
  durationMs?: number;
  modEligible?: boolean;
}

export const PROFILE_ANIMATIONS: ProfileAnimationDef[] = [
  {
    id: 'none',
    name: 'None',
    description: 'Clean minimal profile with no entrance effect.',
    requiredStreakDays: 0,
    rarity: 'default',
    accentColor: '#6B7F7A',
    swatchGradient: 'linear-gradient(135deg, #1E2E2B 0%, #0D1917 100%)',
  },
  {
    id: 'sakura_drift',
    name: 'Sakura Drift',
    description: 'Layered cherry blossom petals drifting on warm evening breeze with soft bokeh.',
    requiredStreakDays: 14,
    rarity: 'common',
    accentColor: '#FF8FB1',
    swatchGradient: 'linear-gradient(135deg, #4A1931 0%, #1F0F1A 55%, #FF8FB155 100%)',
  },
  {
    id: 'emerald_aurora',
    name: 'Emerald Aurora',
    description: 'Undulating northern-lights curtains in mint, teal, and sky shimmer.',
    requiredStreakDays: 30,
    rarity: 'common',
    accentColor: '#00D68F',
    swatchGradient: 'linear-gradient(135deg, #064236 0%, #071917 55%, #00D68F66 100%)',
  },
  {
    id: 'ember_sparks',
    name: 'Ember Sparks',
    description: 'Rising furnace sparks, flickering diamond embers, and warm heat haze.',
    requiredStreakDays: 45,
    rarity: 'rare',
    accentColor: '#FF6B35',
    swatchGradient: 'linear-gradient(135deg, #471A0C 0%, #170B08 55%, #FF6B3566 100%)',
  },
  {
    id: 'cyber_matrix',
    name: 'Cyber Rain',
    description: 'Multi-depth neon signal streams, dual laser scanlines, and HUD lock-on.',
    requiredStreakDays: 60,
    rarity: 'rare',
    accentColor: '#2EE4A6',
    swatchGradient: 'linear-gradient(135deg, #052E25 0%, #040F0D 55%, #2EE4A655 100%)',
  },
  {
    id: 'lightning_pulse',
    name: 'Thunder Strike',
    description: 'Forking electric cyan and violet lightning bolts with plasma shock rings.',
    requiredStreakDays: 75,
    rarity: 'epic',
    accentColor: '#5CE1E6',
    swatchGradient: 'linear-gradient(135deg, #162657 0%, #080E22 55%, #5CE1E666 100%)',
  },
  {
    id: 'frost_crystals',
    name: 'Winter Frost',
    description: 'Dendritic six-point crystalline snowflakes swirling through arctic mist.',
    requiredStreakDays: 90,
    rarity: 'epic',
    accentColor: '#93C5FD',
    swatchGradient: 'linear-gradient(135deg, #123354 0%, #071422 55%, #93C5FD66 100%)',
  },
  {
    id: 'golden_confetti',
    name: 'Gala Confetti',
    description: 'Metallic gold ribbons, sparkling diamond bursts, and champagne spotlights.',
    requiredStreakDays: 120,
    rarity: 'epic',
    accentColor: '#F5C451',
    swatchGradient: 'linear-gradient(135deg, #45340C 0%, #161105 55%, #F5C45166 100%)',
  },
  {
    id: 'neon_plasma',
    name: 'Plasma Vortex',
    description: 'Pulsing iridescent core radiating chromatic magenta and cyan energy rings.',
    requiredStreakDays: 150,
    rarity: 'legendary',
    accentColor: '#E879F9',
    swatchGradient: 'linear-gradient(135deg, #3D1252 0%, #13061F 55%, #E879F966 100%)',
  },
  {
    id: 'bioluminescence',
    name: 'Abyssal Glow',
    description: 'Deep-ocean luminous jellyfish halos, rising bubbles, and caustic shimmer.',
    requiredStreakDays: 180,
    rarity: 'legendary',
    accentColor: '#22D3EE',
    swatchGradient: 'linear-gradient(135deg, #06314A 0%, #020E19 55%, #22D3EE66 100%)',
  },
  {
    id: 'water_vortex',
    name: 'Water Vortex',
    description: 'Churning ocean maelstrom with whitewater spiral crests, shockwaves, and elongated spray.',
    requiredStreakDays: 210,
    rarity: 'legendary',
    accentColor: '#38BDF8',
    swatchGradient: 'radial-gradient(circle at 50% 50%, #031320 18%, #0EA5E9 54%, #022036 100%)',
  },
  {
    id: 'meteor_shower',
    name: 'Meteor Shower',
    description: 'Blazing comet heads with luminous violet-cyan tails streaking across deep nebula.',
    requiredStreakDays: 240,
    rarity: 'legendary',
    accentColor: '#C4B5FD',
    swatchGradient: 'linear-gradient(135deg, #211A47 0%, #090714 55%, #C4B5FD66 100%)',
  },
  {
    id: 'solar_eclipse',
    name: 'Solar Eclipse',
    description: 'Mythic totality corona with diamond-ring limb gleam and swirling stardust.',
    requiredStreakDays: 365,
    rarity: 'mythic',
    accentColor: '#FBBF24',
    swatchGradient: 'linear-gradient(135deg, #4A2B04 0%, #07050A 60%, #FBBF2477 100%)',
  },
  {
    id: 'sentinel_aegis',
    name: 'Sentinel Aegis',
    description: 'Moderator-tier guardian barrier bursts open with a hexagonal sapphire prism and sends a sculpted Aegis Shield floating onto your avatar.',
    requiredStreakDays: 420,
    rarity: 'mod',
    accentColor: '#38BDF8',
    swatchGradient: 'radial-gradient(circle at 50% 50%, #0EA5E955 0%, #0B2545 48%, #040B1A 100%)',
    durationMs: 4700,
    modEligible: true,
  },
  {
    id: 'sovereign_rift',
    name: 'Sovereign Rift',
    description: 'An explosive vertical void tears the screen open, reveals a royal crown that floats onto your avatar, and leaves a tilted crown hovering forever.',
    requiredStreakDays: 500,
    rarity: 'mythic',
    accentColor: '#F5C451',
    swatchGradient: 'linear-gradient(90deg, #211604 0%, #000000 38%, #000000 62%, #2E1D05 100%)',
    durationMs: 5600,
  },
];

export const UNLOCKABLE_PROFILE_ANIMATIONS = PROFILE_ANIMATIONS.filter((a) => a.id !== 'none');

export const VALID_PROFILE_ANIMATION_IDS: ReadonlySet<string> = new Set(
  PROFILE_ANIMATIONS.map((a) => a.id)
);

export function getProfileAnimationDef(id?: string | null): ProfileAnimationDef {
  if (!id) return PROFILE_ANIMATIONS[0];
  return PROFILE_ANIMATIONS.find((a) => a.id === id) || PROFILE_ANIMATIONS[0];
}

export function isProfileAnimationUnlocked(
  id: ProfileAnimationId | string | undefined | null,
  longestStreakDays: number,
  isOwnerOrAdmin = false,
  isModerator = false
): boolean {
  if (!id || id === 'none') return true;
  if (isOwnerOrAdmin) return true;
  const def = getProfileAnimationDef(id);
  if (isModerator && def.modEligible) return true;
  return Math.max(0, longestStreakDays || 0) >= def.requiredStreakDays;
}

export function getRarityLabel(rarity: ProfileAnimationRarity): string {
  switch (rarity) {
    case 'common':
      return 'Common';
    case 'rare':
      return 'Rare';
    case 'epic':
      return 'Epic';
    case 'legendary':
      return 'Legendary';
    case 'mythic':
      return 'Mythic';
    case 'mod':
      return 'Moderator';
    default:
      return 'Basic';
  }
}

export function getRarityBadgeClass(rarity: ProfileAnimationRarity): string {
  switch (rarity) {
    case 'common':
      return 'text-[#00D68F] bg-[#00D68F]/12';
    case 'rare':
      return 'text-[#FF8266] bg-[#FF5A36]/14';
    case 'epic':
      return 'text-[#67E8F9] bg-[#06B6D4]/15';
    case 'legendary':
      return 'text-[#E879F9] bg-[#E879F9]/15';
    case 'mythic':
      return 'text-[#FBBF24] bg-[#FBBF24]/18';
    case 'mod':
      return 'text-[#38BDF8] bg-[#0EA5E9]/18';
    default:
      return 'text-[var(--text-muted)] bg-[var(--lg-surface-subtle)]';
  }
}
