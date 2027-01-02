import type { AppPage } from '../components/layout/TopNav.tsx';
import { getPageFromPathname, getPathnameForPage } from './appRoutes.ts';

export const SITE_ORIGIN = 'https://skillswap.is-a.dev';
export const SITE_NAME = 'SkillSwap';
export const SITE_ALTERNATE_NAME = 'SkillSwap';
export const OG_IMAGE_URL = `${SITE_ORIGIN}/assets/og-skillswap.jpg`;
export const LOGO_URL = `${SITE_ORIGIN}/favicon.png`;

export interface PageSeoMeta {
  page: AppPage;
  path: string;
  canonicalUrl: string;
  title: string;
  description: string;
  robots: string;
  indexable: boolean;
  ogType: 'website' | 'article';
  ogImage: string;
  ogImageAlt: string;
  breadcrumbName: string;
}

interface GroundedCourseSchemaEntry {
  name: string;
  description: string;
  category: string;
}

const FEATURED_COURSES_FOR_SCHEMA: readonly GroundedCourseSchemaEntry[] = [
  {
    name: 'Typography & Editorial Layout on the Web',
    category: 'Design & Typography',
    description:
      'Open-licensed lectures covering web typography, baseline grids, readable column measure, and visual hierarchy.',
  },
  {
    name: 'TypeScript & Distributed Systems Architecture',
    category: 'Software Architecture',
    description:
      'Structured lessons on type-safe APIs, backend persistence modeling, and reliable web application architecture.',
  },
  {
    name: 'Wheel Throwing & Studio Ceramics Craft',
    category: 'Ceramics & Studio Craft',
    description:
      'Practical studio guidance covering clay preparation, wheel throwing posture, trimming, and kiln glaze planning.',
  },
  {
    name: 'Acoustic Arrangement & Audio Mixing Fundamentals',
    category: 'Audio & Music Production',
    description:
      'Hands-on instruction for acoustic instrument arrangement, microphone placement, and balanced stereo mixing.',
  },
  {
    name: 'Editorial Writing & Clear Storytelling',
    category: 'Languages & Writing',
    description:
      'Foundational workshops on concise essays, technical clarity, and structured narrative editing.',
  },
];

export const PUBLIC_INDEXABLE_PAGES: readonly AppPage[] = [
  'landing',
  'discover',
  'courses',
  'community',
  'privacy',
  'terms',
];

export const PRIVATE_NOINDEX_PATHS: readonly string[] = [
  '/messages',
  '/wallet',
  '/certificates',
  '/notifications',
  '/profile',
  '/approvals',
  '/admin',
];

const INDEX_ROBOTS =
  'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';
const NOINDEX_ROBOTS = 'noindex, nofollow, noarchive';

