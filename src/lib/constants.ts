import type { PublicProfile, SkillCategory, SkillListing } from '../types/index.js';

export const OWNER_EMAIL = 'tanishqlalwani202@gmail.com';
export const ADMIN_EMAILS = [OWNER_EMAIL];

export const SKILLCOIN_RULES = {
  WELCOME_BONUS: 10,
  DAILY_STREAK_REWARD: 2,
  CREATOR_VIEWS_PER_COIN: 50,
  MIN_PAID_PRICE: 1,
  MAX_COURSE_PRICE: 50,
};

export const GENERATED_IMAGES = {
  heroAtelier: '/src/assets/images/hero_skillswap_atelier_1794845230052.jpg',
  designCraft: '/src/assets/images/course_design_craft_1794845229713.jpg',
  codeSystems: '/src/assets/images/course_code_systems_1794845230433.jpg',
  ceramicArtisan: '/src/assets/images/course_ceramic_artisan_1794845230538.jpg',
  musicProduction: '/src/assets/images/course_music_production_1794845231154.jpg',
};

export const DEFAULT_CATEGORIES: Omit<SkillCategory, 'createdAt' | 'updatedAt'>[] = [
  { id: 'cat-design', name: 'Design & Typography', slug: 'design-typography', description: 'Editorial layout, visual identity, and craft.', sortOrder: 1 },
  { id: 'cat-engineering', name: 'Software Architecture', slug: 'software-architecture', description: 'Distributed systems, TypeScript, and clean APIs.', sortOrder: 2 },
  { id: 'cat-ceramics', name: 'Ceramics & Studio Craft', slug: 'ceramics-craft', description: 'Wheel throwing, glazing, and tactile studio arts.', sortOrder: 3 },
  { id: 'cat-music', name: 'Audio & Music Production', slug: 'music-production', description: 'Analog synthesis, acoustic arrangement, and mixing.', sortOrder: 4 },
  { id: 'cat-languages', name: 'Languages & Writing', slug: 'languages-writing', description: 'Conversational fluency, essays, and storytelling.', sortOrder: 5 },
];

export const SHOWCASE_SKILLS: SkillListing[] = [
  {
    id: 'showcase-skill-1',
    ownerId: 'showcase-creator-elena',
    ownerName: 'Elena Vance',
    title: 'Editorial Layout & Book Design Critique',
    category: 'Design & Typography',
    description: 'Happy to review portfolios, magazine spreads, or design systems in exchange for conversational Japanese or basic ceramics guidance.',
    level: 'Master',
    status: 'approved',
    createdAt: null,
    updatedAt: null,
  },
  {
    id: 'showcase-skill-2',
    ownerId: 'showcase-creator-marcus',
    ownerName: 'Marcus Chen',
    title: 'TypeScript & Firestore Security Modeling',
    category: 'Software Architecture',
    description: 'One-on-one architecture pairing sessions. Looking to trade for acoustic fingerstyle guitar coaching or portrait photography.',
    level: 'Master',
    status: 'approved',
    createdAt: null,
    updatedAt: null,
  },
  {
    id: 'showcase-skill-3',
    ownerId: 'showcase-creator-sora',
    ownerName: 'Sora Takahashi',
    title: 'Wheel Throwing & Studio Kiln Planning',
    category: 'Ceramics & Studio Craft',
    description: 'Live video feedback on clay posture and glaze recipes. Open to swapping for digital illustration or conversational Spanish.',
    level: 'Advanced',
    status: 'approved',
    createdAt: null,
    updatedAt: null,
  },
];

export const SHOWCASE_PROFILES: PublicProfile[] = [
  {
    uid: 'showcase-creator-elena',
    username: 'elenavance',
    displayName: 'Elena Vance',
    bio: 'Editorial art director focused on tactile typography, quiet web interfaces, and independent publishing.',
    location: 'Vienna, Austria',
    avatarUrl: 'winkfold:profiles:ocean',
    learningGoals: 'Building ceramic tableware and improving conversational Japanese.',
    interests: ['Bookbinding', 'Typography', 'Architecture'],
    skillsOffered: ['Editorial Layout', 'Brand Typography', 'Grid Systems'],
    skillsWanted: ['Wheel Throwing', 'Conversational Japanese'],
    coursesCount: 1,
    swapsCompleted: 14,
    xp: 640,
    league: 'Gold',
    createdAt: null,
    updatedAt: null,
  },
  {
    uid: 'showcase-creator-marcus',
    username: 'marcuschen',
    displayName: 'Marcus Chen',
    bio: 'Systems engineer crafting reliable web software and mentoring makers transitioning into full-stack engineering.',
    location: 'Seattle, WA',
    avatarUrl: 'winkfold:blocks:mono',
    learningGoals: 'Learning analog sound design and acoustic arrangement.',
    interests: ['Distributed Systems', 'Espresso', 'Acoustic Guitar'],
    skillsOffered: ['TypeScript Systems', 'Firestore Security', 'API Design'],
    skillsWanted: ['Analog Synthesis', 'Acoustic Arrangement'],
    coursesCount: 1,
    swapsCompleted: 9,
    xp: 480,
    league: 'Silver',
    createdAt: null,
    updatedAt: null,
  },
  {
    uid: 'showcase-creator-sora',
    username: 'soratakahashi',
    displayName: 'Sora Takahashi',
    bio: 'Ceramicist exploring raw stoneware textures, wood-ash glazes, and slow studio rituals.',
    location: 'Kyoto, Japan',
    avatarUrl: 'winkfold:doodles:editorial',
    learningGoals: 'Documenting studio workshops with clean editorial photography.',
    interests: ['Stoneware', 'Tea Culture', 'Natural Pigments'],
    skillsOffered: ['Wheel Throwing', 'Glaze Chemistry', 'Kiln Planning'],
    skillsWanted: ['Editorial Photography', 'Web Publishing'],
    coursesCount: 1,
    swapsCompleted: 21,
    xp: 920,
    league: 'Atelier',
    createdAt: null,
    updatedAt: null,
  },
];
