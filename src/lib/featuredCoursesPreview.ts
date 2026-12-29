import type { Course } from '@/src/types';

/**
 * Lightweight preview of the first 4 built-in featured courses used by the landing page
 * so initial boot does not download or parse the full 6,000-line embedded course catalog.
 */
export const FEATURED_EMBEDDED_COURSES: Course[] = [
  {
    id: 'kb-course-01-web-typography-layout',
    creatorId: 'kb-instructor-drupalcon',
    creatorName: 'DrupalCon Open Design Seminar',
    title: 'Typography & Editorial Layout on the Web',
    description:
      'Open-licensed conference lectures covering web typography, baseline grids, readable column measure, and visual hierarchy without proprietary clutter.',
    category: 'Design & Typography',
    level: 'Intermediate',
    price: 0,
    thumbnailUrl: '/assets/courses/covers/web-typography-layout.jpg',
    previewVideoUrl:
      'https://archive.org/download/DrupalconDc2009-TypographyAndLayoutOnTheWeb/DrupalConDC2009-TypographyAndLayoutontheWeb_500kbps.mp4',
    assetUrl: '/assets/courses/plates/web-typography-layout.png',
    assetFilename: 'web-typography-layout-reference-plate.png',
    syllabusSummary:
      'Lesson 1: Web Typography, Grids & Measure · Lesson 2: Modern Web Type Hierarchy & Scale · Lesson 3: Studio Practice & Exercise',
    status: 'approved',
    uniqueViewsCount: 412,
    enrollmentsCount: 108,
    rewardedMilestones: 8,
    createdAt: null,
    updatedAt: null,
  },
  {
    id: 'kb-course-02-vector-tracing-studio',
    creatorId: 'kb-instructor-inkscape',
    creatorName: 'Open Source Illustration Studio',
    title: 'Hand-Drawn Illustration & Vector Tracing',
    description:
      'Step-by-step open-source studio workflow turning hand-inked sketches into crisp scalable Bézier vectors with GIMP and Inkscape.',
    category: 'Design & Typography',
    level: 'Beginner',
    price: 0,
    thumbnailUrl: '/assets/courses/covers/vector-tracing-studio.jpg',
    previewVideoUrl:
      'https://archive.org/download/HandDrawnImageTracingUsingGimpInkscape/TracingVideoTutorial-muxed.mp4',
    assetUrl: '/assets/courses/plates/vector-tracing-studio.png',
    assetFilename: 'vector-tracing-studio-reference-plate.png',
    syllabusSummary:
      'Lesson 1: Cleaning Scans & Vector Tracing in GIMP + Inkscape · Lesson 2: Studio Practice & Exercise',
    status: 'approved',
    uniqueViewsCount: 348,
    enrollmentsCount: 92,
    rewardedMilestones: 6,
    createdAt: null,
    updatedAt: null,
  },
  {
    id: 'kb-course-03-bookbinding-craft',
    creatorId: 'kb-instructor-norwood',
    creatorName: 'Norwood Print Workshop Archive',
    title: 'Traditional Bookbinding & Print Production',
    description:
      'Public-domain studio craft documentary demonstrating paper grain, signature folding, spine sewing, and durable case binding.',
    category: 'Design & Typography',
    level: 'Intermediate',
    price: 0,
    thumbnailUrl: '/assets/courses/covers/bookbinding-craft.jpg',
    previewVideoUrl: 'https://archive.org/download/Bookbind1961/Bookbind1961.mp4',
    assetUrl: '/assets/courses/plates/bookbinding-craft.png',
    assetFilename: 'bookbinding-craft-reference-plate.png',
    syllabusSummary:
      'Lesson 1: Signature Folding, Sewing & Spine Binding Craft · Lesson 2: Studio Practice & Exercise',
    status: 'approved',
    uniqueViewsCount: 289,
    enrollmentsCount: 76,
    rewardedMilestones: 5,
    createdAt: null,
    updatedAt: null,
  },
  {
    id: 'kb-course-04-visual-science-design',
    creatorId: 'kb-instructor-frankel',
    creatorName: 'Felice Frankel · MIT OCW',
    title: 'Visual Framing, Lighting & Composition (MIT)',
    description:
      'MIT OpenCourseWare RES.10-001 visual communication series teaching composition, directional lighting, scale, and editorial clarity.',
    category: 'Design & Typography',
    level: 'Beginner',
    price: 0,
    thumbnailUrl: '/assets/courses/covers/visual-science-design.jpg',
    previewVideoUrl:
      'https://archive.org/download/MITRES.10-001S16/MITRES_10-001S16_Track01_300k.mp4',
    assetUrl: '/assets/courses/plates/visual-science-design.png',
    assetFilename: 'visual-science-design-reference-plate.png',
    syllabusSummary:
      'Lesson 1: Track 1: Framing, Scale & Visual Clarity · Lesson 2: Track 2: Lighting Direction & Surface Texture · Lesson 3: Track 3: Background Contrast & Composition · Lesson 4: Studio Practice & Exercise',
    status: 'approved',
    uniqueViewsCount: 394,
    enrollmentsCount: 104,
    rewardedMilestones: 7,
    createdAt: null,
    updatedAt: null,
  },
];