export const PAGE_SEO_CONFIG: Record<AppPage, PageSeoMeta> = {
  landing: {
    page: 'landing',
    path: '/',
    canonicalUrl: `${SITE_ORIGIN}/`,
    title: 'SkillSwap – Learn, Create & Share Skills',
    description:
      'SkillSwap is a platform to discover skills, explore courses and learn from others.',
    robots: INDEX_ROBOTS,
    indexable: true,
    ogType: 'website',
    ogImage: OG_IMAGE_URL,
    ogImageAlt: 'Creators and learners collaborating around a sunlit table in the SkillSwap studio',
    breadcrumbName: 'Home',
  },
  discover: {
    page: 'discover',
    path: '/discover',
    canonicalUrl: `${SITE_ORIGIN}/discover`,
    title: 'Discover Skills & Mentors | SkillSwap',
    description:
      'Browse community skill listings, connect with mentors, and propose free peer-to-peer skill swaps with zero fees on SkillSwap.',
    robots: INDEX_ROBOTS,
    indexable: true,
    ogType: 'website',
    ogImage: OG_IMAGE_URL,
    ogImageAlt: 'SkillSwap Discover directory of skills and peer mentors',
    breadcrumbName: 'Discover Skills',
  },
  courses: {
    page: 'courses',
    path: '/courses',
    canonicalUrl: `${SITE_ORIGIN}/courses`,
    title: 'Course Marketplace — Free & SkillCoin Classes | SkillSwap',
    description:
      'Explore free open courses and creator-published classes across design, software architecture, ceramics, and music on SkillSwap.',
    robots: INDEX_ROBOTS,
    indexable: true,
    ogType: 'website',
    ogImage: OG_IMAGE_URL,
    ogImageAlt: 'SkillSwap Course Marketplace featuring free and SkillCoin-priced classes',
    breadcrumbName: 'Courses',
  },
  community: {
    page: 'community',
    path: '/community',
    canonicalUrl: `${SITE_ORIGIN}/community`,
    title: 'Community — Bounties & Weekly Challenges | SkillSwap',
    description:
      'Post skill bounties, enter weekly community challenges, and book mentor office hours on SkillSwap.',
    robots: INDEX_ROBOTS,
    indexable: true,
    ogType: 'website',
    ogImage: OG_IMAGE_URL,
    ogImageAlt: 'SkillSwap Community hub featuring skill bounties and weekly challenges',
    breadcrumbName: 'Community',
  },
  privacy: {
    page: 'privacy',
    path: '/privacy',
    canonicalUrl: `${SITE_ORIGIN}/privacy`,
    title: 'Privacy Policy & Data Protection | SkillSwap',
    description:
      'Read how SkillSwap collects, uses, and protects your account, profile, swap, and course information at skillswap.is-a.dev.',
    robots: INDEX_ROBOTS,
    indexable: true,
    ogType: 'article',
    ogImage: OG_IMAGE_URL,
    ogImageAlt: 'SkillSwap Privacy Policy',
    breadcrumbName: 'Privacy Policy',
  },
  terms: {
    page: 'terms',
    path: '/terms',
    canonicalUrl: `${SITE_ORIGIN}/terms`,
    title: 'Terms of Service & Community Rules | SkillSwap',
    description:
      'Review the SkillSwap Terms of Service covering free peer skill swaps, course publishing ownership, and SkillCoins rules.',
    robots: INDEX_ROBOTS,
    indexable: true,
    ogType: 'article',
    ogImage: OG_IMAGE_URL,
    ogImageAlt: 'SkillSwap Terms of Service',
    breadcrumbName: 'Terms of Service',
  },
  messages: {
    page: 'messages',
    path: '/messages',
    canonicalUrl: `${SITE_ORIGIN}/messages`,
    title: 'Direct Messages | SkillSwap',
    description:
      'Private direct messages with your SkillSwap peers and swap partners.',
    robots: NOINDEX_ROBOTS,
    indexable: false,
    ogType: 'website',
    ogImage: OG_IMAGE_URL,
    ogImageAlt: 'SkillSwap Direct Messages',
    breadcrumbName: 'Messages',
  },
  wallet: {
    page: 'wallet',
    path: '/wallet',
    canonicalUrl: `${SITE_ORIGIN}/wallet`,
    title: 'Wallet & SkillCoin Rewards | SkillSwap',
    description:
      'View your private SkillCoin balance, daily streak rewards, and transaction ledger on SkillSwap.',
    robots: NOINDEX_ROBOTS,
    indexable: false,
    ogType: 'website',
    ogImage: OG_IMAGE_URL,
    ogImageAlt: 'SkillSwap Wallet and SkillCoin Rewards',
    breadcrumbName: 'Rewards',
  },
  certificates: {
    page: 'certificates',
    path: '/certificates',
    canonicalUrl: `${SITE_ORIGIN}/certificates`,
    title: 'My Certificates | SkillSwap',
    description:
      'Preview, download, and verify your earned SkillSwap course completion certificates.',
    robots: NOINDEX_ROBOTS,
    indexable: false,
    ogType: 'website',
    ogImage: OG_IMAGE_URL,
    ogImageAlt: 'SkillSwap My Certificates',
    breadcrumbName: 'Certificates',
  },
  notifications: {
    page: 'notifications',
    path: '/notifications',
    canonicalUrl: `${SITE_ORIGIN}/notifications`,
    title: 'Notifications | SkillSwap',
    description:
      'Stay up to date with your SkillSwap messages, swaps, course updates, and rewards.',
    robots: NOINDEX_ROBOTS,
    indexable: false,
    ogType: 'website',
    ogImage: OG_IMAGE_URL,
    ogImageAlt: 'SkillSwap Notifications',
    breadcrumbName: 'Notifications',
  },
  profile: {
    page: 'profile',
    path: '/profile',
    canonicalUrl: `${SITE_ORIGIN}/profile`,
    title: 'Your Account Profile | SkillSwap',
    description:
      'Manage your personal SkillSwap account profile, avatar, and offered skills.',
    robots: NOINDEX_ROBOTS,
    indexable: false,
    ogType: 'website',
    ogImage: OG_IMAGE_URL,
    ogImageAlt: 'SkillSwap Account Profile',
    breadcrumbName: 'Profile',
  },
  approvals: {
    page: 'approvals',
    path: '/approvals',
    canonicalUrl: `${SITE_ORIGIN}/approvals`,
    title: 'Course Approvals Moderation | SkillSwap',
    description:
      'Internal SkillSwap moderation queue for reviewing pending course submissions.',
    robots: NOINDEX_ROBOTS,
    indexable: false,
    ogType: 'website',
    ogImage: OG_IMAGE_URL,
    ogImageAlt: 'SkillSwap Course Approvals',
    breadcrumbName: 'Approvals',
  },
  admin: {
    page: 'admin',
    path: '/admin',
    canonicalUrl: `${SITE_ORIGIN}/admin`,
    title: 'Admin Console | SkillSwap',
    description:
      'Internal SkillSwap administration and moderation console.',
    robots: NOINDEX_ROBOTS,
    indexable: false,
    ogType: 'website',
    ogImage: OG_IMAGE_URL,
    ogImageAlt: 'SkillSwap Admin Console',
    breadcrumbName: 'Admin',
  },
  verify: {
    page: 'verify',
    path: '/verify',
    canonicalUrl: `${SITE_ORIGIN}/verify`,
    title: 'Verify Certificate | SkillSwap',
    description: 'Verify the authenticity of a SkillSwap course completion certificate by its unique ID.',
    robots: NOINDEX_ROBOTS,
    indexable: false,
    ogType: 'website',
    ogImage: OG_IMAGE_URL,
    ogImageAlt: 'SkillSwap Certificate Verification',
    breadcrumbName: 'Verify Certificate',
  },
  portfolio: {
    page: 'portfolio',
    path: '/portfolio',
    canonicalUrl: `${SITE_ORIGIN}/portfolio`,
    title: 'Learner Portfolio | SkillSwap',
    description: 'Explore a learner’s public SkillSwap portfolio, skills offered, completed swaps, and verified certificates.',
    robots: NOINDEX_ROBOTS,
    indexable: false,
    ogType: 'website',
    ogImage: OG_IMAGE_URL,
    ogImageAlt: 'SkillSwap Public Learner Portfolio',
    breadcrumbName: 'Portfolio',
  },
};

