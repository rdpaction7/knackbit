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
  | 'sovereign_rift';

export type ProfileAnimationRarity = 'default' | 'common' | 'rare' | 'epic' | 'legendary' | 'mythic';

export interface ProfileAnimationDef {
  id: ProfileAnimationId;
  name: string;
  description: string;
  requiredStreakDays: number;
  rarity: ProfileAnimationRarity;
  accentColor: string;
  swatchGradient: string;
  durationMs?: number;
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
    description: 'Soft cherry blossom petals drifting diagonally across the profile.',
    requiredStreakDays: 14,
    rarity: 'common',
    accentColor: '#FF8FB1',
    swatchGradient: 'linear-gradient(135deg, #3D1A2B 0%, #1F0F1A 55%, #FF8FB144 100%)',
  },
  {
    id: 'emerald_aurora',
    name: 'Emerald Aurora',
    description: 'Sweeping northern-lights ribbons in mint and teal.',
    requiredStreakDays: 30,
    rarity: 'common',
    accentColor: '#00D68F',
    swatchGradient: 'linear-gradient(135deg, #06382E 0%, #071917 55%, #00D68F55 100%)',
  },
  {
    id: 'ember_sparks',
    name: 'Ember Sparks',
    description: 'Warm rising coral and amber sparks from a glowing base.',
    requiredStreakDays: 45,
    rarity: 'rare',
    accentColor: '#FF6B35',
    swatchGradient: 'linear-gradient(135deg, #3B180E 0%, #170B08 55%, #FF6B3555 100%)',
  },
  {
    id: 'cyber_matrix',
    name: 'Cyber Rain',
    description: 'Crisp neon signal streams cascading down the screen.',
    requiredStreakDays: 60,
    rarity: 'rare',
    accentColor: '#2EE4A6',
    swatchGradient: 'linear-gradient(135deg, #05261F 0%, #040F0D 55%, #2EE4A644 100%)',
  },
  {
    id: 'lightning_pulse',
    name: 'Thunder Strike',
    description: 'Electric cyan and violet lightning bolts crackling with flash arcs.',
    requiredStreakDays: 75,
    rarity: 'epic',
    accentColor: '#5CE1E6',
    swatchGradient: 'linear-gradient(135deg, #132148 0%, #080E22 55%, #5CE1E655 100%)',
  },
  {
    id: 'frost_crystals',
    name: 'Winter Frost',
    description: 'Crystalline snowflakes and cool arctic mist swirling gently.',
    requiredStreakDays: 90,
    rarity: 'epic',
    accentColor: '#93C5FD',
    swatchGradient: 'linear-gradient(135deg, #102B46 0%, #071422 55%, #93C5FD55 100%)',
  },
  {
    id: 'golden_confetti',
    name: 'Gala Confetti',
    description: 'Celebratory burst of metallic gold and champagne ribbons.',
    requiredStreakDays: 120,
    rarity: 'epic',
    accentColor: '#F5C451',
    swatchGradient: 'linear-gradient(135deg, #3B2D0C 0%, #161105 55%, #F5C45155 100%)',
  },
  {
    id: 'neon_plasma',
    name: 'Plasma Vortex',
    description: 'Iridescent magenta and cyan energy rings pulsing outward.',
    requiredStreakDays: 150,
    rarity: 'legendary',
    accentColor: '#E879F9',
    swatchGradient: 'linear-gradient(135deg, #321042 0%, #13061F 55%, #E879F955 100%)',
  },
  {
    id: 'bioluminescence',
    name: 'Abyssal Glow',
    description: 'Deep-ocean floating bioluminescent globes drifting serenely.',
    requiredStreakDays: 180,
    rarity: 'legendary',
    accentColor: '#22D3EE',
    swatchGradient: 'linear-gradient(135deg, #06283D 0%, #020E19 55%, #22D3EE55 100%)',
  },
  {
    id: 'water_vortex',
    name: 'Water Vortex',
    description: 'High-energy swirling ocean maelstrom with spiraling foam arcs, shockwave ripples, and crashing spray.',
    requiredStreakDays: 210,
    rarity: 'legendary',
    accentColor: '#38BDF8',
    swatchGradient: 'radial-gradient(circle at 50% 50%, #031320 20%, #0EA5E9 56%, #032236 100%)',
  },
  {
    id: 'meteor_shower',
    name: 'Meteor Shower',
    description: 'Shooting stars streaking with luminous comet tails across the dark.',
    requiredStreakDays: 240,
    rarity: 'legendary',
    accentColor: '#C4B5FD',
    swatchGradient: 'linear-gradient(135deg, #1B1638 0%, #090714 55%, #C4B5FD55 100%)',
  },
  {
    id: 'solar_eclipse',
    name: 'Solar Eclipse',
    description: 'Mythic golden-obsidian corona flare with swirling stardust.',
    requiredStreakDays: 365,
    rarity: 'mythic',
    accentColor: '#FBBF24',
    swatchGradient: 'linear-gradient(135deg, #3D2404 0%, #07050A 60%, #FBBF2466 100%)',
  },
  {
    id: 'sovereign_rift',
    name: 'Sovereign Rift',
    description: 'An explosive vertical void tears the screen open, reveals a royal crown that floats onto your avatar, and leaves a tilted crown orbiting forever.',
    requiredStreakDays: 500,
    rarity: 'mythic',
    accentColor: '#F5C451',
    swatchGradient: 'linear-gradient(90deg, #1E1404 0%, #000000 38%, #000000 62%, #2B1B05 100%)',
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
  isOwnerOrAdmin = false
): boolean {
  if (!id || id === 'none') return true;
  if (isOwnerOrAdmin) return true;
  const def = getProfileAnimationDef(id);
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
    default:
      return 'text-[var(--text-muted)] bg-[var(--lg-surface-subtle)]';
  }
}