export function getSeoForPage(page: AppPage): PageSeoMeta {
  return PAGE_SEO_CONFIG[page] ?? PAGE_SEO_CONFIG.landing;
}

export function getSeoForPath(pathname: string, search = ''): PageSeoMeta {
  if (search.includes('nativeGoogleAuth=1')) {
    return {
      ...PAGE_SEO_CONFIG.landing,
      title: 'Sign in to SkillSwap',
      description: 'Authentication bridge for SkillSwap.',
      robots: NOINDEX_ROBOTS,
      indexable: false,
    };
  }
  const page = getPageFromPathname(pathname);
  return getSeoForPage(page);
}

export function isPrivateNoindexPath(pathname: string, search = ''): boolean {
  if (search.includes('nativeGoogleAuth=1')) return true;
  const normalized =
    pathname === '/' ? '/' : pathname.replace(/\/+$/, '').toLowerCase() || '/';
  return (
    normalized.startsWith('/api/') ||
    normalized === '/api' ||
    normalized === '/verify' ||
    normalized.startsWith('/verify/') ||
    PRIVATE_NOINDEX_PATHS.includes(normalized)
  );
}

export function buildStructuredDataObject(page: AppPage): Record<string, unknown> {
  const meta = getSeoForPage(page);
  const organizationNode = {
    '@type': 'Organization',
    '@id': `${SITE_ORIGIN}/#organization`,
    name: SITE_NAME,
    url: `${SITE_ORIGIN}/`,
    logo: {
      '@type': 'ImageObject',
      '@id': `${SITE_ORIGIN}/#logo`,
      url: LOGO_URL,
      contentUrl: LOGO_URL,
      width: 512,
      height: 512,
      caption: SITE_NAME,
    },
    image: OG_IMAGE_URL,
    description: PAGE_SEO_CONFIG.landing.description,
  };

  const websiteNode = {
    '@type': 'WebSite',
    '@id': `${SITE_ORIGIN}/#website`,
    name: SITE_NAME,
    alternateName: SITE_ALTERNATE_NAME,
    url: `${SITE_ORIGIN}/`,
    description: PAGE_SEO_CONFIG.landing.description,
    inLanguage: 'en',
    publisher: {
      '@id': `${SITE_ORIGIN}/#organization`,
    },
    potentialAction: {
      '@type': 'SearchAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: `${SITE_ORIGIN}/courses?q={search_term_string}`,
      },
      'query-input': 'required name=search_term_string',
    },
  };

  const graph: Record<string, unknown>[] = [organizationNode, websiteNode];

  if (meta.indexable) {
    const pageUrl = `${SITE_ORIGIN}${getPathnameForPage(page)}`;
    const pageType =
      page === 'courses' || page === 'discover' || page === 'community'
        ? ['WebPage', 'CollectionPage']
        : 'WebPage';

    graph.push({
      '@type': pageType,
      '@id': `${pageUrl}#webpage`,
      url: pageUrl,
      name: meta.title,
      description: meta.description,
      inLanguage: 'en',
      isPartOf: {
        '@id': `${SITE_ORIGIN}/#website`,
      },
      about: {
        '@id': `${SITE_ORIGIN}/#organization`,
      },
      primaryImageOfPage: {
        '@type': 'ImageObject',
        url: meta.ogImage,
      },
    });

    if (page === 'courses') {
      graph.push({
        '@type': 'ItemList',
        '@id': `${SITE_ORIGIN}/courses#catalog`,
        name: 'Featured Open Courses on SkillSwap',
        itemListOrder: 'https://schema.org/ItemListUnordered',
        numberOfItems: FEATURED_COURSES_FOR_SCHEMA.length,
        itemListElement: FEATURED_COURSES_FOR_SCHEMA.map((c, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          item: {
            '@type': 'Course',
            name: c.name,
            description: c.description,
            about: c.category,
            provider: {
              '@id': `${SITE_ORIGIN}/#organization`,
            },
            url: `${SITE_ORIGIN}/courses`,
          },
        })),
      });
    }

    if (page !== 'landing') {
      graph.push({
        '@type': 'BreadcrumbList',
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: 'Home',
            item: `${SITE_ORIGIN}/`,
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: meta.breadcrumbName,
            item: pageUrl,
          },
        ],
      });
    }
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph,
  };
}

export function buildStructuredDataJson(page: AppPage): string {
  return JSON.stringify(buildStructuredDataObject(page));
}
