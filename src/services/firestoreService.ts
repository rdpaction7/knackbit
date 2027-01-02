import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '@/src/lib/firebase';
import {
  DEFAULT_CATEGORIES,
  GENERATED_IMAGES,
  OWNER_EMAIL,
  SKILLCOIN_RULES,
} from '@/src/lib/constants';
import { ADMIN_COMMAND_REFERENCE, tokenizeAdminCommand } from '@/src/lib/adminCommands';
import { PROFILE_ANIMATIONS } from '@/src/lib/profileAnimations';
import { validateSmlSource } from '@/src/sml/validator';
import {
  syncSuspendedUsersToSupabase,
  type SuspendedUsersSyncResult,
} from '@/src/services/suspendedUsersService';
import {
  runVideoServerTest,
  uploadCertificateImageToSkillswpa,
} from '@/src/services/courseFilesService';
import {
  clampDailyVideoLimitSeconds,
  DEFAULT_DAILY_VIDEO_SWAP_SECONDS,
  getTodayUtcDateKey,
} from '@/src/lib/ratingsAndQuota';
import {
  normalizeHttpsBaseUrl,
  normalizeVideoServerProvider,
} from '@/src/lib/videoServer';
import type {
  AdminAuditLog,
  AnnouncementDraft,
  AnnouncementDraftStatus,
  AppNotification,
  BroadcastAudience,
  BroadcastFormat,
  BroadcastMode,
  Certificate,
  CertificateLayoutStyle,
  CertificateTemplate,
  ChatMessage,
  ChatTypingStatus,
  CoinTransaction,
  Conversation,
  Course,
  CourseCertificateSetting,
  CourseChangeRequest,
  CourseLesson,
  CourseLevel,
  CourseProgress,
  CourseStatus,
  Enrollment,
  LessonAsset,
  LessonContentType,
  MemberRoleBadge,
  ModerationStatus,
  PlatformBroadcast,
  PublicProfile,
  Rating,
  RatingTargetType,
  Report,
  ScheduledVideoLesson,
  ScheduledVideoLessonStatus,
  SkillCategory,
  SkillDemoVerification,
  SkillLevel,
  SkillListing,
  SkillVerificationStatus,
  StreakRecord,
  SwapRequest,
  SwapStatus,
  UserAccount,
  VerifiedMember,
  VideoServerSetting,
  VideoSwapQuota,
  Wallet,
} from '@/src/types';
import {
  BUILTIN_CERTIFICATE_TEMPLATES,
  generateCertificateCode,
  isValidCertificateIdFormat,
  normalizeCertificatePrefix,
  resolveEffectiveTemplate,
  validateHexColor,
} from '@/src/lib/certificates';
import {
  syncCertificateToSupabase,
  verifyCertificateViaSupabaseRpc,
  type CertificateReleaseSyncResult,
} from '@/src/services/certificateReleaseService';
import { notifyFollowersAndWaitlistOnCoursePublish } from '@/src/services/growthService';

function requireDb() {
  if (!db) {
    throw new Error('Firestore database is temporarily unavailable.');
  }
  return db;
}

import {
  formatCourseDescriptionWithMeta,
  parseCourseMetaFromDescription,
} from '@/src/lib/courseMeta';

export {
  formatCourseDescriptionWithMeta,
  parseCourseMetaFromDescription,
};

export function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function clampStr(val: string, max: number): string {
  return val.trim().slice(0, max);
}

function clampStringArray(arr: string[], maxItems: number, maxLen = 80): string[] {
  return arr
    .map((s) => s.trim().slice(0, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

export function getUtcDateKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function getYesterdayUtcDateKey(): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

function timestampToMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts && typeof (ts as { toMillis: unknown }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  if (typeof ts === 'number') return ts;
  return 0;
}

const initInFlightByUid = new Map<
  string,
  Promise<{
    account: UserAccount;
    profile: PublicProfile;
    wallet: Wallet;
    streak: StreakRecord;
  }>
>();

// -----------------------------------------------------------------------------
// User Account Status Check (Read-Only, Executed BEFORE Initialization)
// -----------------------------------------------------------------------------
export async function getUserAccountStatusDoc(uid: string): Promise<UserAccount | null> {
  const firestore = requireDb();
  try {
    const snap = await getDoc(doc(firestore, 'users', uid));
    if (!snap.exists()) return null;
    return snap.data() as UserAccount;
  } catch {
    return null;
  }
}

export function subscribeToUserAccount(
  uid: string,
  onData: (account: UserAccount | null) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const firestore = requireDb();
  return onSnapshot(
    doc(firestore, 'users', uid),
    (snap) => {
      onData(snap.exists() ? (snap.data() as UserAccount) : null);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

// -----------------------------------------------------------------------------
// User Initialization (Single-flight & transactional across devices/logins)
// -----------------------------------------------------------------------------
export async function ensureUserInitialized(params: {
  uid: string;
  email: string;
  displayName: string;
}): Promise<{
  account: UserAccount;
  profile: PublicProfile;
  wallet: Wallet;
  streak: StreakRecord;
}> {
  const existingPromise = initInFlightByUid.get(params.uid);
  if (existingPromise) {
    return existingPromise;
  }

  const run = (async () => {
    const firestore = requireDb();
    const { uid } = params;
    const safeDisplay = clampStr(params.displayName || params.email.split('@')[0] || 'Member', 80) || 'Member';
    const safeEmail = clampStr(params.email || `${uid}@skillswap.local`, 256);
    const baseUsername =
      (params.email.split('@')[0] || safeDisplay)
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, '')
        .slice(0, 24) || `member${uid.slice(0, 6)}`;

    try {
      const userRef = doc(firestore, 'users', uid);
      const profileRef = doc(firestore, 'publicProfiles', uid);
      const walletRef = doc(firestore, 'wallets', uid);
      const streakRef = doc(firestore, 'streaks', uid);

      await runTransaction(firestore, async (tx) => {
        const [userSnap, profileSnap, walletSnap, streakSnap] = await Promise.all([
          tx.get(userRef),
          tx.get(profileRef),
          tx.get(walletRef),
          tx.get(streakRef),
        ]);

        if (!userSnap.exists()) {
          tx.set(userRef, {
            uid,
            email: safeEmail,
            displayName: safeDisplay,
            role: 'member',
            status: 'active',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        if (!profileSnap.exists()) {
          tx.set(profileRef, {
            uid,
            username: `${baseUsername}_${uid.slice(0, 4)}`.slice(0, 40),
            displayName: safeDisplay,
            bio: 'Exploring new skills and sharing craft on SkillSwap.',
            location: '',
            avatarUrl: '',
            learningGoals: '',
            interests: [],
            skillsOffered: [],
            skillsWanted: [],
            coursesCount: 0,
            swapsCompleted: 0,
            xp: 0,
            league: 'Bronze',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        if (!walletSnap.exists()) {
          const welcomeTxId = makeId('tx');
          tx.set(walletRef, {
            userId: uid,
            balance: SKILLCOIN_RULES.WELCOME_BONUS,
            totalEarned: SKILLCOIN_RULES.WELCOME_BONUS,
            totalSpent: 0,
            lastActionRef: 'welcome',
            updatedAt: serverTimestamp(),
          });
          tx.set(doc(firestore, 'coinTransactions', welcomeTxId), {
            id: welcomeTxId,
            userId: uid,
            type: 'welcome_bonus',
            amount: SKILLCOIN_RULES.WELCOME_BONUS,
            balanceAfter: SKILLCOIN_RULES.WELCOME_BONUS,
            reason: 'Welcome bonus for joining SkillSwap',
            relatedId: 'welcome',
            actorId: uid,
            createdAt: serverTimestamp(),
          });
        }

        if (!streakSnap.exists()) {
          tx.set(streakRef, {
            userId: uid,
            currentStreak: 0,
            longestStreak: 0,
            lastClaimDate: '',
            claimHistory: [],
            updatedAt: serverTimestamp(),
          });
        }
      });

      const [uAfter, pAfter, wAfter, sAfter] = await Promise.all([
        getDoc(userRef),
        getDoc(profileRef),
        getDoc(walletRef),
        getDoc(streakRef),
      ]);

      return {
        account: uAfter.data() as UserAccount,
        profile: pAfter.data() as PublicProfile,
        wallet: wAfter.data() as Wallet,
        streak: sAfter.data() as StreakRecord,
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
    }
  })();

  initInFlightByUid.set(params.uid, run);
  try {
    return await run;
  } finally {
    initInFlightByUid.delete(params.uid);
  }
}

export async function updateOwnProfile(
  uid: string,
  updates: {
    username: string;
    displayName: string;
    bio: string;
    location: string;
    avatarUrl: string;
    learningGoals: string;
    interests: string[];
    skillsOffered: string[];
    skillsWanted: string[];
  }
): Promise<void> {
  const firestore = requireDb();
  try {
    const batch = writeBatch(firestore);
    const displayName = clampStr(updates.displayName, 80) || 'Member';
    const cleanedUsername = clampStr(updates.username.toLowerCase().replace(/[^a-z0-9_.-]/g, ''), 40);
    const safeUsername = cleanedUsername.length >= 2 ? cleanedUsername : `user_${uid.slice(0, 6)}`;
    batch.update(doc(firestore, 'publicProfiles', uid), {
      username: safeUsername,
      displayName,
      bio: clampStr(updates.bio, 600),
      location: clampStr(updates.location, 100),
      avatarUrl: clampStr(updates.avatarUrl, 500),
      learningGoals: clampStr(updates.learningGoals, 400),
      interests: clampStringArray(updates.interests, 10),
      skillsOffered: clampStringArray(updates.skillsOffered, 15),
      skillsWanted: clampStringArray(updates.skillsWanted, 15),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(firestore, 'users', uid), {
      displayName,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `publicProfiles/${uid}`);
  }
}

export async function updateProfileAnimation(uid: string, animationId: string): Promise<void> {
  const firestore = requireDb();
  const safeId = clampStr(animationId, 32) || 'none';
  try {
    await updateDoc(doc(firestore, 'publicProfiles', uid), {
      profileAnimation: safeId,
      updatedAt: serverTimestamp(),
    });
    // Best-effort sync to publicPortfolios if the user already has one
    try {
      const portfolioRef = doc(firestore, 'publicPortfolios', uid);
      const snap = await getDoc(portfolioRef);
      if (snap.exists()) {
        await updateDoc(portfolioRef, {
          profileAnimation: safeId,
          updatedAt: serverTimestamp(),
        });
      }
    } catch {
      // Ignore if portfolio does not exist or sync isn't needed
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `publicProfiles/${uid}`);
  }
}

// Short-lived in-memory cache + in-flight request dedupe to eliminate duplicate
// Firestore reads when switching between Landing, Discover, and Courses views.
const CATALOG_CACHE_TTL_MS = 60_000;
interface TimedCacheEntry<T> {
  data: T;
  expiresAt: number;
}
const catalogCache = new Map<string, TimedCacheEntry<unknown>>();
const catalogInFlight = new Map<string, Promise<unknown>>();

function readCatalogCache<T>(key: string): T | undefined {
  const entry = catalogCache.get(key);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    catalogCache.delete(key);
    return undefined;
  }
  return entry.data as T;
}

function runCachedCatalogQuery<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  const hit = readCatalogCache<T>(key);
  if (hit !== undefined) return Promise.resolve(hit);
  const existing = catalogInFlight.get(key);
  if (existing) return existing as Promise<T>;
  const promise = fetcher()
    .then((data) => {
      catalogCache.set(key, { data, expiresAt: Date.now() + CATALOG_CACHE_TTL_MS });
      return data;
    })
    .finally(() => {
      catalogInFlight.delete(key);
    });
  catalogInFlight.set(key, promise);
  return promise;
}

export function invalidateCatalogCache(prefix?: 'profiles' | 'categories' | 'skills' | 'courses'): void {
  if (!prefix) {
    catalogCache.clear();
    return;
  }
  for (const key of catalogCache.keys()) {
    if (key.startsWith(`${prefix}:`) || key === prefix) {
      catalogCache.delete(key);
    }
  }
}

export async function listPublicProfiles(): Promise<PublicProfile[]> {
  return runCachedCatalogQuery('profiles:all', async () => {
    const firestore = requireDb();
    try {
      const snap = await getDocs(query(collection(firestore, 'publicProfiles'), limit(100)));
      return snap.docs.map((d) => d.data() as PublicProfile);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'publicProfiles');
    }
  });
}

// -----------------------------------------------------------------------------
// Categories & Skills
// -----------------------------------------------------------------------------
export async function listCategories(): Promise<SkillCategory[]> {
  return runCachedCatalogQuery('categories:all', async () => {
    const firestore = requireDb();
    try {
      const snap = await getDocs(query(collection(firestore, 'skillCategories'), limit(100)));
      const list = snap.docs.map((d) => d.data() as SkillCategory);
      if (list.length === 0) {
        return DEFAULT_CATEGORIES.map((c) => ({ ...c, createdAt: null, updatedAt: null }));
      }
      return list.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'skillCategories');
    }
  });
}

export async function listApprovedSkills(currentUid?: string): Promise<SkillListing[]> {
  const key = `skills:${currentUid || 'anon'}`;
  return runCachedCatalogQuery(key, async () => {
    const firestore = requireDb();
    try {
      const [approvedSnap, ownSnap] = await Promise.all([
        getDocs(query(collection(firestore, 'skills'), where('status', '==', 'approved'), limit(120))),
        currentUid
          ? getDocs(query(collection(firestore, 'skills'), where('ownerId', '==', currentUid), limit(50)))
          : Promise.resolve(null),
      ]);
      const results = new Map<string, SkillListing>();
      for (const d of approvedSnap.docs) {
        results.set(d.id, d.data() as SkillListing);
      }
      if (ownSnap) {
        for (const d of ownSnap.docs) {
          results.set(d.id, d.data() as SkillListing);
        }
      }
      return Array.from(results.values());
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'skills');
    }
  });
}

export async function createSkillListing(params: {
  ownerId: string;
  ownerName: string;
  title: string;
  category: string;
  description: string;
  level: SkillLevel;
  isAdmin: boolean;
}): Promise<string> {
  const firestore = requireDb();
  const id = makeId('skill');
  try {
    await setDoc(doc(firestore, 'skills', id), {
      id,
      ownerId: params.ownerId,
      ownerName: clampStr(params.ownerName, 80) || 'Member',
      title: clampStr(params.title, 100),
      category: clampStr(params.category, 60),
      description: clampStr(params.description, 800),
      level: params.level,
      status: params.isAdmin ? 'approved' : 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    invalidateCatalogCache('skills');
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `skills/${id}`);
  }
}

export async function deleteSkillListing(skillId: string): Promise<void> {
  const firestore = requireDb();
  try {
    await deleteDoc(doc(firestore, 'skills', skillId));
    invalidateCatalogCache('skills');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `skills/${skillId}`);
  }
}

// -----------------------------------------------------------------------------
// Courses, Views, Enrollment & Atomic Purchases
// -----------------------------------------------------------------------------
export async function listApprovedCourses(
  currentUid?: string,
  forceRefresh = false
): Promise<Course[]> {
  if (forceRefresh) {
    invalidateCatalogCache('courses');
  }
  const key = `courses:${currentUid || 'anon'}`;
  return runCachedCatalogQuery(key, async () => {
    const firestore = requireDb();
    try {
      const fetchApproved = async () => {
        try {
          return await getDocs(
            query(
              collection(firestore, 'courses'),
              where('status', '==', 'approved'),
              orderBy('createdAt', 'desc'),
              limit(250)
            )
          );
        } catch {
          // Fallback if composite index (status + createdAt) is still building or missing
          return await getDocs(
            query(collection(firestore, 'courses'), where('status', '==', 'approved'), limit(500))
          );
        }
      };

      const [approvedSnap, ownSnap] = await Promise.all([
        fetchApproved(),
        currentUid
          ? getDocs(query(collection(firestore, 'courses'), where('creatorId', '==', currentUid), limit(100)))
          : Promise.resolve(null),
      ]);
      const map = new Map<string, Course>();
      for (const d of approvedSnap.docs) {
        map.set(d.id, d.data() as Course);
      }
      if (ownSnap) {
        for (const d of ownSnap.docs) {
          map.set(d.id, d.data() as Course);
        }
      }
      return Array.from(map.values()).sort((a, b) => {
        const bMs = timestampToMillis(b.updatedAt) || timestampToMillis(b.createdAt);
        const aMs = timestampToMillis(a.updatedAt) || timestampToMillis(a.createdAt);
        return bMs - aMs;
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'courses');
    }
  });
}

export async function createOrUpdateCourse(params: {
  courseId?: string;
  isNew?: boolean;
  creatorId: string;
  creatorName: string;
  title: string;
  description: string;
  category: string;
  level: CourseLevel;
  price: number;
  thumbnailUrl: string;
  previewVideoUrl: string;
  assetUrl: string;
  assetFilename: string;
  syllabusSummary: string;
  status: CourseStatus;
}): Promise<string> {
  const firestore = requireDb();
  const isCreate = !params.courseId || Boolean(params.isNew);
  const id = params.courseId || makeId('course');
  const clampedPrice = Math.max(0, Math.min(SKILLCOIN_RULES.MAX_COURSE_PRICE, Math.round(params.price)));
  const formattedDescription = formatCourseDescriptionWithMeta(params.description, id);

  try {
    if (isCreate) {
      await setDoc(doc(firestore, 'courses', id), {
        id,
        creatorId: params.creatorId,
        creatorName: clampStr(params.creatorName, 80) || 'Creator',
        title: clampStr(params.title, 120),
        description: clampStr(formattedDescription, 2400),
        category: clampStr(params.category, 60),
        level: params.level,
        price: clampedPrice,
        thumbnailUrl: clampStr(params.thumbnailUrl || GENERATED_IMAGES.designCraft, 1000),
        previewVideoUrl: clampStr(params.previewVideoUrl, 1000),
        assetUrl: clampStr(params.assetUrl, 1000),
        assetFilename: clampStr(params.assetFilename, 255),
        syllabusSummary: clampStr(params.syllabusSummary, 2000),
        status: params.status,
        uniqueViewsCount: 0,
        enrollmentsCount: 0,
        rewardedMilestones: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(firestore, 'courses', id), {
        title: clampStr(params.title, 120),
        description: clampStr(formattedDescription, 2400),
        category: clampStr(params.category, 60),
        level: params.level,
        price: clampedPrice,
        thumbnailUrl: clampStr(params.thumbnailUrl, 1000),
        previewVideoUrl: clampStr(params.previewVideoUrl, 1000),
        assetUrl: clampStr(params.assetUrl, 1000),
        assetFilename: clampStr(params.assetFilename, 255),
        syllabusSummary: clampStr(params.syllabusSummary, 2000),
        status: params.status,
        updatedAt: serverTimestamp(),
      });
    }
    invalidateCatalogCache('courses');
    return id;
  } catch (error) {
    handleFirestoreError(error, isCreate ? OperationType.CREATE : OperationType.UPDATE, `courses/${id}`);
  }
}

export async function deleteSingleCourseLesson(
  courseId: string,
  lessonId: string,
  source: 'courses' | 'courseChangeRequests' = 'courses'
): Promise<void> {
  const firestore = requireDb();
  try {
    await deleteDoc(doc(firestore, source, courseId, 'lessons', lessonId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${source}/${courseId}/lessons/${lessonId}`);
  }
}

export async function deleteCourse(courseId: string): Promise<void> {
  const firestore = requireDb();
  try {
    await deleteDoc(doc(firestore, 'courses', courseId));
    invalidateCatalogCache('courses');
    // Best-effort cleanup of any staged change request
    try {
      const stagedLessons = await getDocs(collection(firestore, 'courseChangeRequests', courseId, 'lessons'));
      for (const d of stagedLessons.docs) {
        await deleteDoc(d.ref);
      }
      await deleteDoc(doc(firestore, 'courseChangeRequests', courseId));
    } catch {
      // ignore if none exists
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `courses/${courseId}`);
  }
}

export async function listCourseLessons(
  courseId: string,
  canViewAll: boolean,
  sourceCollection: 'courses' | 'courseChangeRequests' = 'courses',
  creatorUid?: string
): Promise<CourseLesson[]> {
  const firestore = requireDb();
  try {
    const lessonsCol = collection(firestore, sourceCollection, courseId, 'lessons');
    const q = canViewAll
      ? creatorUid
        ? query(lessonsCol, where('creatorId', '==', creatorUid))
        : query(lessonsCol, orderBy('order', 'asc'))
      : query(lessonsCol, where('isFreePreview', '==', true));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as CourseLesson)
      .sort((a, b) => (a.order || 0) - (b.order || 0));
  } catch {
    return [];
  }
}

export interface LessonDraftInput {
  id?: string;
  title: string;
  contentType: LessonContentType;
  mediaUrl: string;
  altMediaUrl: string;
  filename: string;
  durationLabel: string;
  notes: string;
  isFreePreview: boolean;
  assets?: LessonAsset[];
}

async function syncLessonsToCollection(
  baseCollection: 'courses' | 'courseChangeRequests',
  courseId: string,
  creatorId: string,
  lessons: LessonDraftInput[],
  isNewCollection = false
): Promise<number> {
  const firestore = requireDb();
  const lessonsCol = collection(firestore, baseCollection, courseId, 'lessons');
  let existingIds = new Set<string>();
  if (!isNewCollection) {
    const existingSnap = await getDocs(query(lessonsCol, where('creatorId', '==', creatorId)));
    existingIds = new Set(existingSnap.docs.map((d) => d.id));
  }

  const cleanLessons = lessons.map((l, idx) => ({
    id: l.id && /^[a-zA-Z0-9_-]{1,128}$/.test(l.id) ? l.id : makeId('lesson'),
    order: idx + 1,
    title: clampStr(l.title, 120) || `Lesson ${idx + 1}`,
    contentType: l.contentType,
    mediaUrl: clampStr(l.mediaUrl, 1000),
    altMediaUrl: clampStr(l.altMediaUrl, 1000),
    filename: clampStr(l.filename, 255),
    durationLabel: clampStr(l.durationLabel, 40),
    notes: clampStr(l.notes, 15000),
    isFreePreview: Boolean(l.isFreePreview),
    assets: Array.isArray(l.assets)
      ? l.assets.slice(0, 10).map((a, aIdx) => ({
          id: a.id || `asset_${aIdx}_${Date.now()}`,
          name: clampStr(a.name, 120) || `Asset ${aIdx + 1}`,
          url: clampStr(a.url, 1000),
          size: typeof a.size === 'number' ? Math.round(a.size) : 0,
          type: clampStr(a.type || 'document', 40),
        }))
      : [],
  }));

  const retainedIds = new Set(cleanLessons.map((l) => l.id));

  type BatchOp = (b: ReturnType<typeof writeBatch>) => void;
  const operations: BatchOp[] = [];

  for (const oldId of existingIds) {
    if (!retainedIds.has(oldId)) {
      operations.push((b) => {
        b.delete(doc(firestore, baseCollection, courseId, 'lessons', oldId));
      });
    }
  }

  for (const lesson of cleanLessons) {
    const ref = doc(firestore, baseCollection, courseId, 'lessons', lesson.id);
    if (existingIds.has(lesson.id)) {
      operations.push((b) => {
        b.update(ref, {
          order: lesson.order,
          title: lesson.title,
          contentType: lesson.contentType,
          mediaUrl: lesson.mediaUrl,
          altMediaUrl: lesson.altMediaUrl,
          filename: lesson.filename,
          durationLabel: lesson.durationLabel,
          notes: lesson.notes,
          isFreePreview: lesson.isFreePreview,
          assets: lesson.assets,
          updatedAt: serverTimestamp(),
        });
      });
    } else {
      operations.push((b) => {
        b.set(ref, {
          id: lesson.id,
          courseId,
          creatorId,
          order: lesson.order,
          title: lesson.title,
          contentType: lesson.contentType,
          mediaUrl: lesson.mediaUrl,
          altMediaUrl: lesson.altMediaUrl,
          filename: lesson.filename,
          durationLabel: lesson.durationLabel,
          notes: lesson.notes,
          isFreePreview: lesson.isFreePreview,
          assets: lesson.assets,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
    }
  }

  const CHUNK_SIZE = 400;
  for (let i = 0; i < operations.length; i += CHUNK_SIZE) {
    const batch = writeBatch(firestore);
    const chunk = operations.slice(i, i + CHUNK_SIZE);
    for (const op of chunk) {
      op(batch);
    }
    await batch.commit();
  }

  return cleanLessons.length;
}

export async function syncCourseLessons(
  courseId: string,
  creatorId: string,
  lessons: LessonDraftInput[],
  isNewCourse = false
): Promise<void> {
  try {
    await syncLessonsToCollection('courses', courseId, creatorId, lessons, isNewCourse);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `courses/${courseId}/lessons`);
  }
}

export async function getCourseChangeRequest(courseId: string): Promise<CourseChangeRequest | null> {
  const firestore = requireDb();
  try {
    const snap = await getDoc(doc(firestore, 'courseChangeRequests', courseId));
    return snap.exists() ? (snap.data() as CourseChangeRequest) : null;
  } catch {
    return null;
  }
}

export async function listCreatorCourseChangeRequests(creatorId: string): Promise<CourseChangeRequest[]> {
  const firestore = requireDb();
  try {
    const snap = await getDocs(
      query(collection(firestore, 'courseChangeRequests'), where('creatorId', '==', creatorId), limit(100))
    );
    return snap.docs.map((d) => d.data() as CourseChangeRequest);
  } catch {
    return [];
  }
}

export async function submitCourseChangeRequest(params: {
  courseId: string;
  creatorId: string;
  creatorName: string;
  title: string;
  description: string;
  category: string;
  level: CourseLevel;
  price: number;
  thumbnailUrl: string;
  previewVideoUrl: string;
  assetUrl: string;
  assetFilename: string;
  syllabusSummary: string;
  lessons: LessonDraftInput[];
}): Promise<void> {
  const firestore = requireDb();
  const clampedPrice = Math.max(0, Math.min(SKILLCOIN_RULES.MAX_COURSE_PRICE, Math.round(params.price)));
  const lessonsCount = Math.max(1, params.lessons.length);
  const reqRef = doc(firestore, 'courseChangeRequests', params.courseId);

  try {
    const existingSnap = await getDoc(reqRef);
    const payload = {
      creatorName: clampStr(params.creatorName, 80) || 'Creator',
      title: clampStr(params.title, 120),
      description: clampStr(params.description, 2400),
      category: clampStr(params.category, 60),
      level: params.level,
      price: clampedPrice,
      thumbnailUrl: clampStr(params.thumbnailUrl || GENERATED_IMAGES.designCraft, 1000),
      previewVideoUrl: clampStr(params.previewVideoUrl, 1000),
      assetUrl: clampStr(params.assetUrl, 1000),
      assetFilename: clampStr(params.assetFilename, 255),
      syllabusSummary: clampStr(params.syllabusSummary, 2000),
      lessonsCount,
      status: 'pending' as ModerationStatus,
      reviewNote: '',
      updatedAt: serverTimestamp(),
    };

    if (existingSnap.exists()) {
      await updateDoc(reqRef, payload);
    } else {
      await setDoc(reqRef, {
        id: params.courseId,
        courseId: params.courseId,
        creatorId: params.creatorId,
        ...payload,
        createdAt: serverTimestamp(),
      });
    }

    await syncLessonsToCollection('courseChangeRequests', params.courseId, params.creatorId, params.lessons, !existingSnap.exists());
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `courseChangeRequests/${params.courseId}`);
  }
}

export async function discardCourseChangeRequest(courseId: string): Promise<void> {
  const firestore = requireDb();
  try {
    const lessonsSnap = await getDocs(collection(firestore, 'courseChangeRequests', courseId, 'lessons'));
    const batch = writeBatch(firestore);
    lessonsSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(firestore, 'courseChangeRequests', courseId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `courseChangeRequests/${courseId}`);
  }
}

export async function listUserEnrollments(userId: string): Promise<Enrollment[]> {
  const firestore = requireDb();
  try {
    const snap = await getDocs(
      query(collection(firestore, 'enrollments'), where('userId', '==', userId), limit(100))
    );
    return snap.docs.map((d) => d.data() as Enrollment);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'enrollments');
  }
}

export async function enrollOrPurchaseCourse(courseId: string, userId: string): Promise<{
  enrollmentId: string;
  pricePaid: number;
  newBalance: number;
}> {
  const firestore = requireDb();
  const enrollmentId = `${courseId}_${userId}`;
  const courseRef = doc(firestore, 'courses', courseId);
  const enrollRef = doc(firestore, 'enrollments', enrollmentId);
  const walletRef = doc(firestore, 'wallets', userId);

  try {
    return await runTransaction(firestore, async (tx) => {
      const courseSnap = await tx.get(courseRef);
      if (!courseSnap.exists()) {
        throw new Error('Course not found.');
      }
      const course = courseSnap.data() as Course;
      if (course.status !== 'approved') {
        throw new Error('This course is not currently open for enrollment.');
      }

      const enrollSnap = await tx.get(enrollRef);
      if (enrollSnap.exists()) {
        throw new Error('You are already enrolled in this course.');
      }

      const price = course.price;
      if (price > 0 && course.creatorId === userId) {
        throw new Error('Creators cannot purchase their own paid courses.');
      }

      const walletSnap = await tx.get(walletRef);
      if (!walletSnap.exists()) {
        throw new Error('Wallet not initialized. Refresh your profile and try again.');
      }
      const wallet = walletSnap.data() as Wallet;

      if (price > 0 && wallet.balance < price) {
        throw new Error(`Insufficient SkillCoins. Need ${price}, current balance is ${wallet.balance}.`);
      }

      const newBalance = price > 0 ? wallet.balance - price : wallet.balance;

      tx.set(enrollRef, {
        id: enrollmentId,
        courseId,
        courseTitle: clampStr(course.title, 120),
        creatorId: course.creatorId,
        userId,
        pricePaid: price,
        createdAt: serverTimestamp(),
      });

      tx.update(courseRef, {
        enrollmentsCount: (course.enrollmentsCount || 0) + 1,
        updatedAt: serverTimestamp(),
      });

      if (price > 0) {
        tx.update(walletRef, {
          balance: newBalance,
          totalSpent: (wallet.totalSpent || 0) + price,
          lastActionRef: courseId,
          updatedAt: serverTimestamp(),
        });

        const txId = makeId('tx');
        tx.set(doc(firestore, 'coinTransactions', txId), {
          id: txId,
          userId,
          type: 'course_purchase',
          amount: -price,
          balanceAfter: newBalance,
          reason: `Purchased course: ${clampStr(course.title, 100)}`,
          relatedId: courseId,
          actorId: userId,
          createdAt: serverTimestamp(),
        });
      }

      return { enrollmentId, pricePaid: price, newBalance };
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('Insufficient SkillCoins') ||
        error.message.includes('already enrolled') ||
        error.message.includes('Creators cannot purchase'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `enrollments/${enrollmentId}`);
  }
}

export async function recordUniqueCourseView(courseId: string, viewerId: string): Promise<boolean> {
  const firestore = requireDb();
  const eventId = `${courseId}_${viewerId}`;
  const eventRef = doc(firestore, 'courseViewEvents', eventId);
  const courseRef = doc(firestore, 'courses', courseId);

  try {
    return await runTransaction(firestore, async (tx) => {
      const [eventSnap, courseSnap] = await Promise.all([tx.get(eventRef), tx.get(courseRef)]);
      if (!courseSnap.exists()) return false;
      const course = courseSnap.data() as Course;
      if (course.status !== 'approved') return false;
      if (eventSnap.exists()) return false;

      tx.set(eventRef, {
        id: eventId,
        courseId,
        viewerId,
        creatorId: course.creatorId,
        createdAt: serverTimestamp(),
      });
      tx.update(courseRef, {
        uniqueViewsCount: (course.uniqueViewsCount || 0) + 1,
        updatedAt: serverTimestamp(),
      });
      return true;
    });
  } catch {
    // Non-blocking telemetry: ignore duplicate/race errors on view tracking
    return false;
  }
}

export async function claimCreatorViewMilestone(courseId: string, creatorId: string): Promise<{
  awarded: boolean;
  newBalance: number;
  milestone: number;
}> {
  const firestore = requireDb();
  const courseRef = doc(firestore, 'courses', courseId);
  const walletRef = doc(firestore, 'wallets', creatorId);

  try {
    return await runTransaction(firestore, async (tx) => {
      const [courseSnap, walletSnap] = await Promise.all([tx.get(courseRef), tx.get(walletRef)]);
      if (!courseSnap.exists() || !walletSnap.exists()) {
        throw new Error('Course or wallet not found.');
      }
      const course = courseSnap.data() as Course;
      const wallet = walletSnap.data() as Wallet;

      if (course.creatorId !== creatorId) {
        throw new Error('Only the course creator can claim this milestone.');
      }
      const nextMilestone = (course.rewardedMilestones || 0) + 1;
      const requiredViews = nextMilestone * SKILLCOIN_RULES.CREATOR_VIEWS_PER_COIN;
      if ((course.uniqueViewsCount || 0) < requiredViews) {
        throw new Error(`Requires ${requiredViews} unique views to unlock milestone #${nextMilestone}.`);
      }

      const claimId = `${courseId}_milestone_${nextMilestone}`;
      const claimRef = doc(firestore, 'rewardClaims', claimId);
      const claimSnap = await tx.get(claimRef);
      if (claimSnap.exists()) {
        throw new Error('Milestone already claimed.');
      }

      const newBalance = (wallet.balance || 0) + 1;
      tx.set(claimRef, {
        id: claimId,
        userId: creatorId,
        claimType: 'creator_milestone',
        claimKey: courseId,
        amount: 1,
        createdAt: serverTimestamp(),
      });
      tx.update(courseRef, {
        rewardedMilestones: nextMilestone,
        updatedAt: serverTimestamp(),
      });
      tx.update(walletRef, {
        balance: newBalance,
        totalEarned: (wallet.totalEarned || 0) + 1,
        lastActionRef: courseId,
        updatedAt: serverTimestamp(),
      });
      const txId = makeId('tx');
      tx.set(doc(firestore, 'coinTransactions', txId), {
        id: txId,
        userId: creatorId,
        type: 'creator_view_reward',
        amount: 1,
        balanceAfter: newBalance,
        reason: `Creator milestone: ${requiredViews} unique views on ${clampStr(course.title, 80)}`,
        relatedId: courseId,
        actorId: creatorId,
        createdAt: serverTimestamp(),
      });

      return { awarded: true, newBalance, milestone: nextMilestone };
    });
  } catch (error) {
    if (error instanceof Error && (error.message.includes('Requires') || error.message.includes('already claimed'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `courses/${courseId}`);
  }
}

// -----------------------------------------------------------------------------
// Wallet, Transactions & Daily Streaks
// -----------------------------------------------------------------------------
export function subscribeToWallet(
  userId: string,
  onData: (wallet: Wallet | null) => void,
  onErr?: (err: unknown) => void
): Unsubscribe {
  const firestore = requireDb();
  return onSnapshot(
    doc(firestore, 'wallets', userId),
    (snap) => onData(snap.exists() ? (snap.data() as Wallet) : null),
    (error) => {
      if (onErr) onErr(error);
      else handleFirestoreError(error, OperationType.GET, `wallets/${userId}`);
    }
  );
}

export async function listUserTransactions(userId: string): Promise<CoinTransaction[]> {
  const firestore = requireDb();
  try {
    const snap = await getDocs(
      query(
        collection(firestore, 'coinTransactions'),
        where('userId', '==', userId),
        limit(100)
      )
    );
    return snap.docs
      .map((d) => d.data() as CoinTransaction)
      .sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'coinTransactions');
  }
}

export async function getStreakRecord(userId: string): Promise<StreakRecord | null> {
  const firestore = requireDb();
  try {
    const snap = await getDoc(doc(firestore, 'streaks', userId));
    return snap.exists() ? (snap.data() as StreakRecord) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `streaks/${userId}`);
  }
}

export async function claimDailyStreak(userId: string): Promise<{
  claimed: boolean;
  alreadyClaimed: boolean;
  currentStreak: number;
  newBalance: number;
}> {
  const firestore = requireDb();
  const dateKey = getUtcDateKey();
  const yesterdayKey = getYesterdayUtcDateKey();
  const claimId = `${userId}_streak_${dateKey}`;

  const streakRef = doc(firestore, 'streaks', userId);
  const walletRef = doc(firestore, 'wallets', userId);
  const claimRef = doc(firestore, 'rewardClaims', claimId);

  try {
    return await runTransaction(firestore, async (tx) => {
      const [streakSnap, walletSnap, claimSnap] = await Promise.all([
        tx.get(streakRef),
        tx.get(walletRef),
        tx.get(claimRef),
      ]);

      if (!walletSnap.exists()) {
        throw new Error('Wallet not initialized.');
      }
      const wallet = walletSnap.data() as Wallet;
      const streak = streakSnap.exists()
        ? (streakSnap.data() as StreakRecord)
        : { userId, currentStreak: 0, longestStreak: 0, lastClaimDate: '', claimHistory: [], updatedAt: null };

      if (claimSnap.exists() || streak.lastClaimDate === dateKey) {
        return {
          claimed: false,
          alreadyClaimed: true,
          currentStreak: streak.currentStreak,
          newBalance: wallet.balance,
        };
      }

      const nextStreak = streak.lastClaimDate === yesterdayKey ? streak.currentStreak + 1 : 1;
      const longestStreak = Math.max(streak.longestStreak || 0, nextStreak);
      const nextHistory = [dateKey, ...(streak.claimHistory || []).filter((d) => d !== dateKey)].slice(0, 365);
      const reward = SKILLCOIN_RULES.DAILY_STREAK_REWARD;
      const newBalance = (wallet.balance || 0) + reward;

      tx.set(claimRef, {
        id: claimId,
        userId,
        claimType: 'daily_streak',
        claimKey: dateKey,
        amount: reward,
        createdAt: serverTimestamp(),
      });

      tx.update(streakRef, {
        currentStreak: nextStreak,
        longestStreak,
        lastClaimDate: dateKey,
        claimHistory: nextHistory,
        updatedAt: serverTimestamp(),
      });

      tx.update(walletRef, {
        balance: newBalance,
        totalEarned: (wallet.totalEarned || 0) + reward,
        lastActionRef: dateKey,
        updatedAt: serverTimestamp(),
      });

      const txId = makeId('tx');
      tx.set(doc(firestore, 'coinTransactions', txId), {
        id: txId,
        userId,
        type: 'daily_streak',
        amount: reward,
        balanceAfter: newBalance,
        reason: `Daily streak check-in (${dateKey}) — Day ${nextStreak}`,
        relatedId: dateKey,
        actorId: userId,
        createdAt: serverTimestamp(),
      });

      return {
        claimed: true,
        alreadyClaimed: false,
        currentStreak: nextStreak,
        newBalance,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `streaks/${userId}`);
  }
}

// -----------------------------------------------------------------------------
// Free Skill Swaps
// -----------------------------------------------------------------------------
export async function listUserSwaps(userId: string): Promise<SwapRequest[]> {
  const firestore = requireDb();
  try {
    const [sentSnap, recvSnap] = await Promise.all([
      getDocs(query(collection(firestore, 'swapRequests'), where('fromUserId', '==', userId), limit(60))),
      getDocs(query(collection(firestore, 'swapRequests'), where('toUserId', '==', userId), limit(60))),
    ]);
    const map = new Map<string, SwapRequest>();
    for (const d of sentSnap.docs) map.set(d.id, d.data() as SwapRequest);
    for (const d of recvSnap.docs) map.set(d.id, d.data() as SwapRequest);
    return Array.from(map.values());
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'swapRequests');
  }
}

export async function createSwapRequest(params: {
  fromUserId: string;
  fromUserName: string;
  toUserId: string;
  toUserName: string;
  offeredSkill: string;
  requestedSkill: string;
  note: string;
}): Promise<string> {
  const firestore = requireDb();
  if (params.fromUserId === params.toUserId) {
    throw new Error('Cannot propose a skill swap with yourself.');
  }
  const id = makeId('swap');
  try {
    const batch = writeBatch(firestore);
    batch.set(doc(firestore, 'swapRequests', id), {
      id,
      fromUserId: params.fromUserId,
      fromUserName: clampStr(params.fromUserName, 80) || 'Member',
      toUserId: params.toUserId,
      toUserName: clampStr(params.toUserName, 80) || 'Member',
      offeredSkill: clampStr(params.offeredSkill, 100),
      requestedSkill: clampStr(params.requestedSkill, 100),
      note: clampStr(params.note, 500),
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const notifId = makeId('notif');
    batch.set(doc(firestore, 'notifications', notifId), {
      id: notifId,
      userId: params.toUserId,
      type: 'swap',
      title: 'New Skill Swap Request',
      body: `${clampStr(params.fromUserName, 40)} offered "${clampStr(params.offeredSkill, 50)}" for "${clampStr(params.requestedSkill, 50)}".`,
      read: false,
      relatedId: id,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `swapRequests/${id}`);
  }
}

export async function updateSwapStatus(swapId: string, status: SwapStatus): Promise<void> {
  const firestore = requireDb();
  try {
    await updateDoc(doc(firestore, 'swapRequests', swapId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `swapRequests/${swapId}`);
  }
}

// -----------------------------------------------------------------------------
// Free Participant-Only Messaging
// -----------------------------------------------------------------------------
export function getDeterministicConversationId(uidA: string, uidB: string): string {
  const sorted = [uidA, uidB].sort();
  return `conv_${sorted[0]}_${sorted[1]}`.slice(0, 128);
}

export async function getOrCreateConversation(params: {
  myUid: string;
  myName: string;
  otherUid: string;
  otherName: string;
}): Promise<Conversation> {
  const firestore = requireDb();
  if (params.myUid === params.otherUid) {
    throw new Error('Cannot open a direct message thread with yourself.');
  }
  const sorted = [params.myUid, params.otherUid].sort();
  const convId = getDeterministicConversationId(params.myUid, params.otherUid);
  const convRef = doc(firestore, 'conversations', convId);

  try {
    const snap = await getDoc(convRef);
    if (snap.exists()) {
      return snap.data() as Conversation;
    }
    const isSelfA = sorted[0] === params.myUid;
    const payload = {
      id: convId,
      participantIds: sorted,
      participantA: sorted[0],
      participantB: sorted[1],
      participantAName: clampStr(isSelfA ? params.myName : params.otherName, 80) || 'Member',
      participantBName: clampStr(isSelfA ? params.otherName : params.myName, 80) || 'Member',
      lastMessage: '',
      lastSenderId: '',
      blockedBy: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(convRef, payload);
    const createdSnap = await getDoc(convRef);
    return createdSnap.data() as Conversation;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `conversations/${convId}`);
  }
}

export function subscribeToConversations(
  userId: string,
  onData: (list: Conversation[]) => void,
  onErr?: (err: unknown) => void
): Unsubscribe {
  const firestore = requireDb();
  const q = query(
    collection(firestore, 'conversations'),
    where('participantIds', 'array-contains', userId),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as Conversation)
        .sort((a, b) => timestampToMillis(b.updatedAt) - timestampToMillis(a.updatedAt));
      onData(list);
    },
    (error) => {
      if (onErr) onErr(error);
      else handleFirestoreError(error, OperationType.LIST, 'conversations');
    }
  );
}

export function subscribeToMessages(
  conversationId: string,
  onData: (list: ChatMessage[]) => void,
  onErr?: (err: unknown) => void
): Unsubscribe {
  const firestore = requireDb();
  const q = query(
    collection(firestore, 'conversations', conversationId, 'messages'),
    orderBy('createdAt', 'asc'),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => d.data() as ChatMessage)),
    (error) => {
      if (onErr) onErr(error);
      else handleFirestoreError(error, OperationType.LIST, `conversations/${conversationId}/messages`);
    }
  );
}

export async function sendMessage(params: {
  conversationId: string;
  senderId: string;
  senderName: string;
  recipientId: string;
  text: string;
  replyToId?: string;
  replyToSender?: string;
  replyToText?: string;
}): Promise<void> {
  const firestore = requireDb();
  const msgId = makeId('msg');
  const cleanText = clampStr(params.text, 2000);
  if (!cleanText) return;

  const messagePayload: Record<string, unknown> = {
    id: msgId,
    conversationId: params.conversationId,
    senderId: params.senderId,
    text: cleanText,
    createdAt: serverTimestamp(),
  };
  if (params.replyToId) messagePayload.replyToId = clampStr(params.replyToId, 128);
  if (params.replyToSender) messagePayload.replyToSender = clampStr(params.replyToSender, 80);
  if (params.replyToText) messagePayload.replyToText = clampStr(params.replyToText, 240);

  try {
    const batch = writeBatch(firestore);
    batch.set(doc(firestore, 'conversations', params.conversationId, 'messages', msgId), messagePayload);
    batch.update(doc(firestore, 'conversations', params.conversationId), {
      lastMessage: cleanText.slice(0, 500),
      lastSenderId: params.senderId,
      updatedAt: serverTimestamp(),
    });
    const notifId = makeId('notif');
    batch.set(doc(firestore, 'notifications', notifId), {
      id: notifId,
      userId: params.recipientId,
      type: 'message',
      title: `New message from ${clampStr(params.senderName, 40)}`,
      body: cleanText.slice(0, 120),
      read: false,
      relatedId: params.conversationId,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `conversations/${params.conversationId}/messages/${msgId}`);
  }
}

export async function toggleBlockConversation(conversationId: string, blockedByUid: string): Promise<void> {
  const firestore = requireDb();
  try {
    await updateDoc(doc(firestore, 'conversations', conversationId), {
      blockedBy: blockedByUid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `conversations/${conversationId}`);
  }
}

// -----------------------------------------------------------------------------
// Reports & Notifications
// -----------------------------------------------------------------------------
export async function createSafetyReport(params: {
  reporterId: string;
  targetType: 'user' | 'course' | 'skill' | 'message' | 'study_group';
  targetId: string;
  reason: string;
  details: string;
}): Promise<void> {
  const firestore = requireDb();
  const id = makeId('rep');
  try {
    await setDoc(doc(firestore, 'reports', id), {
      id,
      reporterId: params.reporterId,
      targetType: params.targetType,
      targetId: clampStr(params.targetId, 128),
      reason: clampStr(params.reason, 120),
      details: clampStr(params.details, 1000),
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `reports/${id}`);
  }
}

export function subscribeToNotifications(
  userId: string,
  onData: (list: AppNotification[]) => void
): Unsubscribe {
  const firestore = requireDb();
  const q = query(
    collection(firestore, 'notifications'),
    where('userId', '==', userId),
    limit(40)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as AppNotification)
        .sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
      onData(list);
    },
    (error) => {
      console.warn('Notifications listener error:', error);
    }
  );
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  const firestore = requireDb();
  try {
    await updateDoc(doc(firestore, 'notifications', notificationId), { read: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `notifications/${notificationId}`);
  }
}

export async function markAllNotificationsRead(notificationIds: string[]): Promise<void> {
  if (!notificationIds.length) return;
  const firestore = requireDb();
  try {
    for (let i = 0; i < notificationIds.length; i += 400) {
      const batch = writeBatch(firestore);
      const chunk = notificationIds.slice(i, i + 400);
      for (const id of chunk) {
        batch.update(doc(firestore, 'notifications', id), { read: true });
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'notifications/batch-read');
  }
}

export async function deleteNotification(notificationId: string): Promise<void> {
  const firestore = requireDb();
  try {
    await deleteDoc(doc(firestore, 'notifications', notificationId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `notifications/${notificationId}`);
  }
}

// -----------------------------------------------------------------------------
// Admin Moderation Queries & Mutations (Rules enforce isAdmin())
// -----------------------------------------------------------------------------
export async function adminListAllCourses(): Promise<Course[]> {
  const firestore = requireDb();
  try {
    const snap = await getDocs(query(collection(firestore, 'courses'), limit(200)));
    return snap.docs.map((d) => d.data() as Course);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'courses');
  }
}

export async function adminListAllSkills(): Promise<SkillListing[]> {
  const firestore = requireDb();
  try {
    const snap = await getDocs(query(collection(firestore, 'skills'), limit(200)));
    return snap.docs.map((d) => d.data() as SkillListing);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'skills');
  }
}

export async function adminListReports(): Promise<Report[]> {
  const firestore = requireDb();
  try {
    const snap = await getDocs(query(collection(firestore, 'reports'), limit(100)));
    return snap.docs.map((d) => d.data() as Report);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'reports');
  }
}

export async function adminListAuditLogs(): Promise<AdminAuditLog[]> {
  const firestore = requireDb();
  try {
    const snap = await getDocs(
      query(collection(firestore, 'adminAuditLogs'), orderBy('createdAt', 'desc'), limit(100))
    );
    return snap.docs.map((d) => d.data() as AdminAuditLog);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'adminAuditLogs');
  }
}

export async function adminSetCourseStatus(
  courseId: string,
  status: CourseStatus,
  approverName?: string
): Promise<void> {
  const firestore = requireDb();
  try {
    const courseRef = doc(firestore, 'courses', courseId);
    const snap = await getDoc(courseRef);
    const batch = writeBatch(firestore);
    const updatePayload: Record<string, unknown> = {
      status,
      updatedAt: serverTimestamp(),
    };
    if (snap.exists() && status === 'approved') {
      const course = snap.data() as Course;
      updatePayload.description = formatCourseDescriptionWithMeta(
        course.description,
        courseId,
        approverName || 'Owner'
      );
    }
    batch.update(courseRef, updatePayload);
    if (snap.exists() && (status === 'approved' || status === 'rejected' || status === 'suspended')) {
      const course = snap.data() as Course;
      const nid = makeId('notif');
      const statusLabel =
        status === 'approved'
          ? 'Approved & Live'
          : status === 'rejected'
          ? 'Declined'
          : 'Suspended';
      batch.set(doc(firestore, 'notifications', nid), {
        id: nid,
        userId: course.creatorId,
        type: 'course',
        title: `Course ${statusLabel}`,
        body:
          status === 'approved'
            ? `"${clampStr(course.title, 80)}" is now approved and live in the Course Marketplace.`
            : `"${clampStr(course.title, 80)}" was marked as ${status} by an administrator.`,
        read: false,
        relatedId: courseId,
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
    invalidateCatalogCache('courses');
    if (snap.exists() && status === 'approved') {
      const course = snap.data() as Course;
      void notifyFollowersAndWaitlistOnCoursePublish({
        id: courseId,
        title: course.title,
        creatorId: course.creatorId,
        creatorName: course.creatorName,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `courses/${courseId}`);
  }
}

export function isBroadcastVisibleToViewer(
  broadcast: PlatformBroadcast | null | undefined,
  viewer: { isSignedIn: boolean; isAdmin: boolean }
): boolean {
  if (!broadcast || !broadcast.active) return false;
  if (broadcast.format === 'sml' && !broadcast.smlSource?.trim() && !broadcast.message?.trim()) return false;
  if (broadcast.format !== 'sml' && !broadcast.message?.trim() && !broadcast.title?.trim()) return false;

  if (broadcast.expiresAt && broadcast.expiresAt.trim()) {
    const expMs = Date.parse(broadcast.expiresAt.trim());
    if (Number.isFinite(expMs) && expMs <= Date.now()) {
      return false;
    }
  }

  const audience = broadcast.audience || 'all';
  if (audience === 'guests') return !viewer.isSignedIn;
  if (audience === 'members') return viewer.isSignedIn;
  if (audience === 'admins') return viewer.isAdmin;
  return true;
}

export function subscribeToBroadcasts(
  onData: (slots: { header: PlatformBroadcast | null; popup: PlatformBroadcast | null }) => void
): Unsubscribe {
  const firestore = requireDb();
  const q = query(collection(firestore, 'broadcasts'), limit(10));
  return onSnapshot(
    q,
    (snap) => {
      let header: PlatformBroadcast | null = null;
      let popup: PlatformBroadcast | null = null;
      for (const d of snap.docs) {
        const data = d.data() as PlatformBroadcast;
        if (d.id === 'header') header = data;
        if (d.id === 'popup') popup = data;
      }
      onData({ header, popup });
    },
    (error) => {
      console.warn('Broadcast listener error:', error);
    }
  );
}

export async function getVideoServerSetting(): Promise<VideoServerSetting | null> {
  const firestore = requireDb();
  try {
    const snap = await getDoc(doc(firestore, 'platformSettings', 'videoServer'));
    return snap.exists() ? (snap.data() as VideoServerSetting) : null;
  } catch (error) {
    console.warn('Unable to read video server setting:', error);
    return null;
  }
}

export function subscribeToVideoServerSetting(
  onData: (setting: VideoServerSetting | null) => void
): Unsubscribe {
  const firestore = requireDb();
  return onSnapshot(
    doc(firestore, 'platformSettings', 'videoServer'),
    (snap) => {
      onData(snap.exists() ? (snap.data() as VideoServerSetting) : null);
    },
    (error) => {
      console.warn('Video server setting listener error:', error);
    }
  );
}

export async function publishRichBroadcast(params: {
  actorUid: string;
  actorEmail: string;
  slot: BroadcastMode | 'both';
  format: BroadcastFormat;
  title: string;
  message: string;
  smlSource?: string;
  audience?: BroadcastAudience;
  pinned?: boolean;
  expiresAt?: string;
}): Promise<void> {
  const firestore = requireDb();
  const format: BroadcastFormat =
    params.format === 'markdown' ? 'markdown' : params.format === 'sml' ? 'sml' : 'text';
  const smlSource = clampStr(params.smlSource || '', 16000);
  const title = clampStr(params.title || (params.slot === 'header' ? 'Notice' : 'SkillSwap Announcement'), 120);
  const message = clampStr(
    params.message || (format === 'sml' ? title || 'SkillSwap SML Announcement' : ''),
    30000
  );

  if (format === 'sml') {
    const check = validateSmlSource(smlSource, { viewerIsSignedIn: true, viewerIsAdmin: true });
    if (!check.ok) {
      const firstErr = check.errors[0];
      throw new Error(
        firstErr
          ? `SML validation error (Line ${firstErr.line}, Col ${firstErr.col}): ${firstErr.message}`
          : 'Invalid SML announcement.'
      );
    }
  } else if (!message.trim()) {
    throw new Error(
      format === 'markdown'
        ? 'Enter Markdown announcement content first.'
        : 'Enter an announcement message first.'
    );
  }

  const audience: BroadcastAudience =
    params.audience === 'guests' || params.audience === 'members' || params.audience === 'admins'
      ? params.audience
      : 'all';
  const pinned = Boolean(params.pinned);
  const expiresAt = clampStr(params.expiresAt || '', 64);

  const slots: BroadcastMode[] = params.slot === 'both' ? ['header', 'popup'] : [params.slot];

  try {
    for (const s of slots) {
      const ref = doc(firestore, 'broadcasts', s);
      const snap = await getDoc(ref);
      const prevRev = snap.exists() ? Number((snap.data() as PlatformBroadcast).revision ?? 0) : 0;
      await setDoc(ref, {
        id: s,
        mode: s,
        active: true,
        title,
        message,
        format,
        smlSource: format === 'sml' ? smlSource : '',
        audience,
        pinned,
        expiresAt,
        authorId: params.actorUid,
        revision: prevRev + 1,
        updatedAt: serverTimestamp(),
      });
    }

    const auditId = makeId('audit');
    await setDoc(doc(firestore, 'adminAuditLogs', auditId), {
      id: auditId,
      adminId: params.actorUid,
      adminEmail: clampStr(params.actorEmail || 'admin@skillswap', 256),
      command: `broadcast:${format}:${slots.join('+')}`,
      targetUserId: '',
      targetLabel: `broadcast:${slots.join('+')}`,
      amount: 0,
      beforeBalance: 0,
      afterBalance: 0,
      reason: clampStr(
        `Published ${format.toUpperCase()} announcement (${audience}${pinned ? ', pinned' : ''}): ${title || message}`,
        300
      ),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'broadcasts');
  }
}

export async function clearBroadcastSlot(params: {
  actorUid: string;
  actorEmail: string;
  slot: BroadcastMode | 'both';
}): Promise<void> {
  const firestore = requireDb();
  const slots: BroadcastMode[] = params.slot === 'both' ? ['header', 'popup'] : [params.slot];
  try {
    for (const s of slots) {
      const ref = doc(firestore, 'broadcasts', s);
      const snap = await getDoc(ref);
      const prevRev = snap.exists() ? Number((snap.data() as PlatformBroadcast).revision ?? 0) : 0;
      await setDoc(ref, {
        id: s,
        mode: s,
        active: false,
        title: '',
        message: '',
        format: 'text',
        smlSource: '',
        audience: 'all',
        pinned: false,
        expiresAt: '',
        authorId: params.actorUid,
        revision: prevRev + 1,
        updatedAt: serverTimestamp(),
      });
    }
    const auditId = makeId('audit');
    await setDoc(doc(firestore, 'adminAuditLogs', auditId), {
      id: auditId,
      adminId: params.actorUid,
      adminEmail: clampStr(params.actorEmail || 'admin@skillswap', 256),
      command: `broadcast:off:${slots.join('+')}`,
      targetUserId: '',
      targetLabel: `broadcast:${slots.join('+')}`,
      amount: 0,
      beforeBalance: 0,
      afterBalance: 0,
      reason: `Turned off ${slots.join(' & ')} broadcast slot(s)`,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'broadcasts');
  }
}

export async function listAnnouncementDrafts(): Promise<AnnouncementDraft[]> {
  const firestore = requireDb();
  try {
    const q = query(collection(firestore, 'announcementDrafts'), orderBy('updatedAt', 'desc'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as AnnouncementDraft);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'announcementDrafts');
  }
}

export async function saveAnnouncementDraft(params: {
  id?: string;
  actorUid: string;
  actorEmail: string;
  title: string;
  message: string;
  format: BroadcastFormat;
  smlSource?: string;
  slot: BroadcastMode | 'both';
  audience: BroadcastAudience;
  pinned: boolean;
  expiresAt: string;
  status?: AnnouncementDraftStatus;
}): Promise<AnnouncementDraft> {
  const firestore = requireDb();
  const draftId = params.id && /^[a-zA-Z0-9_-]{1,128}$/.test(params.id) ? params.id : makeId('draft');
  const ref = doc(firestore, 'announcementDrafts', draftId);
  const title = clampStr(params.title || 'Untitled Draft', 120);
  const message = clampStr(params.message || '', 30000);
  const format: BroadcastFormat =
    params.format === 'markdown' ? 'markdown' : params.format === 'sml' ? 'sml' : 'text';
  const smlSource = clampStr(params.smlSource || '', 16000);
  const slot: BroadcastMode | 'both' =
    params.slot === 'header' || params.slot === 'popup' ? params.slot : 'both';
  const audience: BroadcastAudience =
    params.audience === 'guests' || params.audience === 'members' || params.audience === 'admins'
      ? params.audience
      : 'all';
  const pinned = Boolean(params.pinned);
  const expiresAt = clampStr(params.expiresAt || '', 64);
  const status: AnnouncementDraftStatus =
    params.status === 'published' || params.status === 'archived' ? params.status : 'draft';

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        title,
        message,
        format,
        smlSource,
        slot,
        audience,
        pinned,
        expiresAt,
        status,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: draftId,
        title,
        message,
        format,
        smlSource,
        slot,
        audience,
        pinned,
        expiresAt,
        status,
        authorId: params.actorUid,
        authorEmail: clampStr(params.actorEmail || 'admin@skillswap', 256),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    const updatedSnap = await getDoc(ref);
    return updatedSnap.data() as AnnouncementDraft;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `announcementDrafts/${draftId}`);
  }
}

export async function deleteAnnouncementDraft(draftId: string): Promise<void> {
  const firestore = requireDb();
  try {
    await deleteDoc(doc(firestore, 'announcementDrafts', draftId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `announcementDrafts/${draftId}`);
  }
}

export function adminSubscribePendingCourses(
  onData: (pendingCourses: Course[]) => void
): Unsubscribe {
  const firestore = requireDb();
  const q = query(collection(firestore, 'courses'), where('status', '==', 'pending'), limit(2000));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => d.data() as Course)),
    (error) => {
      console.warn('Pending courses listener error:', error);
    }
  );
}

export function adminSubscribePendingCourseChanges(
  onData: (pendingChanges: CourseChangeRequest[]) => void
): Unsubscribe {
  const firestore = requireDb();
  const q = query(collection(firestore, 'courseChangeRequests'), where('status', '==', 'pending'), limit(2000));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => d.data() as CourseChangeRequest)),
    (error) => {
      console.warn('Pending course changes listener error:', error);
    }
  );
}

export async function adminListPendingCourseChanges(): Promise<CourseChangeRequest[]> {
  const firestore = requireDb();
  try {
    const snap = await getDocs(
      query(collection(firestore, 'courseChangeRequests'), where('status', '==', 'pending'), limit(2000))
    );
    return snap.docs.map((d) => d.data() as CourseChangeRequest);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'courseChangeRequests');
  }
}

export async function adminReviewCourseChangeRequest(
  courseId: string,
  decision: 'approved' | 'rejected',
  reviewNote = '',
  approverName?: string
): Promise<void> {
  const firestore = requireDb();
  try {
    const reqRef = doc(firestore, 'courseChangeRequests', courseId);
    const reqSnap = await getDoc(reqRef);
    if (!reqSnap.exists()) {
      throw new Error(`No pending change request found for course "${courseId}".`);
    }
    const reqData = reqSnap.data() as CourseChangeRequest;

    if (decision === 'approved') {
      const stagedLessons = await listCourseLessons(courseId, true, 'courseChangeRequests');
      if (stagedLessons.length > 0) {
        await syncLessonsToCollection('courses', courseId, reqData.creatorId, stagedLessons);
      }

      const courseRef = doc(firestore, 'courses', courseId);
      const formattedDescription = formatCourseDescriptionWithMeta(
        reqData.description,
        courseId,
        approverName || 'Owner'
      );
      await updateDoc(courseRef, {
        title: clampStr(reqData.title, 120),
        description: clampStr(formattedDescription, 2400),
        category: clampStr(reqData.category, 60),
        level: reqData.level,
        price: Math.max(0, Math.min(SKILLCOIN_RULES.MAX_COURSE_PRICE, Math.round(reqData.price))),
        thumbnailUrl: clampStr(reqData.thumbnailUrl, 1000),
        previewVideoUrl: clampStr(reqData.previewVideoUrl, 1000),
        assetUrl: clampStr(reqData.assetUrl, 1000),
        assetFilename: clampStr(reqData.assetFilename, 255),
        syllabusSummary: clampStr(reqData.syllabusSummary, 2000),
        status: 'approved',
        updatedAt: serverTimestamp(),
      });
    }

    const cleanNote = clampStr(
      reviewNote || (decision === 'approved' ? 'Approved and applied to live course.' : 'Change request declined by admin.'),
      300
    );
    const batch = writeBatch(firestore);
    batch.update(reqRef, {
      status: decision,
      reviewNote: cleanNote,
      updatedAt: serverTimestamp(),
    });
    const nid = makeId('notif');
    batch.set(doc(firestore, 'notifications', nid), {
      id: nid,
      userId: reqData.creatorId,
      type: 'course',
      title: decision === 'approved' ? 'Course Update Approved' : 'Course Update Declined',
      body:
        decision === 'approved'
          ? `Your submitted changes for "${clampStr(reqData.title, 80)}" are now approved and live.`
          : `Your proposed edits for "${clampStr(reqData.title, 80)}" were declined. The previous approved version stays live.`,
      read: false,
      relatedId: courseId,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    invalidateCatalogCache('courses');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `courseChangeRequests/${courseId}`);
  }
}

export async function adminSetSkillStatus(skillId: string, status: ModerationStatus): Promise<void> {
  const firestore = requireDb();
  try {
    await updateDoc(doc(firestore, 'skills', skillId), {
      status,
      updatedAt: serverTimestamp(),
    });
    invalidateCatalogCache('skills');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `skills/${skillId}`);
  }
}

function toIsoDateString(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  if (raw && typeof raw === 'object' && 'toDate' in raw && typeof (raw as { toDate: () => Date }).toDate === 'function') {
    try {
      return (raw as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return new Date().toISOString();
    }
  }
  return new Date().toISOString();
}

export async function listSuspendedUsersForArchive(): Promise<
  Array<{
    uid: string;
    email: string;
    displayName: string;
    role: 'member' | 'admin' | 'owner';
    status: 'suspended';
    updatedAt: string;
  }>
> {
  const firestore = requireDb();
  const snap = await getDocs(
    query(collection(firestore, 'users'), where('status', '==', 'suspended'), limit(500))
  );
  return snap.docs.map((d) => {
    const data = d.data() as Partial<UserAccount> & { updatedAt?: unknown };
    const roleRaw = String(data.role || 'member').toLowerCase();
    const role: 'member' | 'admin' | 'owner' =
      roleRaw === 'owner' ? 'owner' : roleRaw === 'admin' ? 'admin' : 'member';
    return {
      uid: String(data.uid || d.id),
      email: String(data.email || ''),
      displayName: String(data.displayName || 'Member'),
      role,
      status: 'suspended' as const,
      updatedAt: toIsoDateString(data.updatedAt),
    };
  });
}

export async function adminSyncSuspendedUsersToSupabase(): Promise<SuspendedUsersSyncResult> {
  const suspended = await listSuspendedUsersForArchive();
  return syncSuspendedUsersToSupabase(suspended);
}

export async function adminSetUserAccountStatus(
  uid: string,
  status: 'active' | 'suspended'
): Promise<{ status: 'active' | 'suspended'; supabaseSync?: SuspendedUsersSyncResult }> {
  const firestore = requireDb();
  try {
    await updateDoc(doc(firestore, 'users', uid), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }

  let supabaseSync: SuspendedUsersSyncResult | undefined;
  try {
    supabaseSync = await adminSyncSuspendedUsersToSupabase();
  } catch (syncErr) {
    supabaseSync = {
      ok: false,
      synced: false,
      count: 0,
      error: syncErr instanceof Error ? syncErr.message : 'Supabase sync failed.',
    };
  }
  return { status, supabaseSync };
}

export async function adminUpsertCategory(params: {
  id?: string;
  name: string;
  description: string;
  sortOrder: number;
}): Promise<void> {
  const firestore = requireDb();
  const id = params.id || makeId('cat');
  const slug = params.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'category';
  try {
    if (!params.id) {
      await setDoc(doc(firestore, 'skillCategories', id), {
        id,
        name: clampStr(params.name, 60),
        slug,
        description: clampStr(params.description, 240),
        sortOrder: Math.max(0, Math.min(1000, Math.round(params.sortOrder))),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(firestore, 'skillCategories', id), {
        name: clampStr(params.name, 60),
        slug,
        description: clampStr(params.description, 240),
        sortOrder: Math.max(0, Math.min(1000, Math.round(params.sortOrder))),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, params.id ? OperationType.UPDATE : OperationType.CREATE, `skillCategories/${id}`);
  }
}

export async function adminDeleteCategory(categoryId: string): Promise<void> {
  const firestore = requireDb();
  try {
    await deleteDoc(doc(firestore, 'skillCategories', categoryId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `skillCategories/${categoryId}`);
  }
}

export async function adminResolveReport(reportId: string, status: 'resolved' | 'dismissed'): Promise<void> {
  const firestore = requireDb();
  try {
    await updateDoc(doc(firestore, 'reports', reportId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `reports/${reportId}`);
  }
}

export async function adminExecuteCommandViaFirestore(
  rawCommand: string,
  actor: { uid: string; email: string }
): Promise<{
  ok: boolean;
  action: string;
  message: string;
  count?: number;
  users?: Array<{
    uid: string;
    email: string;
    displayName: string;
    username: string;
    role: string;
    status: string;
    balance: number;
  }>;
  table?: {
    headers: string[];
    rows: string[][];
  };
  lines?: string[];
  refreshScopes?: Array<'users' | 'courses' | 'skills' | 'reports' | 'categories' | 'audit' | 'wallet'>;
  targetUid?: string;
  targetLabel?: string;
  amount?: number;
  beforeBalance?: number;
  afterBalance?: number;
  auditId?: string;
}> {
  const firestore = requireDb();
  const actorEmail = (actor.email || '').toLowerCase();
  const isOwnerActor = actorEmail === OWNER_EMAIL;
  if (!isOwnerActor) {
    const adminSnap = await getDoc(doc(firestore, 'admins', actor.uid));
    if (!adminSnap.exists()) {
      throw new Error('Forbidden: Administrator privileges required.');
    }
  }

  const trimmed = rawCommand.trim();
  if (!trimmed) {
    throw new Error(`Empty command. Run /help to inspect all ${ADMIN_COMMAND_REFERENCE.length} admin console commands.`);
  }

  const tokens = tokenizeAdminCommand(trimmed);
  const rawHead = (tokens[0] || '').toLowerCase();
  const cmd = rawHead.startsWith('/') ? rawHead.slice(1) : rawHead;
  const args = tokens.slice(1);
  const cleanToken = (t: string | undefined) => (t || '').replace(/^[#@]+/, '').trim();
  const parseWholeInt = (val: string | undefined, min: number, max: number, label: string): number => {
    const clean = (val || '').replace(/^#/, '').trim();
    if (!/^\d+$/.test(clean)) {
      throw new Error(`Invalid ${label}: must be a whole integer between ${min} and ${max}.`);
    }
    const n = Number(clean);
    if (!Number.isSafeInteger(n) || n < min || n > max) {
      throw new Error(`Invalid ${label}: must be between ${min} and ${max}.`);
    }
    return n;
  };

  class CommandValidationError extends Error {}

  const writeAuditLog = async (params: {
    targetUserId?: string;
    targetLabel: string;
    amount?: number;
    beforeBalance?: number;
    afterBalance?: number;
    reason: string;
  }): Promise<string> => {
    const auditId = makeId('audit');
    await setDoc(doc(firestore, 'adminAuditLogs', auditId), {
      id: auditId,
      adminId: actor.uid,
      adminEmail: (actorEmail || 'admin').slice(0, 256),
      command: trimmed.slice(0, 240),
      targetUserId: (params.targetUserId || '').slice(0, 128),
      targetLabel: params.targetLabel.slice(0, 160),
      amount: Math.round(params.amount ?? 0),
      beforeBalance: Math.round(params.beforeBalance ?? 0),
      afterBalance: Math.round(params.afterBalance ?? 0),
      reason: params.reason.slice(0, 300),
      createdAt: serverTimestamp(),
    });
    return auditId;
  };

  const loadDirectory = async () => {
    const [uSnap, pSnap, wSnap, aSnap] = await Promise.all([
      getDocs(query(collection(firestore, 'users'), limit(200))),
      getDocs(query(collection(firestore, 'publicProfiles'), limit(200))),
      getDocs(query(collection(firestore, 'wallets'), limit(200))),
      getDocs(query(collection(firestore, 'admins'), limit(200))),
    ]);
    const usersList: Record<string, unknown>[] = uSnap.docs.map((d) => ({
      _id: d.id,
      ...(d.data() as Record<string, unknown>),
    }));
    const profileByUid = new Map<string, Record<string, unknown>>();
    for (const d of pSnap.docs) {
      const data = d.data() as Record<string, unknown>;
      profileByUid.set(String(data.uid || d.id), data);
    }
    const walletByUid = new Map<string, Record<string, unknown>>();
    for (const d of wSnap.docs) {
      const data = d.data() as Record<string, unknown>;
      walletByUid.set(String(data.userId || d.id), data);
    }
    const adminIds = new Set<string>(aSnap.docs.map((d) => d.id));
    return { usersList, profileByUid, walletByUid, adminIds };
  };

  const resolveEffectiveRole = (u: Record<string, unknown> | null, uid: string, adminIds: Set<string>): string => {
    const email = String(u?.email || '').toLowerCase();
    if (email === OWNER_EMAIL) return 'owner';
    if (adminIds.has(uid) || String(u?.role || '').toLowerCase() === 'admin') return 'admin';
    return 'member';
  };

  const resolveUserTarget = async (rawTarget: string | undefined) => {
    const key = cleanToken(rawTarget);
    if (!key) {
      throw new CommandValidationError('Target user required (#me, UID, email, or username).');
    }
    const { usersList, profileByUid, walletByUid, adminIds } = await loadDirectory();
    if (key.toLowerCase() === 'me') {
      const u = usersList.find((row) => String(row.uid || row._id) === actor.uid);
      return {
        uid: actor.uid,
        label: String(u?.email || actorEmail || actor.uid),
        userDoc: u || null,
        profileDoc: profileByUid.get(actor.uid) || null,
        walletDoc: walletByUid.get(actor.uid) || null,
        adminIds,
      };
    }
    const needle = key.toLowerCase();
    const matches = usersList.filter((u) => {
      const uid = String(u.uid || u._id);
      const prof = profileByUid.get(uid);
      const email = String(u.email || '').toLowerCase();
      const username = String(prof?.username || '').toLowerCase();
      return uid.toLowerCase() === needle || email === needle || username === needle;
    });
    if (matches.length === 0) {
      throw new CommandValidationError(`Target user "#${key}" was not found. Run /list to inspect UIDs, usernames, or emails.`);
    }
    if (matches.length > 1) {
      throw new CommandValidationError(`Target "#${key}" matched multiple users. Specify exact UID or email.`);
    }
    const uid = String(matches[0].uid || matches[0]._id);
    return {
      uid,
      label: String(matches[0].email || matches[0].displayName || uid),
      userDoc: matches[0],
      profileDoc: profileByUid.get(uid) || null,
      walletDoc: walletByUid.get(uid) || null,
      adminIds,
    };
  };

  const adjustCoins = async (targetUid: string, targetLabel: string, signedDelta: number, reasonText: string) => {
    const walletRef = doc(firestore, 'wallets', targetUid);
    const txId = makeId('admintx');
    const auditId = makeId('audit');

    const res = await runTransaction(firestore, async (tx) => {
      const walletSnap = await tx.get(walletRef);
      const current = walletSnap.exists() ? (walletSnap.data() as Wallet) : null;
      const beforeBalance = Number(current?.balance ?? 0);
      const totalEarned = Number(current?.totalEarned ?? 0);
      const totalSpent = Number(current?.totalSpent ?? 0);
      const afterBalance = beforeBalance + signedDelta;

      if (afterBalance < 0) {
        throw new CommandValidationError(
          `Insufficient balance: ${targetLabel} currently has ${beforeBalance} SkillCoins, cannot remove ${Math.abs(signedDelta)}.`
        );
      }

      const nextWallet = {
        userId: targetUid,
        balance: afterBalance,
        totalEarned: signedDelta > 0 ? totalEarned + signedDelta : totalEarned,
        totalSpent: signedDelta < 0 ? totalSpent + Math.abs(signedDelta) : totalSpent,
        lastActionRef: `admin_${auditId}`,
        updatedAt: serverTimestamp(),
      };

      if (walletSnap.exists()) {
        tx.update(walletRef, nextWallet);
      } else {
        tx.set(walletRef, nextWallet);
      }

      if (signedDelta !== 0) {
        tx.set(doc(firestore, 'coinTransactions', txId), {
          id: txId,
          userId: targetUid,
          type: signedDelta > 0 ? 'admin_grant' : 'admin_deduct',
          amount: signedDelta,
          balanceAfter: afterBalance,
          reason: reasonText.slice(0, 240),
          relatedId: auditId,
          actorId: actor.uid,
          createdAt: serverTimestamp(),
        });
      }

      tx.set(doc(firestore, 'adminAuditLogs', auditId), {
        id: auditId,
        adminId: actor.uid,
        adminEmail: (actorEmail || 'admin').slice(0, 256),
        command: trimmed.slice(0, 240),
        targetUserId: targetUid,
        targetLabel: targetLabel.slice(0, 160),
        amount: Math.abs(signedDelta),
        beforeBalance,
        afterBalance,
        reason: reasonText.slice(0, 300),
        createdAt: serverTimestamp(),
      });

      return { beforeBalance, afterBalance };
    });

    return { ...res, auditId };
  };

  try {
    // 1. /help
    if (cmd === 'help' || cmd === '?') {
      const catFilter = args.join(' ').trim().toLowerCase();
      const filtered = ADMIN_COMMAND_REFERENCE.filter(
        (c) =>
          (isOwnerActor || !c.ownerOnly) &&
          (!catFilter ||
            c.category.toLowerCase().includes(catFilter) ||
            c.command.toLowerCase().includes(catFilter))
      );
      return {
        ok: true,
        action: 'help',
        message: `Showing ${filtered.length} SkillSwap ${isOwnerActor ? 'Owner' : 'Admin'} Console command(s):`,
        lines: filtered.map((c) => `${c.usage}${c.ownerOnly ? ' [OWNER]' : ''} — ${c.description}`),
      };
    }

    // 2. /list
    if (cmd === 'list') {
      if (args.length > 1) throw new CommandValidationError('Usage: /List [optional-filter]');
      const { usersList, profileByUid, walletByUid, adminIds } = await loadDirectory();
      const filter = cleanToken(args[0]).toLowerCase();
      const combined = usersList
        .map((u) => {
          const uid = String(u.uid || u._id);
          const prof = profileByUid.get(uid);
          const wal = walletByUid.get(uid);
          return {
            uid,
            email: String(u.email || ''),
            displayName: String(u.displayName || prof?.displayName || 'Member'),
            username: String(prof?.username || ''),
            role: resolveEffectiveRole(u, uid, adminIds),
            status: String(u.status || 'active'),
            balance: Number(wal?.balance ?? 0),
          };
        })
        .filter((row) => {
          if (!filter) return true;
          return (
            row.uid.toLowerCase().includes(filter) ||
            row.email.toLowerCase().includes(filter) ||
            row.username.toLowerCase().includes(filter) ||
            row.displayName.toLowerCase().includes(filter) ||
            row.role.toLowerCase() === filter ||
            row.status.toLowerCase() === filter
          );
        });
      return {
        ok: true,
        action: 'list',
        count: combined.length,
        users: combined,
        message: `Listed ${combined.length} user(s).`,
      };
    }

    // 3. /user <target>
    if (cmd === 'user') {
      if (args.length !== 1) throw new CommandValidationError('Usage: /user <target>');
      const target = await resolveUserTarget(args[0]);
      const streakSnap = await getDoc(doc(firestore, 'streaks', target.uid));
      const st = streakSnap.exists() ? (streakSnap.data() as StreakRecord) : null;
      const effectiveRole = resolveEffectiveRole(target.userDoc, target.uid, target.adminIds);
      return {
        ok: true,
        action: 'user',
        message: `Account summary for ${target.label}:`,
        lines: [
          `UID: ${target.uid}`,
          `Email: ${String(target.userDoc?.email || target.label)}`,
          `Display Name: ${String(target.userDoc?.displayName || target.profileDoc?.displayName || 'Member')}`,
          `Username: @${String(target.profileDoc?.username || 'n/a')}`,
          `Rank / Role: ${effectiveRole} · Status: ${String(target.userDoc?.status || 'active')}`,
          `Wallet: ${Number(target.walletDoc?.balance ?? 0)} SC (Earned: ${Number(target.walletDoc?.totalEarned ?? 0)} · Spent: ${Number(target.walletDoc?.totalSpent ?? 0)})`,
          `Standing: ${String(target.profileDoc?.league || 'Bronze')} League · ${Number(target.profileDoc?.xp ?? 0)} XP`,
          `Streak: ${st?.currentStreak ?? 0}d current (Longest: ${st?.longestStreak ?? 0}d · Last: ${st?.lastClaimDate || 'never'})`,
        ],
      };
    }

    // 4 & 5. /ban & /unban
    if (cmd === 'ban' || cmd === 'suspend' || cmd === 'unban' || cmd === 'restore') {
      if (args.length !== 1) throw new CommandValidationError(`Usage: /${cmd} <target>`);
      const target = await resolveUserTarget(args[0]);
      const targetEmail = String(target.userDoc?.email || '').toLowerCase();
      const nextStatus: 'active' | 'suspended' = cmd === 'ban' || cmd === 'suspend' ? 'suspended' : 'active';
      if (nextStatus === 'suspended' && (target.uid === actor.uid || targetEmail === OWNER_EMAIL)) {
        throw new CommandValidationError('Safety guard: cannot suspend the Owner or active admin account.');
      }
      await updateDoc(doc(firestore, 'users', target.uid), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      const auditId = await writeAuditLog({
        targetUserId: target.uid,
        targetLabel: target.label,
        reason: `Account status changed to ${nextStatus} via Admin Console`,
      });
      let supabaseSyncNote = '';
      try {
        const syncRes = await adminSyncSuspendedUsersToSupabase();
        if (syncRes.synced) {
          supabaseSyncNote = ` · Supabase suspended list updated (${syncRes.count})`;
        } else if (syncRes.error) {
          supabaseSyncNote = ` · Supabase sync warning: ${syncRes.error}`;
        }
      } catch (syncErr) {
        supabaseSyncNote = ` · Supabase sync warning: ${syncErr instanceof Error ? syncErr.message : 'failed'}`;
      }
      return {
        ok: true,
        action: cmd,
        auditId,
        refreshScopes: ['users', 'audit'],
        message: `User ${target.label} is now ${nextStatus}.${supabaseSyncNote}`,
      };
    }

    // 6. /rename <target> <newName>
    if (cmd === 'rename') {
      if (args.length < 2) throw new CommandValidationError('Usage: /rename <target> <newName>');
      const target = await resolveUserTarget(args[0]);
      const targetEmail = String(target.userDoc?.email || '').toLowerCase();
      if (!isOwnerActor && targetEmail === OWNER_EMAIL) {
        throw new CommandValidationError('Safety guard: Owner account cannot be renamed.');
      }
      const newName = clampStr(args.slice(1).join(' '), 80);
      if (!newName) throw new CommandValidationError('New display name cannot be empty.');
      const batch = writeBatch(firestore);
      batch.update(doc(firestore, 'users', target.uid), { displayName: newName, updatedAt: serverTimestamp() });
      batch.update(doc(firestore, 'publicProfiles', target.uid), { displayName: newName, updatedAt: serverTimestamp() });
      await batch.commit();
      const auditId = await writeAuditLog({
        targetUserId: target.uid,
        targetLabel: target.label,
        reason: `Renamed user to "${newName}"`,
      });
      return {
        ok: true,
        action: 'rename',
        auditId,
        refreshScopes: ['users', 'audit'],
        message: `Renamed ${target.label} to "${newName}".`,
      };
    }

    // 7 & 8. /setxp & /addxp
    if (cmd === 'setxp' || cmd === 'addxp') {
      if (args.length !== 2) throw new CommandValidationError(`Usage: /${cmd} <target> <amount>`);
      const target = await resolveUserTarget(args[0]);
      const val = parseWholeInt(args[1], cmd === 'addxp' ? 1 : 0, cmd === 'addxp' ? 100000 : 1000000, 'XP');
      const currentXp = Number(target.profileDoc?.xp ?? 0);
      const nextXp = cmd === 'addxp' ? currentXp + val : val;
      await updateDoc(doc(firestore, 'publicProfiles', target.uid), {
        xp: nextXp,
        updatedAt: serverTimestamp(),
      });
      const auditId = await writeAuditLog({
        targetUserId: target.uid,
        targetLabel: target.label,
        amount: val,
        beforeBalance: currentXp,
        afterBalance: nextXp,
        reason: `Updated XP: ${currentXp} -> ${nextXp}`,
      });
      return {
        ok: true,
        action: cmd,
        auditId,
        refreshScopes: ['users', 'audit'],
        message: `Updated XP for ${target.label}: ${currentXp} -> ${nextXp} XP.`,
      };
    }

    // 9. /setleague <target> <tier>
    if (cmd === 'setleague') {
      if (args.length !== 2) throw new CommandValidationError('Usage: /setleague <target> <Bronze|Silver|Gold|Atelier>');
      const target = await resolveUserTarget(args[0]);
      const leagueMap: Record<string, 'Bronze' | 'Silver' | 'Gold' | 'Atelier'> = {
        bronze: 'Bronze',
        silver: 'Silver',
        gold: 'Gold',
        atelier: 'Atelier',
      };
      const nextLeague = leagueMap[args[1].toLowerCase()];
      if (!nextLeague) throw new CommandValidationError('League must be Bronze, Silver, Gold, or Atelier.');
      await updateDoc(doc(firestore, 'publicProfiles', target.uid), {
        league: nextLeague,
        updatedAt: serverTimestamp(),
      });
      const auditId = await writeAuditLog({
        targetUserId: target.uid,
        targetLabel: target.label,
        reason: `League changed to ${nextLeague}`,
      });
      return {
        ok: true,
        action: 'setleague',
        auditId,
        refreshScopes: ['users', 'audit'],
        message: `Set ${target.label} league standing to ${nextLeague}.`,
      };
    }

    // 9b. /giveani <target> <0-13|id> (alias: /giveanimation)
    if (cmd === 'giveani' || cmd === 'giveanimation') {
      const formattedList = PROFILE_ANIMATIONS.slice(1)
        .map((a, idx) => `${idx + 1}: ${a.name} (${a.id})`)
        .join('\n');

      if (args.length === 0 || args[0].toLowerCase() === 'list') {
        return {
          ok: true,
          action: 'giveani_list',
          refreshScopes: [],
          message: `Usage: /giveani <email|uid|@username|#me> <0-${PROFILE_ANIMATIONS.length - 1}>\n0: None\n${formattedList}`,
        };
      }
      if (args.length !== 2) {
        throw new CommandValidationError(
          `Usage: /giveani <email|uid|@username|#me> <0-${PROFILE_ANIMATIONS.length - 1}>\n0: None\n${formattedList}`
        );
      }
      const target = await resolveUserTarget(args[0]);
      const rawSpec = args[1].trim().toLowerCase();
      let chosen = /^\d+$/.test(rawSpec)
        ? PROFILE_ANIMATIONS[Number(rawSpec)]
        : PROFILE_ANIMATIONS.find((a) => a.id === rawSpec);
      if (!chosen) {
        throw new CommandValidationError(
          `Invalid animation "${args[1]}". Pick 0–${PROFILE_ANIMATIONS.length - 1} or an ID:\n0: None\n${formattedList}`
        );
      }
      await updateDoc(doc(firestore, 'publicProfiles', target.uid), {
        profileAnimation: chosen.id,
        updatedAt: serverTimestamp(),
      });
      try {
        const portfolioRef = doc(firestore, 'publicPortfolios', target.uid);
        const pSnap = await getDoc(portfolioRef);
        if (pSnap.exists()) {
          await updateDoc(portfolioRef, {
            profileAnimation: chosen.id,
            updatedAt: serverTimestamp(),
          });
        }
      } catch {
        // Ignore optional portfolio sync failure
      }
      const auditId = await writeAuditLog({
        targetUserId: target.uid,
        targetLabel: target.label,
        reason: `Granted profile animation: ${chosen.name} (${chosen.id})`,
      });
      return {
        ok: true,
        action: 'giveani',
        auditId,
        refreshScopes: ['users', 'audit'],
        message:
          chosen.id === 'none'
            ? `Cleared profile animation for ${target.label}.`
            : `Equipped "${chosen.name}" (${chosen.id}) on ${target.label}.`,
      };
    }

    // 10. /setrole <target> <member|admin> (Owner only, hidden from Admins)
    if (cmd === 'setrole') {
      if (!isOwnerActor) {
        const visibleCount = ADMIN_COMMAND_REFERENCE.filter((c) => !c.ownerOnly).length;
        throw new CommandValidationError(`Unknown command "${tokens[0]}". Run /help to see all ${visibleCount} commands.`);
      }
      if (args.length !== 2) throw new CommandValidationError('Usage: /setrole <target> <member|admin>');
      const target = await resolveUserTarget(args[0]);
      const targetEmail = String(target.userDoc?.email || '').toLowerCase();
      if (targetEmail === OWNER_EMAIL) {
        throw new CommandValidationError('Safety guard: Owner rank cannot be downgraded via /setrole.');
      }
      const role = args[1].toLowerCase();
      if (role !== 'member' && role !== 'admin') {
        throw new CommandValidationError('Role must be "member" or "admin".');
      }
      if (role === 'admin') {
        const auditId = makeId('audit');
        const batch = writeBatch(firestore);
        batch.set(doc(firestore, 'admins', target.uid), {
          uid: target.uid,
          email: (targetEmail || target.label).slice(0, 256),
          grantedBy: actor.uid,
          createdAt: serverTimestamp(),
        });
        batch.update(doc(firestore, 'users', target.uid), {
          role: 'admin',
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(firestore, 'adminAuditLogs', auditId), {
          id: auditId,
          adminId: actor.uid,
          adminEmail: (actorEmail || 'owner').slice(0, 256),
          command: trimmed.slice(0, 240),
          targetUserId: target.uid,
          targetLabel: target.label.slice(0, 160),
          amount: 0,
          beforeBalance: 0,
          afterBalance: 1,
          reason: `Updated account role to admin via /setrole`,
          createdAt: serverTimestamp(),
        });
        await batch.commit();
        return {
          ok: true,
          action: 'setrole',
          targetUid: target.uid,
          targetLabel: target.label,
          auditId,
          refreshScopes: ['users', 'audit'],
          message: `Updated ${target.label} rank to admin.`,
        };
      }
      await deleteDoc(doc(firestore, 'admins', target.uid));
      const auditId = makeId('audit');
      const batch = writeBatch(firestore);
      batch.update(doc(firestore, 'users', target.uid), {
        role: 'member',
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(firestore, 'adminAuditLogs', auditId), {
        id: auditId,
        adminId: actor.uid,
        adminEmail: (actorEmail || 'owner').slice(0, 256),
        command: trimmed.slice(0, 240),
        targetUserId: target.uid,
        targetLabel: target.label.slice(0, 160),
        amount: 0,
        beforeBalance: 1,
        afterBalance: 0,
        reason: `Updated account role to member via /setrole`,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      return {
        ok: true,
        action: 'setrole',
        targetUid: target.uid,
        targetLabel: target.label,
        auditId,
        refreshScopes: ['users', 'audit'],
        message: `Updated ${target.label} rank to member.`,
      };
    }

    // 10b. /rankup <target> (Owner only, hidden from Admins)
    if (cmd === 'rankup') {
      if (!isOwnerActor) {
        const visibleCount = ADMIN_COMMAND_REFERENCE.filter((c) => !c.ownerOnly).length;
        throw new CommandValidationError(`Unknown command "${tokens[0]}". Run /help to see all ${visibleCount} commands.`);
      }
      if (args.length !== 1) throw new CommandValidationError('Usage: /rankup <target>');
      const target = await resolveUserTarget(args[0]);
      const targetEmail = String(target.userDoc?.email || '').toLowerCase();
      if (targetEmail === OWNER_EMAIL) {
        return {
          ok: true,
          action: 'rankup',
          targetUid: target.uid,
          targetLabel: target.label,
          message: `${target.label} already holds Owner rank (highest privileges).`,
        };
      }
      const auditId = makeId('audit');
      const batch = writeBatch(firestore);
      batch.set(doc(firestore, 'admins', target.uid), {
        uid: target.uid,
        email: (targetEmail || target.label).slice(0, 256),
        grantedBy: actor.uid,
        createdAt: serverTimestamp(),
      });
      batch.update(doc(firestore, 'users', target.uid), {
        role: 'admin',
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(firestore, 'adminAuditLogs', auditId), {
        id: auditId,
        adminId: actor.uid,
        adminEmail: (actorEmail || 'owner').slice(0, 256),
        command: trimmed.slice(0, 240),
        targetUserId: target.uid,
        targetLabel: target.label.slice(0, 160),
        amount: 0,
        beforeBalance: 0,
        afterBalance: 1,
        reason: `Promoted ${target.label} to Admin rank via /rankup`,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      return {
        ok: true,
        action: 'rankup',
        targetUid: target.uid,
        targetLabel: target.label,
        auditId,
        refreshScopes: ['users', 'audit'],
        message: `Promoted ${target.label} to Admin rank.`,
      };
    }

    // 10c. /rankdown <target> (Owner only, hidden from Admins)
    if (cmd === 'rankdown') {
      if (!isOwnerActor) {
        const visibleCount = ADMIN_COMMAND_REFERENCE.filter((c) => !c.ownerOnly).length;
        throw new CommandValidationError(`Unknown command "${tokens[0]}". Run /help to see all ${visibleCount} commands.`);
      }
      if (args.length !== 1) throw new CommandValidationError('Usage: /rankdown <target>');
      const target = await resolveUserTarget(args[0]);
      const targetEmail = String(target.userDoc?.email || '').toLowerCase();
      if (target.uid === actor.uid || targetEmail === OWNER_EMAIL) {
        throw new CommandValidationError('Safety guard: Owner rank cannot be removed.');
      }
      const isCurrentlyAdmin =
        target.adminIds.has(target.uid) || String(target.userDoc?.role || '').toLowerCase() === 'admin';
      if (!isCurrentlyAdmin) {
        throw new CommandValidationError(`${target.label} is already a regular member.`);
      }
      await deleteDoc(doc(firestore, 'admins', target.uid));
      const auditId = makeId('audit');
      const batch = writeBatch(firestore);
      batch.update(doc(firestore, 'users', target.uid), {
        role: 'member',
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(firestore, 'adminAuditLogs', auditId), {
        id: auditId,
        adminId: actor.uid,
        adminEmail: (actorEmail || 'owner').slice(0, 256),
        command: trimmed.slice(0, 240),
        targetUserId: target.uid,
        targetLabel: target.label.slice(0, 160),
        amount: 0,
        beforeBalance: 1,
        afterBalance: 0,
        reason: `Removed Admin rank from ${target.label} via /rankdown`,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      return {
        ok: true,
        action: 'rankdown',
        targetUid: target.uid,
        targetLabel: target.label,
        auditId,
        refreshScopes: ['users', 'audit'],
        message: `Removed Admin rank from ${target.label} (now member).`,
      };
    }

    // 11, 12, 13. /givem, /takem, /mint
    if (cmd === 'givem' || cmd === 'give' || cmd === 'takem' || cmd === 'take' || cmd === 'mint') {
      const isMint = cmd === 'mint';
      if (isMint && args.length !== 1) throw new CommandValidationError('Usage: /mint <amount>');
      if (!isMint && args.length !== 2) throw new CommandValidationError(`Usage: /${cmd} #user #amount (or #me)`);
      const amount = parseWholeInt(isMint ? args[0] : args[1], 1, 100000, 'SkillCoins amount');
      const target = await resolveUserTarget(isMint ? 'me' : args[0]);
      const targetEmail = String(target.userDoc?.email || '').toLowerCase();
      const isGive = isMint || cmd === 'givem' || cmd === 'give';
      if (!isGive && !isOwnerActor && targetEmail === OWNER_EMAIL) {
        throw new CommandValidationError('Safety guard: cannot deduct SkillCoins from the Owner account.');
      }
      const delta = isGive ? amount : -amount;
      const mut = await adjustCoins(
        target.uid,
        target.label,
        delta,
        `${isGive ? 'Granted' : 'Removed'} ${amount} SkillCoins via Admin Console`
      );
      return {
        ok: true,
        action: isGive ? 'givem' : 'takem',
        targetUid: target.uid,
        targetLabel: target.label,
        amount,
        beforeBalance: mut.beforeBalance,
        afterBalance: mut.afterBalance,
        auditId: mut.auditId,
        refreshScopes: ['users', 'audit', 'wallet'],
        message: `${isGive ? 'Granted' : 'Removed'} ${amount} SkillCoin(s) ${isGive ? 'to' : 'from'} ${target.label}. Balance: ${mut.beforeBalance} -> ${mut.afterBalance}.`,
      };
    }

    // 14 & 15. /setcoins & /resetwallet
    if (cmd === 'setcoins' || cmd === 'resetwallet') {
      if (cmd === 'setcoins' && args.length !== 2) throw new CommandValidationError('Usage: /setcoins <target> <amount>');
      if (cmd === 'resetwallet' && args.length !== 1) throw new CommandValidationError('Usage: /resetwallet <target>');
      const target = await resolveUserTarget(args[0]);
      const targetEmail = String(target.userDoc?.email || '').toLowerCase();
      if (!isOwnerActor && targetEmail === OWNER_EMAIL) {
        throw new CommandValidationError('Safety guard: Owner wallet balance cannot be modified.');
      }
      const desired = cmd === 'resetwallet' ? 0 : parseWholeInt(args[1], 0, 100000, 'target balance');
      const before = Number(target.walletDoc?.balance ?? 0);
      const delta = desired - before;
      if (Math.abs(delta) > 100000) {
        throw new CommandValidationError('Single balance adjustment cannot exceed 100,000 SkillCoins.');
      }
      const mut = await adjustCoins(target.uid, target.label, delta, `Admin set wallet balance: ${before} -> ${desired}`);
      return {
        ok: true,
        action: cmd,
        targetUid: target.uid,
        targetLabel: target.label,
        amount: Math.abs(delta),
        beforeBalance: mut.beforeBalance,
        afterBalance: mut.afterBalance,
        auditId: mut.auditId,
        refreshScopes: ['users', 'audit', 'wallet'],
        message: `Set ${target.label} wallet balance to ${mut.afterBalance} SC (was ${mut.beforeBalance} SC).`,
      };
    }

    // 16. /giveall <amount>
    if (cmd === 'giveall') {
      if (args.length !== 1) throw new CommandValidationError('Usage: /giveall <amount>');
      const amount = parseWholeInt(args[0], 1, 1000, 'broadcast amount');
      const { usersList } = await loadDirectory();
      const activeUsers = usersList.filter((u) => String(u.status || 'active') === 'active').slice(0, 100);
      let updatedCount = 0;
      for (const u of activeUsers) {
        const uid = String(u.uid || u._id);
        const label = String(u.email || u.displayName || uid);
        await adjustCoins(uid, label, amount, `Global admin grant (+${amount} SC) via /giveall`);
        updatedCount += 1;
      }
      return {
        ok: true,
        action: 'giveall',
        refreshScopes: ['users', 'audit', 'wallet'],
        message: `Granted +${amount} SkillCoin(s) to ${updatedCount} active member(s).`,
      };
    }

    // 17. /tx <target> [limit]
    if (cmd === 'tx') {
      if (args.length < 1 || args.length > 2) throw new CommandValidationError('Usage: /tx <target> [limit]');
      const target = await resolveUserTarget(args[0]);
      const maxRows = args[1] ? parseWholeInt(args[1], 1, 50, 'limit') : 15;
      const txSnap = await getDocs(
        query(collection(firestore, 'coinTransactions'), where('userId', '==', target.uid), orderBy('createdAt', 'desc'), limit(maxRows))
      );
      const txs = txSnap.docs.map((d) => d.data() as CoinTransaction);
      return {
        ok: true,
        action: 'tx',
        count: txs.length,
        message: `Loaded ${txs.length} transaction(s) for ${target.label}.`,
        table: {
          headers: ['Type', 'Delta', 'After', 'Reason'],
          rows: txs.map((t) => [t.type, `${t.amount > 0 ? '+' : ''}${t.amount} SC`, `${t.balanceAfter} SC`, t.reason]),
        },
      };
    }

    // 18, 19, 20. /streak, /setstreak, /resetstreak
    if (cmd === 'streak' || cmd === 'setstreak' || cmd === 'resetstreak') {
      const target = await resolveUserTarget(args[0]);
      const streakRef = doc(firestore, 'streaks', target.uid);
      const snap = await getDoc(streakRef);
      const existing = snap.exists()
        ? (snap.data() as StreakRecord)
        : { userId: target.uid, currentStreak: 0, longestStreak: 0, lastClaimDate: '', claimHistory: [], updatedAt: null };

      if (cmd === 'streak') {
        return {
          ok: true,
          action: 'streak',
          message: `Streak stats for ${target.label}:`,
          lines: [
            `Current Streak: ${existing.currentStreak} day(s)`,
            `Longest Streak: ${existing.longestStreak} day(s)`,
            `Last UTC Claim Date: ${existing.lastClaimDate || 'None yet'}`,
            `Recorded Days: ${(existing.claimHistory || []).slice(0, 7).join(', ') || 'None'}`,
          ],
        };
      }

      if (!snap.exists()) {
        throw new CommandValidationError(
          `No streak document exists yet for ${target.label}. Have them sign in once to initialize their streak record.`
        );
      }
      const nextDays = cmd === 'resetstreak' ? 0 : parseWholeInt(args[1], 0, 3650, 'streak days');
      const longest = cmd === 'resetstreak' ? existing.longestStreak : Math.max(existing.longestStreak || 0, nextDays);
      await updateDoc(streakRef, {
        currentStreak: nextDays,
        longestStreak: longest,
        ...(cmd === 'resetstreak' ? { lastClaimDate: '' } : {}),
        updatedAt: serverTimestamp(),
      });
      const auditId = await writeAuditLog({
        targetUserId: target.uid,
        targetLabel: target.label,
        amount: nextDays,
        beforeBalance: existing.currentStreak,
        afterBalance: nextDays,
        reason: `Admin set streak to ${nextDays} day(s)`,
      });
      return {
        ok: true,
        action: cmd,
        auditId,
        refreshScopes: ['audit'],
        message: `Updated streak for ${target.label}: ${existing.currentStreak} -> ${nextDays} day(s).`,
      };
    }

    // 21..26. Courses commands
    if (cmd === 'courses') {
      const all = await adminListAllCourses();
      const filter = args.join(' ').trim().toLowerCase();
      const filtered = all.filter(
        (c) =>
          !filter ||
          c.status.toLowerCase() === filter ||
          c.title.toLowerCase().includes(filter) ||
          c.creatorName.toLowerCase().includes(filter) ||
          c.id.toLowerCase().includes(filter)
      );
      return {
        ok: true,
        action: 'courses',
        count: filtered.length,
        message: `Found ${filtered.length} course(s).`,
        table: {
          headers: ['ID', 'Title', 'Creator', 'Status', 'Price', 'Views/Enr'],
          rows: filtered.map((c) => [
            c.id,
            c.title.slice(0, 36),
            c.creatorName,
            c.status,
            c.price === 0 ? 'Free' : `${c.price} SC`,
            `${c.uniqueViewsCount}/${c.enrollmentsCount}`,
          ]),
        },
      };
    }

    if (cmd === 'approvecourse' || cmd === 'rejectcourse' || cmd === 'denycourse' || cmd === 'suspendcourse') {
      if (args.length !== 1) throw new CommandValidationError(`Usage: /${cmd} <courseId>`);
      const courseId = cleanToken(args[0]);
      const nextStatus: CourseStatus =
        cmd === 'approvecourse' ? 'approved' : cmd === 'suspendcourse' ? 'suspended' : 'rejected';
      const approverLabel = actor.email && actor.email.toLowerCase() === OWNER_EMAIL
        ? `Owner (${OWNER_EMAIL})`
        : `Admin (${actor.email || actor.uid})`;
      await adminSetCourseStatus(courseId, nextStatus, approverLabel);
      const auditId = await writeAuditLog({
        targetLabel: `course:${courseId}`,
        reason: `Course status updated to ${nextStatus}`,
      });
      return {
        ok: true,
        action: cmd,
        auditId,
        refreshScopes: ['courses', 'audit'],
        message: `Course "${courseId}" marked as ${nextStatus}.`,
      };
    }

    if (cmd === 'approvechange' || cmd === 'rejectchange') {
      if (args.length < 1) throw new CommandValidationError(`Usage: /${cmd} <courseId>`);
      const courseId = cleanToken(args[0]);
      const note = args.slice(1).join(' ').trim();
      const decision = cmd === 'approvechange' ? 'approved' : 'rejected';
      const approverLabel = actor.email && actor.email.toLowerCase() === OWNER_EMAIL
        ? `Owner (${OWNER_EMAIL})`
        : `Admin (${actor.email || actor.uid})`;
      await adminReviewCourseChangeRequest(courseId, decision, note, approverLabel);
      const auditId = await writeAuditLog({
        targetLabel: `course:${courseId}`,
        reason: `Course change request ${decision}${note ? `: ${note}` : ''}`,
      });
      return {
        ok: true,
        action: cmd,
        auditId,
        refreshScopes: ['courses', 'audit'],
        message:
          decision === 'approved'
            ? `Approved and applied staged changes for course "${courseId}".`
            : `Declined staged changes for course "${courseId}". Live version stayed unchanged.`,
      };
    }

    if (cmd === 'setcourseprice') {
      if (args.length !== 2) throw new CommandValidationError('Usage: /setcourseprice <courseId> <0..50>');
      const courseId = cleanToken(args[0]);
      const price = parseWholeInt(args[1], 0, 50, 'course price');
      await updateDoc(doc(firestore, 'courses', courseId), { price, updatedAt: serverTimestamp() });
      const auditId = await writeAuditLog({
        targetLabel: `course:${courseId}`,
        amount: price,
        reason: `Course price set to ${price} SC`,
      });
      return {
        ok: true,
        action: 'setcourseprice',
        auditId,
        refreshScopes: ['courses', 'audit'],
        message: `Updated price for course "${courseId}" to ${price === 0 ? 'Free' : `${price} SC`}.`,
      };
    }

    if (cmd === 'deletecourse') {
      if (args.length !== 1) throw new CommandValidationError('Usage: /deletecourse <courseId>');
      const courseId = cleanToken(args[0]);
      await deleteDoc(doc(firestore, 'courses', courseId));
      const auditId = await writeAuditLog({
        targetLabel: `course:${courseId}`,
        reason: `Permanently deleted course ${courseId}`,
      });
      return {
        ok: true,
        action: 'deletecourse',
        auditId,
        refreshScopes: ['courses', 'audit'],
        message: `Deleted course "${courseId}".`,
      };
    }

    if (cmd === 'deletelesson') {
      if (args.length !== 2) throw new CommandValidationError('Usage: /deletelesson <courseId> <lessonId>');
      const courseId = cleanToken(args[0]);
      const lessonId = cleanToken(args[1]);
      await deleteDoc(doc(firestore, 'courses', courseId, 'lessons', lessonId));
      await deleteDoc(doc(firestore, 'courseChangeRequests', courseId, 'lessons', lessonId)).catch(() => {});
      const auditId = await writeAuditLog({
        targetLabel: `lesson:${courseId}/${lessonId}`,
        reason: `Permanently deleted lesson ${lessonId} from course ${courseId}`,
      });
      return {
        ok: true,
        action: 'deletelesson',
        auditId,
        refreshScopes: ['courses', 'audit'],
        message: `Permanently deleted lesson "${lessonId}" from course "${courseId}".`,
      };
    }

    // 27..30. Skills commands
    if (cmd === 'skills') {
      const all = await adminListAllSkills();
      const filter = args.join(' ').trim().toLowerCase();
      const filtered = all.filter(
        (s) =>
          !filter ||
          s.status.toLowerCase() === filter ||
          s.title.toLowerCase().includes(filter) ||
          s.ownerName.toLowerCase().includes(filter) ||
          s.id.toLowerCase().includes(filter)
      );
      return {
        ok: true,
        action: 'skills',
        count: filtered.length,
        message: `Found ${filtered.length} skill listing(s).`,
        table: {
          headers: ['ID', 'Title', 'Owner', 'Category', 'Status'],
          rows: filtered.map((s) => [s.id, s.title.slice(0, 34), s.ownerName, s.category, s.status]),
        },
      };
    }

    if (cmd === 'approveskill' || cmd === 'rejectskill') {
      if (args.length !== 1) throw new CommandValidationError(`Usage: /${cmd} <skillId>`);
      const skillId = cleanToken(args[0]);
      const nextStatus: ModerationStatus = cmd === 'approveskill' ? 'approved' : 'rejected';
      await updateDoc(doc(firestore, 'skills', skillId), { status: nextStatus, updatedAt: serverTimestamp() });
      const auditId = await writeAuditLog({
        targetLabel: `skill:${skillId}`,
        reason: `Skill listing status set to ${nextStatus}`,
      });
      return {
        ok: true,
        action: cmd,
        auditId,
        refreshScopes: ['skills', 'audit'],
        message: `Skill listing "${skillId}" is now ${nextStatus}.`,
      };
    }

    if (cmd === 'deleteskill') {
      if (args.length !== 1) throw new CommandValidationError('Usage: /deleteskill <skillId>');
      const skillId = cleanToken(args[0]);
      await deleteDoc(doc(firestore, 'skills', skillId));
      const auditId = await writeAuditLog({
        targetLabel: `skill:${skillId}`,
        reason: `Deleted skill listing ${skillId}`,
      });
      return {
        ok: true,
        action: 'deleteskill',
        auditId,
        refreshScopes: ['skills', 'audit'],
        message: `Deleted skill listing "${skillId}".`,
      };
    }

    // 31. /swaps
    if (cmd === 'swaps') {
      const snap = await getDocs(query(collection(firestore, 'swapRequests'), limit(100)));
      const swaps = snap.docs.map((d) => d.data() as SwapRequest);
      const filter = cleanToken(args[0]).toLowerCase();
      const filtered = swaps.filter((sw) => !filter || sw.status.toLowerCase() === filter);
      return {
        ok: true,
        action: 'swaps',
        count: filtered.length,
        message: `Listed ${filtered.length} skill swap(s).`,
        table: {
          headers: ['ID', 'From', 'To', 'Exchange', 'Status'],
          rows: filtered.map((sw) => [
            sw.id,
            sw.fromUserName,
            sw.toUserName,
            `${sw.offeredSkill} <-> ${sw.requestedSkill}`.slice(0, 36),
            sw.status,
          ]),
        },
      };
    }

    // 32 & 33. /reports & /resolvereport
    if (cmd === 'reports') {
      const all = await adminListReports();
      const filter = cleanToken(args[0]).toLowerCase();
      const filtered = all.filter((r) => !filter || r.status.toLowerCase() === filter);
      return {
        ok: true,
        action: 'reports',
        count: filtered.length,
        message: `Listed ${filtered.length} moderation report(s).`,
        table: {
          headers: ['ID', 'Type', 'Target', 'Status', 'Reason'],
          rows: filtered.map((r) => [r.id, r.targetType, r.targetId, r.status, r.reason.slice(0, 36)]),
        },
      };
    }

    if (cmd === 'resolvereport') {
      if (args.length < 1 || args.length > 2) throw new CommandValidationError('Usage: /resolvereport <reportId> [resolved|dismissed]');
      const reportId = cleanToken(args[0]);
      const nextStatus = (args[1] || 'resolved').toLowerCase() === 'dismissed' ? 'dismissed' : 'resolved';
      await updateDoc(doc(firestore, 'reports', reportId), { status: nextStatus, updatedAt: serverTimestamp() });
      const auditId = await writeAuditLog({
        targetLabel: `report:${reportId}`,
        reason: `Report marked as ${nextStatus}`,
      });
      return {
        ok: true,
        action: 'resolvereport',
        auditId,
        refreshScopes: ['reports', 'audit'],
        message: `Report "${reportId}" marked as ${nextStatus}.`,
      };
    }

    // 34, 35, 36. /categories, /addcategory, /delcategory
    if (cmd === 'categories') {
      const snap = await getDocs(query(collection(firestore, 'skillCategories'), limit(100)));
      const list = snap.docs.map((d) => d.data() as SkillCategory).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
      return {
        ok: true,
        action: 'categories',
        count: list.length,
        message: `Found ${list.length} stored category record(s).`,
        table: {
          headers: ['ID', 'Name', 'Slug', 'Order'],
          rows: list.map((c) => [c.id, c.name, c.slug, String(c.sortOrder)]),
        },
      };
    }

    if (cmd === 'addcategory') {
      const name = clampStr(args.join(' '), 60);
      if (name.length < 2) throw new CommandValidationError('Usage: /addcategory <name> (at least 2 chars)');
      const id = makeId('cat');
      const slug =
        name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 60) || 'category';
      await setDoc(doc(firestore, 'skillCategories', id), {
        id,
        name,
        slug,
        description: `Community courses and skills in ${name}`.slice(0, 240),
        sortOrder: 50,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      const auditId = await writeAuditLog({
        targetLabel: `category:${id}`,
        reason: `Created category "${name}"`,
      });
      return {
        ok: true,
        action: 'addcategory',
        auditId,
        refreshScopes: ['categories', 'audit'],
        message: `Created category "${name}" (ID: ${id}).`,
      };
    }

    if (cmd === 'delcategory') {
      if (args.length < 1) throw new CommandValidationError('Usage: /delcategory <idOrName>');
      const needle = args.join(' ').trim().toLowerCase();
      const snap = await getDocs(query(collection(firestore, 'skillCategories'), limit(100)));
      const found = snap.docs.find((d) => {
        const data = d.data() as SkillCategory;
        return d.id.toLowerCase() === needle || data.name.toLowerCase() === needle || data.slug.toLowerCase() === needle;
      });
      if (!found) throw new CommandValidationError(`Category "${args.join(' ')}" was not found in Firestore.`);
      await deleteDoc(doc(firestore, 'skillCategories', found.id));
      const auditId = await writeAuditLog({
        targetLabel: `category:${found.id}`,
        reason: `Deleted category ${(found.data() as SkillCategory).name}`,
      });
      return {
        ok: true,
        action: 'delcategory',
        auditId,
        refreshScopes: ['categories', 'audit'],
        message: `Deleted category "${(found.data() as SkillCategory).name}" (${found.id}).`,
      };
    }

    // 37. /notify <target|all> <message>
    if (cmd === 'notify') {
      if (args.length < 2) throw new CommandValidationError('Usage: /notify <target|all> <message>');
      const rawTarget = cleanToken(args[0]);
      const fullBody = args.slice(1).join(' ').trim();
      const [maybeTitle, maybeBody] = fullBody.includes('|')
        ? fullBody.split('|', 2).map((s) => s.trim())
        : ['SkillSwap Studio Notice', fullBody];
      const title = clampStr(maybeTitle || 'SkillSwap Notice', 120);
      const body = clampStr(maybeBody || fullBody, 320);
      if (!body) throw new CommandValidationError('Notification message body cannot be empty.');

      if (rawTarget.toLowerCase() === 'all') {
        const { usersList } = await loadDirectory();
        const activeUsers = usersList.filter((u) => String(u.status || 'active') === 'active').slice(0, 100);
        const batch = writeBatch(firestore);
        for (const u of activeUsers) {
          const uid = String(u.uid || u._id);
          const nid = makeId('notif');
          batch.set(doc(firestore, 'notifications', nid), {
            id: nid,
            userId: uid,
            type: 'system',
            title,
            body,
            read: false,
            relatedId: 'admin_broadcast',
            createdAt: serverTimestamp(),
          });
        }
        await batch.commit();
        const auditId = await writeAuditLog({
          targetLabel: `broadcast:${activeUsers.length}_users`,
          reason: `Broadcast notification: ${title}`,
        });
        return {
          ok: true,
          action: 'notify',
          auditId,
          refreshScopes: ['audit'],
          message: `Broadcast system notification to ${activeUsers.length} active user(s).`,
        };
      }

      const target = await resolveUserTarget(rawTarget);
      const nid = makeId('notif');
      await setDoc(doc(firestore, 'notifications', nid), {
        id: nid,
        userId: target.uid,
        type: 'system',
        title,
        body,
        read: false,
        relatedId: 'admin_direct',
        createdAt: serverTimestamp(),
      });
      const auditId = await writeAuditLog({
        targetUserId: target.uid,
        targetLabel: target.label,
        reason: `Sent notification: ${title}`,
      });
      return {
        ok: true,
        action: 'notify',
        auditId,
        refreshScopes: ['audit'],
        message: `Sent notification to ${target.label}.`,
      };
    }

    // 37b. /broadcast <header|1|popup|2|both|off|status> [message]
    if (cmd === 'broadcast') {
      if (args.length < 1) {
        throw new CommandValidationError(
          'Usage: /broadcast <header|1|popup|2|both|off|status> [Title | Message]'
        );
      }
      const modeArg = cleanToken(args[0]).toLowerCase();

      if (modeArg === 'status') {
        const [hSnap, pSnap] = await Promise.all([
          getDoc(doc(firestore, 'broadcasts', 'header')),
          getDoc(doc(firestore, 'broadcasts', 'popup')),
        ]);
        const h = hSnap.exists() ? (hSnap.data() as PlatformBroadcast) : null;
        const p = pSnap.exists() ? (pSnap.data() as PlatformBroadcast) : null;
        return {
          ok: true,
          action: 'broadcast',
          message: 'Current Broadcast Settings:',
          lines: [
            `1. Header (top box): ${h?.active ? `ACTIVE (#${h.revision}) — ${h.title ? `${h.title}: ` : ''}${h.message}` : 'OFF'}`,
            `2. Popup (after credits): ${p?.active ? `ACTIVE (#${p.revision}) — ${p.title ? `${p.title}: ` : ''}${p.message}` : 'OFF'}`,
          ],
        };
      }

      const writeBroadcastSlot = async (
        slot: BroadcastMode,
        active: boolean,
        titleVal: string,
        messageVal: string
      ) => {
        const ref = doc(firestore, 'broadcasts', slot);
        const snap = await getDoc(ref);
        const prevRev = snap.exists() ? Number((snap.data() as PlatformBroadcast).revision ?? 0) : 0;
        await setDoc(ref, {
          id: slot,
          mode: slot,
          active,
          title: clampStr(titleVal, 120),
          message: clampStr(messageVal, 2000),
          format: 'text',
          smlSource: '',
          audience: 'all',
          pinned: false,
          expiresAt: '',
          authorId: actor.uid,
          revision: prevRev + 1,
          updatedAt: serverTimestamp(),
        });
      };

      if (modeArg === 'off' || modeArg === 'clear' || modeArg === 'disable' || modeArg === 'stop') {
        const which = cleanToken(args[1] || 'all').toLowerCase();
        const targets: BroadcastMode[] =
          which === 'header' || which === '1'
            ? ['header']
            : which === 'popup' || which === '2'
            ? ['popup']
            : ['header', 'popup'];
        for (const slot of targets) {
          await writeBroadcastSlot(slot, false, '', '');
        }
        const auditId = await writeAuditLog({
          targetLabel: `broadcast:${targets.join('+')}`,
          reason: `Disabled ${targets.join(' & ')} broadcast(s)`,
        });
        return {
          ok: true,
          action: 'broadcast',
          auditId,
          refreshScopes: ['audit'],
          message: `Cleared ${targets.join(' and ')} broadcast(s).`,
        };
      }

      const resolveModes = (m: string): BroadcastMode[] | null => {
        if (m === 'header' || m === '1' || m === 'top' || m === 'box' || m === 'h') return ['header'];
        if (m === 'popup' || m === '2' || m === 'modal' || m === 'credits' || m === 'p') return ['popup'];
        if (m === 'both' || m === 'all') return ['header', 'popup'];
        return null;
      };

      const targetModes = resolveModes(modeArg);
      if (!targetModes) {
        throw new CommandValidationError(
          'First argument must be header (1), popup (2), both, status, or off.'
        );
      }

      const rawText = args.slice(1).join(' ').trim();
      if (!rawText) {
        throw new CommandValidationError(
          `Usage: /broadcast ${modeArg} <message> (or Title | Message)`
        );
      }

      const [parsedTitle, parsedMsg] = rawText.includes('|')
        ? rawText.split('|', 2).map((s) => s.trim())
        : ['', rawText];
      const finalMsg = clampStr(parsedMsg || rawText, 600);
      const finalTitle = clampStr(
        parsedTitle || (targetModes.includes('popup') ? 'SkillSwap Announcement' : 'Notice'),
        120
      );

      for (const slot of targetModes) {
        await writeBroadcastSlot(slot, true, finalTitle, finalMsg);
      }

      const auditId = await writeAuditLog({
        targetLabel: `broadcast:${targetModes.join('+')}`,
        reason: `Published ${targetModes.join(' & ')} broadcast: ${finalMsg.slice(0, 120)}`,
      });
      return {
        ok: true,
        action: 'broadcast',
        auditId,
        refreshScopes: ['audit'],
        message: `Published broadcast to ${targetModes.map((m) => (m === 'header' ? '1. Header (top box)' : '2. Popup (after credits)')).join(' & ')}.`,
      };
    }

    // 37b. /servertest [archive|b2|all]
    if (cmd === 'servertest') {
      const rawTarget = cleanToken(args[0] || 'all').toLowerCase();
      const target: 'all' | 'active' | 'b2' | 'archive' =
        rawTarget === 'b2' || rawTarget === 'backblaze'
          ? 'b2'
          : rawTarget === 'archive' || rawTarget === 'ia' || rawTarget === 'internetarchive'
            ? 'archive'
            : rawTarget === 'active'
              ? 'active'
              : 'all';
      const report = await runVideoServerTest(target);
      const allCheckedOk =
        (report.b2 ? report.b2.ok : true) && (report.archive ? report.archive.ok : true);
      return {
        ok: true,
        action: 'servertest',
        message: allCheckedOk
          ? 'Storage server connectivity checks passed.'
          : 'One or more storage server checks need attention.',
        lines: report.summaryLines,
      };
    }

    // 37c. /server & /serverswitch <archive|b2|status> [https://your-worker.workers.dev]
    if (cmd === 'server' || cmd === 'serverswitch') {
      const subArg = cleanToken(args[0] || 'status').toLowerCase();
      const settingRef = doc(firestore, 'platformSettings', 'videoServer');
      const existingSnap = await getDoc(settingRef);
      const current = existingSnap.exists() ? (existingSnap.data() as VideoServerSetting) : null;

      if (subArg === 'status' || subArg === 'info' || subArg === 'get') {
        const provider = current?.provider === 'b2' ? 'b2' : 'archive';
        const workerUrl = current?.cfWorkerBaseUrl || 'https://nameless-bar-9553.tanishqlalwani1.workers.dev';
        return {
          ok: true,
          action: cmd,
          message: `Active storage backend: ${provider === 'archive' ? 'Internet Archive (CF Proxy)' : 'Backblaze B2'}.`,
          lines: [
            `Provider: ${provider}`,
            `CF Worker URL: ${workerUrl || '(not set yet)'}`,
            'Archive bucket & credentials stay strictly in Worker/server env vars.',
            workerUrl
              ? `Health check: ${workerUrl}/health`
              : 'Usage: /serverswitch archive https://your-worker.workers.dev',
            'Switch back anytime: /serverswitch b2 · Run /servertest to verify.',
          ],
        };
      }

      const directProvider = normalizeVideoServerProvider(subArg);
      const isSetVerb = subArg === 'set' || subArg === 'use' || subArg === 'switch';
      const targetProvider = isSetVerb ? normalizeVideoServerProvider(args[1]) : directProvider;
      if (!targetProvider) {
        throw new CommandValidationError(
          'Usage: /serverswitch <archive|b2|status> [https://your-worker.workers.dev]'
        );
      }

      const urlArg = isSetVerb ? args[2] : args[1];
      let nextWorkerUrl = current?.cfWorkerBaseUrl || '';

      if (urlArg !== undefined) {
        try {
          nextWorkerUrl = normalizeHttpsBaseUrl(urlArg);
        } catch (err) {
          throw new CommandValidationError(
            err instanceof Error ? err.message : 'Invalid Cloudflare Worker URL.'
          );
        }
      }
      if (targetProvider === 'archive' && !nextWorkerUrl) {
        throw new CommandValidationError(
          'Provide your deployed Cloudflare Worker URL first: /serverswitch archive https://your-worker.workers.dev'
        );
      }

      await setDoc(settingRef, {
        id: 'videoServer',
        provider: targetProvider,
        cfWorkerBaseUrl: nextWorkerUrl,
        updatedBy: actor.uid,
        updatedAt: serverTimestamp(),
      });

      const auditId = await writeAuditLog({
        targetLabel: `server:${targetProvider}`,
        reason:
          targetProvider === 'archive'
            ? `Switched storage backend to Internet Archive CF Proxy (${nextWorkerUrl})`
            : 'Switched storage backend to Backblaze B2',
      });

      return {
        ok: true,
        action: cmd,
        auditId,
        refreshScopes: ['audit'],
        message:
          targetProvider === 'archive'
            ? `Storage switched to Internet Archive (CF Proxy: ${nextWorkerUrl}).`
            : 'Storage switched to Backblaze B2.',
        lines:
          targetProvider === 'archive'
            ? [
                'Provider: archive (all files via CF Worker expiring links)',
                `CF Worker URL: ${nextWorkerUrl}`,
                'Run /servertest to verify Worker + secrets.',
              ]
            : ['Provider: b2 (Backblaze B2 + CDN)'],
      };
    }

    // 38. /audit [limit]
    if (cmd === 'audit') {
      const maxRows = args[0] ? parseWholeInt(args[0], 1, 100, 'limit') : 15;
      const logs = (await adminListAuditLogs()).slice(0, maxRows);
      return {
        ok: true,
        action: 'audit',
        count: logs.length,
        message: `Loaded ${logs.length} recent audit log entry(ies).`,
        table: {
          headers: ['Command', 'Target', 'Delta', 'Reason'],
          rows: logs.map((l) => [l.command, l.targetLabel, `${l.beforeBalance} -> ${l.afterBalance}`, l.reason.slice(0, 38)]),
        },
      };
    }

    // 39. /stats
    if (cmd === 'stats') {
      const [{ usersList, walletByUid }, allCourses, allSkills, allReports, swapsSnap] = await Promise.all([
        loadDirectory(),
        adminListAllCourses(),
        adminListAllSkills(),
        adminListReports(),
        getDocs(query(collection(firestore, 'swapRequests'), limit(200))),
      ]);
      const activeCount = usersList.filter((u) => String(u.status || 'active') === 'active').length;
      const suspendedCount = usersList.length - activeCount;
      let totalSupply = 0;
      for (const w of walletByUid.values()) totalSupply += Number(w.balance ?? 0);
      const approvedCourses = allCourses.filter((c) => c.status === 'approved').length;
      const pendingCourses = allCourses.filter((c) => c.status === 'pending').length;
      const openReports = allReports.filter((r) => r.status === 'open').length;

      return {
        ok: true,
        action: 'stats',
        message: 'SkillSwap Platform Snapshot:',
        lines: [
          `Users: ${usersList.length} total (${activeCount} active, ${suspendedCount} suspended)`,
          `SkillCoins in Circulation: ${totalSupply} SC across ${walletByUid.size} wallet(s)`,
          `Courses: ${allCourses.length} total (${approvedCourses} approved, ${pendingCourses} pending)`,
          `Skill Listings: ${allSkills.length} total`,
          `Skill Swaps: ${swapsSnap.size} tracked`,
          `Safety Reports: ${openReports} open (${allReports.length} total)`,
        ],
      };
    }

    throw new CommandValidationError(
      `Unknown command "${tokens[0]}". Run /help to see all ${ADMIN_COMMAND_REFERENCE.length} commands.`
    );
  } catch (error) {
    if (error instanceof CommandValidationError) {
      throw error;
    }
    if (
      error instanceof Error &&
      (error.message.includes('not found') ||
        error.message.includes('matched multiple') ||
        error.message.includes('Insufficient balance') ||
        error.message.includes('Usage:') ||
        error.message.includes('Invalid ') ||
        error.message.includes('Unknown command'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, 'admin/command');
  }
}

// -----------------------------------------------------------------------------
// Course Completion Certificates, Templates & Progress Tracking
// -----------------------------------------------------------------------------

export async function listCertificateTemplates(): Promise<CertificateTemplate[]> {
  const firestore = requireDb();
  try {
    const snap = await getDocs(query(collection(firestore, 'certificateTemplates'), limit(50)));
    return snap.docs.map((d) => d.data() as CertificateTemplate);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'certificateTemplates');
  }
}

export async function listActiveCertificateTemplates(): Promise<CertificateTemplate[]> {
  const firestore = requireDb();
  try {
    const snap = await getDocs(
      query(collection(firestore, 'certificateTemplates'), where('active', '==', true), limit(50))
    );
    const list = snap.docs.map((d) => d.data() as CertificateTemplate);
    return list.length > 0 ? list : BUILTIN_CERTIFICATE_TEMPLATES;
  } catch {
    return BUILTIN_CERTIFICATE_TEMPLATES;
  }
}

export async function adminSaveCertificateTemplate(
  adminUid: string,
  input: {
    id?: string;
    name: string;
    layoutStyle: CertificateLayoutStyle;
    title: string;
    subtitle: string;
    bodyText: string;
    issuerName: string;
    issuerTitle: string;
    accentColor: string;
    secondaryColor: string;
    showSeal: boolean;
    showBorder: boolean;
    isDefault: boolean;
    active: boolean;
  }
): Promise<CertificateTemplate> {
  const firestore = requireDb();
  const id = clampStr(input.id || makeId('tpl'), 128).replace(/[^a-zA-Z0-9_-]/g, '') || makeId('tpl');
  const ref = doc(firestore, 'certificateTemplates', id);
  try {
    const existingSnap = await getDoc(ref);
    const allTemplatesSnap = input.isDefault
      ? await getDocs(query(collection(firestore, 'certificateTemplates'), limit(50)))
      : null;

    const batch = writeBatch(firestore);

    if (input.isDefault && allTemplatesSnap) {
      allTemplatesSnap.docs.forEach((d) => {
        if (d.id !== id && (d.data() as CertificateTemplate).isDefault) {
          batch.update(d.ref, {
            isDefault: false,
            updatedBy: adminUid,
            updatedAt: serverTimestamp(),
          });
        }
      });
    }

    const baseFields = {
      name: clampStr(input.name || 'Custom Template', 80) || 'Custom Template',
      layoutStyle: input.layoutStyle,
      title: clampStr(input.title || 'Certificate of Completion', 100) || 'Certificate of Completion',
      subtitle: clampStr(input.subtitle || '', 140),
      bodyText:
        clampStr(
          input.bodyText ||
            'This certifies that the learner named below has successfully completed all required lessons in',
          320
        ) || 'This certifies that the learner named below has successfully completed all required lessons in',
      issuerName: clampStr(input.issuerName || 'SkillSwap Academy', 80) || 'SkillSwap Academy',
      issuerTitle:
        clampStr(input.issuerTitle || 'Verified Skill & Course Studio', 80) ||
        'Verified Skill & Course Studio',
      accentColor: validateHexColor(input.accentColor, '#8C6239'),
      secondaryColor: validateHexColor(input.secondaryColor, '#231B15'),
      showSeal: Boolean(input.showSeal),
      showBorder: Boolean(input.showBorder),
      isDefault: Boolean(input.isDefault),
      active: Boolean(input.active),
      updatedBy: adminUid,
      updatedAt: serverTimestamp(),
    };

    if (existingSnap.exists()) {
      batch.update(ref, baseFields);
    } else {
      batch.set(ref, {
        id,
        ...baseFields,
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
    const saved = await getDoc(ref);
    return saved.data() as CertificateTemplate;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `certificateTemplates/${id}`);
  }
}

export async function adminSetDefaultCertificateTemplate(
  adminUid: string,
  templateId: string
): Promise<void> {
  const firestore = requireDb();
  try {
    const snap = await getDocs(query(collection(firestore, 'certificateTemplates'), limit(50)));
    const batch = writeBatch(firestore);
    let found = false;
    snap.docs.forEach((d) => {
      if (d.id === templateId) {
        found = true;
        batch.update(d.ref, {
          isDefault: true,
          active: true,
          updatedBy: adminUid,
          updatedAt: serverTimestamp(),
        });
      } else if ((d.data() as CertificateTemplate).isDefault) {
        batch.update(d.ref, {
          isDefault: false,
          updatedBy: adminUid,
          updatedAt: serverTimestamp(),
        });
      }
    });
    if (!found) {
      const builtIn = BUILTIN_CERTIFICATE_TEMPLATES.find((t) => t.id === templateId);
      if (builtIn) {
        batch.set(doc(firestore, 'certificateTemplates', builtIn.id), {
          ...builtIn,
          isDefault: true,
          active: true,
          updatedBy: adminUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `certificateTemplates/${templateId}`);
  }
}

export async function adminDeleteCertificateTemplate(templateId: string): Promise<void> {
  const firestore = requireDb();
  try {
    await deleteDoc(doc(firestore, 'certificateTemplates', templateId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `certificateTemplates/${templateId}`);
  }
}

export async function getCourseCertificateSetting(
  courseId: string
): Promise<CourseCertificateSetting | null> {
  const firestore = requireDb();
  try {
    const snap = await getDoc(doc(firestore, 'courseCertificateSettings', courseId));
    return snap.exists() ? (snap.data() as CourseCertificateSetting) : null;
  } catch {
    return null;
  }
}

export async function listCourseCertificateSettings(): Promise<CourseCertificateSetting[]> {
  const firestore = requireDb();
  try {
    const snap = await getDocs(query(collection(firestore, 'courseCertificateSettings'), limit(200)));
    return snap.docs.map((d) => d.data() as CourseCertificateSetting);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'courseCertificateSettings');
  }
}

export async function adminSetCourseCertificateSetting(
  adminUid: string,
  params: {
    courseId: string;
    courseTitle: string;
    courseCategory?: string;
    certificateIdPrefix?: string;
    certificateEnabled: boolean;
    templateId?: string;
  }
): Promise<CourseCertificateSetting> {
  const firestore = requireDb();
  const ref = doc(firestore, 'courseCertificateSettings', params.courseId);
  try {
    const existing = await getDoc(ref);
    const existingData = existing.exists()
      ? (existing.data() as CourseCertificateSetting)
      : null;
    const cleanCategory =
      params.courseCategory !== undefined
        ? clampStr(params.courseCategory, 80)
        : existingData?.courseCategory || '';
    const cleanPrefix =
      params.certificateIdPrefix !== undefined
        ? normalizeCertificatePrefix(params.certificateIdPrefix)
        : existingData?.certificateIdPrefix || '';

    const payload: Record<string, unknown> = {
      id: params.courseId,
      courseId: params.courseId,
      courseTitle: clampStr(params.courseTitle || params.courseId, 140),
      certificateEnabled: Boolean(params.certificateEnabled),
      templateId: clampStr(params.templateId || '', 128).replace(/[^a-zA-Z0-9_-]/g, ''),
      updatedBy: adminUid,
      updatedAt: serverTimestamp(),
      ...(cleanCategory ? { courseCategory: cleanCategory } : {}),
      ...(cleanPrefix ? { certificateIdPrefix: cleanPrefix } : {}),
    };
    if (existing.exists()) {
      await updateDoc(ref, {
        courseTitle: payload.courseTitle,
        certificateEnabled: payload.certificateEnabled,
        templateId: payload.templateId,
        updatedBy: payload.updatedBy,
        updatedAt: payload.updatedAt,
        ...(cleanCategory ? { courseCategory: cleanCategory } : {}),
        ...(cleanPrefix ? { certificateIdPrefix: cleanPrefix } : {}),
      });
    } else {
      await setDoc(ref, payload);
    }
    const saved = await getDoc(ref);
    return saved.data() as CourseCertificateSetting;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `courseCertificateSettings/${params.courseId}`
    );
  }
}

export async function getCourseProgress(
  courseId: string,
  userId: string
): Promise<CourseProgress | null> {
  const firestore = requireDb();
  const progressId = `${courseId}_${userId}`;
  try {
    const snap = await getDoc(doc(firestore, 'courseProgress', progressId));
    return snap.exists() ? (snap.data() as CourseProgress) : null;
  } catch {
    return null;
  }
}

export async function listUserCourseProgress(userId: string): Promise<CourseProgress[]> {
  const firestore = requireDb();
  try {
    const snap = await getDocs(
      query(collection(firestore, 'courseProgress'), where('userId', '==', userId), limit(100))
    );
    return snap.docs.map((d) => d.data() as CourseProgress);
  } catch {
    return [];
  }
}

export async function getCertificateById(certificateId: string): Promise<Certificate | null> {
  const cleanId = certificateId.trim();
  if (!isValidCertificateIdFormat(cleanId)) return null;

  // Read via Supabase RPC (`get_certificate_by_code`) first
  try {
    const rpcCert = await verifyCertificateViaSupabaseRpc(cleanId);
    if (rpcCert) {
      return rpcCert;
    }
  } catch {
    // Fall back to Firestore lookup below
  }

  const firestore = requireDb();
  try {
    const snap = await getDoc(doc(firestore, 'certificates', cleanId));
    return snap.exists() ? (snap.data() as Certificate) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `certificates/${cleanId}`);
  }
}

export async function listUserCertificates(userId: string): Promise<Certificate[]> {
  const firestore = requireDb();
  try {
    const snap = await getDocs(
      query(collection(firestore, 'certificates'), where('userId', '==', userId), limit(100))
    );
    return snap.docs
      .map((d) => d.data() as Certificate)
      .sort((a, b) => timestampToMillis(b.issuedAt) - timestampToMillis(a.issuedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'certificates');
  }
}

export async function adminListCertificates(): Promise<Certificate[]> {
  const firestore = requireDb();
  try {
    const snap = await getDocs(query(collection(firestore, 'certificates'), limit(200)));
    return snap.docs
      .map((d) => d.data() as Certificate)
      .sort((a, b) => timestampToMillis(b.issuedAt) - timestampToMillis(a.issuedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'certificates');
  }
}

export async function adminSetCertificateRevoked(
  certificateId: string,
  revoked: boolean
): Promise<void> {
  const firestore = requireDb();
  try {
    const certRef = doc(firestore, 'certificates', certificateId);
    await updateDoc(certRef, {
      revoked: Boolean(revoked),
      updatedAt: serverTimestamp(),
    });
    const freshSnap = await getDoc(certRef);
    if (freshSnap.exists()) {
      void syncCertificateToSupabase(freshSnap.data() as Certificate).catch(() => {});
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `certificates/${certificateId}`);
  }
}

export async function listCourseCertificatesForCreator(
  courseId: string,
  creatorUid: string
): Promise<Certificate[]> {
  const firestore = requireDb();
  try {
    const snap = await getDocs(
      query(collection(firestore, 'certificates'), where('creatorId', '==', creatorUid), limit(200))
    );
    return snap.docs
      .map((d) => d.data() as Certificate)
      .filter((c) => c.courseId === courseId)
      .sort((a, b) => timestampToMillis(b.issuedAt) - timestampToMillis(a.issuedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'certificates');
  }
}

export async function creatorSaveCourseCertificateDefaults(
  creatorUid: string,
  course: Course,
  input: {
    courseTitle: string;
    courseCategory: string;
    certificateIdPrefix?: string;
  }
): Promise<CourseCertificateSetting> {
  const firestore = requireDb();
  if (course.creatorId !== creatorUid) {
    throw new Error('Only the course creator can customize this course’s certificate metadata.');
  }
  const cleanTitle = clampStr(input.courseTitle || course.title, 140) || 'SkillSwap Course';
  const cleanCategory = clampStr(input.courseCategory || course.category, 80) || 'General';
  const cleanPrefix = normalizeCertificatePrefix(input.certificateIdPrefix);
  const ref = doc(firestore, 'courseCertificateSettings', course.id);

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        courseTitle: cleanTitle,
        courseCategory: cleanCategory,
        certificateIdPrefix: cleanPrefix,
        updatedBy: creatorUid,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: course.id,
        courseId: course.id,
        courseTitle: cleanTitle,
        courseCategory: cleanCategory,
        certificateIdPrefix: cleanPrefix,
        certificateEnabled: true,
        templateId: '',
        updatedBy: creatorUid,
        updatedAt: serverTimestamp(),
      });
    }
    const saved = await getDoc(ref);
    return saved.data() as CourseCertificateSetting;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `courseCertificateSettings/${course.id}`);
  }
}

export async function creatorUpdateIssuedCertificate(params: {
  creatorUid: string;
  courseId: string;
  existingCertificateId: string;
  courseTitle: string;
  courseCategory: string;
  newCertificateCode: string;
}): Promise<{
  certificate: Certificate;
  rekeyed: boolean;
  releaseSync: CertificateReleaseSyncResult;
}> {
  const firestore = requireDb();
  const cleanTitle = clampStr(params.courseTitle, 140);
  const cleanCategory = clampStr(params.courseCategory, 80);
  const cleanNewCode = params.newCertificateCode.trim();
  const cleanOldCode = params.existingCertificateId.trim();

  if (!cleanTitle) {
    throw new Error('Course name on certificate cannot be empty.');
  }
  if (!cleanCategory) {
    throw new Error('Course category on certificate cannot be empty.');
  }
  if (!isValidCertificateIdFormat(cleanNewCode)) {
    throw new Error(
      'Certificate ID must be 6–64 characters and use only letters, numbers, hyphens (-), or underscores (_).'
    );
  }

  try {
    if (cleanNewCode === cleanOldCode) {
      const certRef = doc(firestore, 'certificates', cleanOldCode);
      const existingSnap = await getDoc(certRef);
      if (!existingSnap.exists()) {
        throw new Error('Certificate record could not be found.');
      }
      const existingCert = existingSnap.data() as Certificate;
      if (existingCert.courseId !== params.courseId) {
        throw new Error('This certificate belongs to a different course.');
      }
      await updateDoc(certRef, {
        courseTitle: cleanTitle,
        courseCategory: cleanCategory,
        updatedAt: serverTimestamp(),
      });
      const freshSnap = await getDoc(certRef);
      const updated = freshSnap.data() as Certificate;
      if (typeof document !== 'undefined') {
        void uploadCertificateImageToSkillswpa(updated, { force: true }).catch(() => {});
      }
      const releaseSync = await syncCertificateToSupabase(updated).catch((err) => ({
        ok: false,
        synced: false,
        error: err instanceof Error ? err.message : 'Supabase Edge Function sync failed.',
      }));
      return { certificate: updated, rekeyed: false, releaseSync };
    }

    await runTransaction(firestore, async (tx) => {
      const oldCertRef = doc(firestore, 'certificates', cleanOldCode);
      const newCertRef = doc(firestore, 'certificates', cleanNewCode);
      const courseRef = doc(firestore, 'courses', params.courseId);

      const [oldCertSnap, newCertSnap, courseSnap] = await Promise.all([
        tx.get(oldCertRef),
        tx.get(newCertRef),
        tx.get(courseRef),
      ]);

      if (!oldCertSnap.exists()) {
        throw new Error('Original certificate was not found.');
      }
      if (newCertSnap.exists()) {
        throw new Error(`Certificate ID "${cleanNewCode}" is already in use. Choose another unique ID.`);
      }
      if (!courseSnap.exists() || (courseSnap.data() as Course).creatorId !== params.creatorUid) {
        throw new Error('Only the course creator can edit certificates for this course.');
      }

      const oldCert = oldCertSnap.data() as Certificate;
      if (oldCert.courseId !== params.courseId) {
        throw new Error('This certificate belongs to a different course.');
      }

      const progressRef = doc(firestore, 'courseProgress', `${params.courseId}_${oldCert.userId}`);
      const progressSnap = await tx.get(progressRef);
      if (!progressSnap.exists() || (progressSnap.data() as CourseProgress).certificateId !== cleanOldCode) {
        throw new Error('Certificate ID re-keying requires the linked learner course progress record.');
      }

      const cleanCreatorId = clampStr(params.creatorUid, 128).replace(/[^a-zA-Z0-9_-]/g, '');

      tx.set(newCertRef, {
        ...oldCert,
        id: cleanNewCode,
        certificateCode: cleanNewCode,
        courseTitle: cleanTitle,
        courseCategory: cleanCategory,
        ...(cleanCreatorId ? { creatorId: cleanCreatorId } : {}),
        issuedAt: oldCert.issuedAt,
        updatedAt: serverTimestamp(),
      });

      tx.update(progressRef, {
        certificateId: cleanNewCode,
        updatedAt: serverTimestamp(),
      });

      tx.delete(oldCertRef);
    });

    const newSnap = await getDoc(doc(firestore, 'certificates', cleanNewCode));
    if (!newSnap.exists()) {
      throw new Error('Updated certificate could not be read back after saving.');
    }
    const updated = newSnap.data() as Certificate;
    if (typeof document !== 'undefined') {
      void uploadCertificateImageToSkillswpa(updated, { force: true }).catch(() => {});
    }
    const releaseSync = await syncCertificateToSupabase(updated, cleanOldCode).catch((err) => ({
      ok: false,
      synced: false,
      error: err instanceof Error ? err.message : 'Supabase Edge Function sync failed.',
    }));
    return { certificate: updated, rekeyed: true, releaseSync };
  } catch (error) {
    if (
      error instanceof Error &&
      !error.message.toLowerCase().includes('permission') &&
      !error.message.toLowerCase().includes('insufficient')
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `certificates/${cleanNewCode}`);
  }
}

export async function markLessonCompletedAndMaybeIssueCertificate(params: {
  course: Course;
  userId: string;
  studentName: string;
  lessonId: string;
  totalLessons: number;
  markCompleted?: boolean;
}): Promise<{
  progress: CourseProgress;
  certificate: Certificate | null;
  certificateEnabled: boolean;
  newlyIssued: boolean;
}> {
  const firestore = requireDb();
  const { course, userId, studentName, lessonId, totalLessons, markCompleted = true } = params;
  const progressId = `${course.id}_${userId}`;
  const safeTotal = Math.max(1, Math.min(500, Math.round(totalLessons)));
  const cleanLessonId = clampStr(lessonId, 160);
  const activeTemplates = await listActiveCertificateTemplates();

  let issuedCertId = '';
  let newlyIssued = false;
  let certificateEnabled = true;

  try {
    await runTransaction(firestore, async (tx) => {
      const progressRef = doc(firestore, 'courseProgress', progressId);
      const settingRef = doc(firestore, 'courseCertificateSettings', course.id);
      const [progressSnap, settingSnap] = await Promise.all([
        tx.get(progressRef),
        tx.get(settingRef),
      ]);

      const setting = settingSnap.exists()
        ? (settingSnap.data() as CourseCertificateSetting)
        : null;
      certificateEnabled = setting ? setting.certificateEnabled !== false : true;

      let customTemplate: CertificateTemplate | null = null;
      if (setting?.templateId) {
        const tplSnap = await tx.get(
          doc(firestore, 'certificateTemplates', setting.templateId)
        );
        if (tplSnap.exists()) {
          customTemplate = tplSnap.data() as CertificateTemplate;
        }
      }

      const existingData = progressSnap.exists()
        ? (progressSnap.data() as CourseProgress)
        : null;
      const existingIds = Array.isArray(existingData?.completedLessonIds)
        ? existingData.completedLessonIds.filter((v): v is string => typeof v === 'string' && v.length > 0)
        : [];
      const idSet = new Set(existingIds);

      if (markCompleted) {
        idSet.add(cleanLessonId);
      } else if (!existingData?.certificateId) {
        idSet.delete(cleanLessonId);
      }

      const nextIds = Array.from(idSet).slice(0, 500);
      const isComplete = nextIds.length >= safeTotal;
      const existingCertId = existingData?.certificateId || '';

      if (isComplete && certificateEnabled && !existingCertId) {
        issuedCertId = generateCertificateCode(setting?.certificateIdPrefix);
        newlyIssued = true;
      } else {
        issuedCertId = existingCertId;
        newlyIssued = false;
      }

      if (!existingData) {
        tx.set(progressRef, {
          id: progressId,
          courseId: course.id,
          ...(course.creatorId ? { creatorId: course.creatorId } : {}),
          userId,
          completedLessonIds: nextIds,
          totalLessons: safeTotal,
          completed: isComplete,
          certificateId: issuedCertId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.update(progressRef, {
          ...(course.creatorId ? { creatorId: course.creatorId } : {}),
          completedLessonIds: nextIds,
          totalLessons: safeTotal,
          completed: isComplete,
          certificateId: issuedCertId,
          updatedAt: serverTimestamp(),
        });
      }

      if (newlyIssued && issuedCertId) {
        const tpl =
          customTemplate || resolveEffectiveTemplate(activeTemplates, setting?.templateId);
        const certRef = doc(firestore, 'certificates', issuedCertId);
        const cleanCreatorId = clampStr(course.creatorId || '', 128).replace(/[^a-zA-Z0-9_-]/g, '');
        const effectiveTitle =
          clampStr(setting?.courseTitle || course.title || 'SkillSwap Course', 140) || 'SkillSwap Course';
        const effectiveCategory =
          clampStr(setting?.courseCategory || course.category || 'Skill Course', 80) || 'Skill Course';
        tx.set(certRef, {
          id: issuedCertId,
          certificateCode: issuedCertId,
          userId,
          studentName: clampStr(studentName || 'SkillSwap Learner', 80) || 'SkillSwap Learner',
          courseId: course.id,
          courseTitle: effectiveTitle,
          courseCategory: effectiveCategory,
          ...(cleanCreatorId ? { creatorId: cleanCreatorId } : {}),
          creatorName: clampStr(course.creatorName || 'SkillSwap Instructor', 80) || 'SkillSwap Instructor',
          templateId: tpl.id,
          templateName: clampStr(tpl.name || 'SkillSwap Classic', 80) || 'SkillSwap Classic',
          layoutStyle: tpl.layoutStyle,
          title: clampStr(tpl.title || 'Certificate of Completion', 100) || 'Certificate of Completion',
          subtitle: clampStr(tpl.subtitle || '', 140),
          bodyText:
            clampStr(
              tpl.bodyText ||
                'This certifies that the learner named below has successfully completed all required lessons in',
              320
            ) ||
            'This certifies that the learner named below has successfully completed all required lessons in',
          issuerName: clampStr(tpl.issuerName || 'SkillSwap Academy', 80) || 'SkillSwap Academy',
          issuerTitle:
            clampStr(tpl.issuerTitle || 'Verified Skill & Course Studio', 80) ||
            'Verified Skill & Course Studio',
          accentColor: validateHexColor(tpl.accentColor, '#8C6239'),
          secondaryColor: validateHexColor(tpl.secondaryColor, '#231B15'),
          showSeal: Boolean(tpl.showSeal),
          showBorder: Boolean(tpl.showBorder),
          completionDate: getUtcDateKey(),
          revoked: false,
          issuedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        const notifId = makeId('notif');
        tx.set(doc(firestore, 'notifications', notifId), {
          id: notifId,
          userId,
          type: 'course',
          title: 'Course Certificate Earned!',
          body: `You completed "${clampStr(effectiveTitle, 80)}" and earned certificate ${issuedCertId}.`,
          read: false,
          relatedId: issuedCertId,
          createdAt: serverTimestamp(),
        });
      }
    });

    const [freshProgressSnap, freshCert] = await Promise.all([
      getDoc(doc(firestore, 'courseProgress', progressId)),
      issuedCertId ? getCertificateById(issuedCertId) : Promise.resolve(null),
    ]);

    if (newlyIssued && freshCert) {
      void syncCertificateToSupabase(freshCert).catch(() => {});
      if (typeof document !== 'undefined') {
        void uploadCertificateImageToSkillswpa(freshCert).catch(() => {});
      }
    }

    return {
      progress: freshProgressSnap.data() as CourseProgress,
      certificate: freshCert,
      certificateEnabled,
      newlyIssued,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `courseProgress/${progressId}`);
  }
}

export async function claimCompletedCourseCertificate(params: {
  course: Course;
  userId: string;
  studentName: string;
}): Promise<Certificate | null> {
  const firestore = requireDb();
  const { course, userId, studentName } = params;
  const progressId = `${course.id}_${userId}`;
  const activeTemplates = await listActiveCertificateTemplates();
  let certId = '';
  let mintedNow = false;

  try {
    await runTransaction(firestore, async (tx) => {
      const progressRef = doc(firestore, 'courseProgress', progressId);
      const settingRef = doc(firestore, 'courseCertificateSettings', course.id);
      const [progressSnap, settingSnap] = await Promise.all([
        tx.get(progressRef),
        tx.get(settingRef),
      ]);

      if (!progressSnap.exists()) return;
      const progressData = progressSnap.data() as CourseProgress;
      if (!progressData.completed) return;
      if (progressData.certificateId) {
        certId = progressData.certificateId;
        return;
      }

      const setting = settingSnap.exists()
        ? (settingSnap.data() as CourseCertificateSetting)
        : null;
      const enabled = setting ? setting.certificateEnabled !== false : true;
      if (!enabled) return;

      let customTemplate: CertificateTemplate | null = null;
      if (setting?.templateId) {
        const tplSnap = await tx.get(
          doc(firestore, 'certificateTemplates', setting.templateId)
        );
        if (tplSnap.exists()) {
          customTemplate = tplSnap.data() as CertificateTemplate;
        }
      }

      certId = generateCertificateCode(setting?.certificateIdPrefix);
      mintedNow = true;
      const tpl = customTemplate || resolveEffectiveTemplate(activeTemplates, setting?.templateId);
      const cleanCreatorId = clampStr(course.creatorId || '', 128).replace(/[^a-zA-Z0-9_-]/g, '');
      const effectiveTitle =
        clampStr(setting?.courseTitle || course.title || 'SkillSwap Course', 140) || 'SkillSwap Course';
      const effectiveCategory =
        clampStr(setting?.courseCategory || course.category || 'Skill Course', 80) || 'Skill Course';

      tx.update(progressRef, {
        certificateId: certId,
        updatedAt: serverTimestamp(),
      });

      tx.set(doc(firestore, 'certificates', certId), {
        id: certId,
        certificateCode: certId,
        userId,
        studentName: clampStr(studentName || 'SkillSwap Learner', 80) || 'SkillSwap Learner',
        courseId: course.id,
        courseTitle: effectiveTitle,
        courseCategory: effectiveCategory,
        ...(cleanCreatorId ? { creatorId: cleanCreatorId } : {}),
        creatorName: clampStr(course.creatorName || 'SkillSwap Instructor', 80) || 'SkillSwap Instructor',
        templateId: tpl.id,
        templateName: clampStr(tpl.name || 'SkillSwap Classic', 80) || 'SkillSwap Classic',
        layoutStyle: tpl.layoutStyle,
        title: clampStr(tpl.title || 'Certificate of Completion', 100) || 'Certificate of Completion',
        subtitle: clampStr(tpl.subtitle || '', 140),
        bodyText:
          clampStr(
            tpl.bodyText ||
              'This certifies that the learner named below has successfully completed all required lessons in',
            320
          ) ||
          'This certifies that the learner named below has successfully completed all required lessons in',
        issuerName: clampStr(tpl.issuerName || 'SkillSwap Academy', 80) || 'SkillSwap Academy',
        issuerTitle:
          clampStr(tpl.issuerTitle || 'Verified Skill & Course Studio', 80) ||
          'Verified Skill & Course Studio',
        accentColor: validateHexColor(tpl.accentColor, '#8C6239'),
        secondaryColor: validateHexColor(tpl.secondaryColor, '#231B15'),
        showSeal: Boolean(tpl.showSeal),
        showBorder: Boolean(tpl.showBorder),
        completionDate: getUtcDateKey(),
        revoked: false,
        issuedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    const cert = certId ? await getCertificateById(certId) : null;
    if (mintedNow && cert) {
      void syncCertificateToSupabase(cert).catch(() => {});
      if (typeof document !== 'undefined') {
        void uploadCertificateImageToSkillswpa(cert).catch(() => {});
      }
    }
    return cert;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `certificates/${certId || progressId}`);
  }
}

// -----------------------------------------------------------------------------
// SkillSwapper Demo Video Verification & Moderator Review
// -----------------------------------------------------------------------------

export async function getMySkillVerification(uid: string): Promise<SkillDemoVerification | null> {
  const firestore = requireDb();
  try {
    const snap = await getDoc(doc(firestore, 'skillVerifications', uid));
    return snap.exists() ? (snap.data() as SkillDemoVerification) : null;
  } catch {
    return null;
  }
}

export function subscribeToMySkillVerification(
  uid: string,
  onUpdate: (verification: SkillDemoVerification | null) => void
): Unsubscribe {
  if (!db) {
    onUpdate(null);
    return () => {};
  }
  return onSnapshot(
    doc(db, 'skillVerifications', uid),
    (snap) => {
      onUpdate(snap.exists() ? (snap.data() as SkillDemoVerification) : null);
    },
    () => {
      onUpdate(null);
    }
  );
}

export async function submitSkillDemoVerification(params: {
  uid: string;
  displayName: string;
  username: string;
  claimedSkills: string[];
  demoNotes: string;
  videoUrl: string;
  videoFilename: string;
  videoAssetId: string;
  releaseTag: string;
}): Promise<void> {
  const firestore = requireDb();
  const ref = doc(firestore, 'skillVerifications', params.uid);
  const cleanSkills = clampStringArray(params.claimedSkills, 15, 80);
  if (cleanSkills.length === 0) {
    throw new Error('Please list at least one skill you demonstrate in your video.');
  }

  let exists = false;
  try {
    const snap = await getDoc(ref);
    exists = snap.exists();
  } catch {
    exists = false;
  }

  const sharedFields = {
    displayName: clampStr(params.displayName || 'SkillSwap Member', 80) || 'SkillSwap Member',
    username: clampStr(params.username || '', 40),
    claimedSkills: cleanSkills,
    demoNotes: clampStr(params.demoNotes || '', 600),
    videoUrl: clampStr(params.videoUrl, 1000),
    videoFilename: clampStr(params.videoFilename, 255),
    videoAssetId: clampStr(params.videoAssetId, 64),
    releaseTag: clampStr(params.releaseTag, 128),
    status: 'pending' as const,
    reviewNote: '',
    reviewedBy: '',
    updatedAt: serverTimestamp(),
  };

  try {
    if (exists) {
      await updateDoc(ref, sharedFields);
    } else {
      await setDoc(ref, {
        uid: params.uid,
        ...sharedFields,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      exists ? OperationType.UPDATE : OperationType.CREATE,
      `skillVerifications/${params.uid}`
    );
  }
}

export function adminSubscribePendingSkillVerifications(
  onUpdate: (items: SkillDemoVerification[]) => void
): Unsubscribe {
  if (!db) {
    onUpdate([]);
    return () => {};
  }
  const q = query(collection(db, 'skillVerifications'), where('status', '==', 'pending'));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => d.data() as SkillDemoVerification)
        .sort((a, b) => {
          const aTime =
            a.updatedAt && typeof (a.updatedAt as { toMillis?: () => number }).toMillis === 'function'
              ? (a.updatedAt as { toMillis: () => number }).toMillis()
              : 0;
          const bTime =
            b.updatedAt && typeof (b.updatedAt as { toMillis?: () => number }).toMillis === 'function'
              ? (b.updatedAt as { toMillis: () => number }).toMillis()
              : 0;
          return aTime - bTime;
        });
      onUpdate(rows);
    },
    () => {
      onUpdate([]);
    }
  );
}

export async function adminListSkillVerifications(
  statusFilter?: SkillVerificationStatus
): Promise<SkillDemoVerification[]> {
  const firestore = requireDb();
  const q = statusFilter
    ? query(collection(firestore, 'skillVerifications'), where('status', '==', statusFilter), limit(100))
    : query(collection(firestore, 'skillVerifications'), limit(100));
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as SkillDemoVerification);
}

export async function adminReviewSkillVerification(
  targetUid: string,
  adminUid: string,
  decision: 'approved' | 'rejected',
  reviewNote = ''
): Promise<void> {
  const firestore = requireDb();
  const cleanNote = clampStr(reviewNote, 300);
  try {
    const batch = writeBatch(firestore);
    batch.update(doc(firestore, 'skillVerifications', targetUid), {
      status: decision,
      reviewNote: cleanNote,
      reviewedBy: clampStr(adminUid, 128),
      updatedAt: serverTimestamp(),
    });

    const existingBadgeSnap = await getDoc(doc(firestore, 'verifiedMembers', targetUid)).catch(() => null);
    const existingRoleBadge = existingBadgeSnap?.exists()
      ? (existingBadgeSnap.data() as VerifiedMember).roleBadge
      : undefined;
    batch.set(doc(firestore, 'verifiedMembers', targetUid), {
      uid: targetUid,
      verified: decision === 'approved',
      ...(existingRoleBadge ? { roleBadge: existingRoleBadge } : {}),
      updatedAt: serverTimestamp(),
    });

    const notifId = makeId('notif');
    batch.set(doc(firestore, 'notifications', notifId), {
      id: notifId,
      userId: targetUid,
      type: 'system',
      title:
        decision === 'approved'
          ? 'SkillSwapper Demo Verified'
          : 'Skill Demo Needs Revision',
      body:
        decision === 'approved'
          ? 'Your skill demo video was approved by moderators. You can now swap videos in Messages and publish skills.'
          : cleanNote || 'Moderators asked for a clearer demo video before unlocking verification.',
      read: false,
      relatedId: targetUid,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `skillVerifications/${targetUid}`);
  }
}

// -----------------------------------------------------------------------------
// Public Verification Badges (Non-PII) for Verified-Only Message Swapping
// -----------------------------------------------------------------------------

export async function getVerifiedMemberStatus(uid: string): Promise<boolean> {
  if (!uid || !db) return false;
  try {
    const snap = await getDoc(doc(db, 'verifiedMembers', uid));
    if (snap.exists()) {
      return Boolean((snap.data() as VerifiedMember).verified);
    }
    return false;
  } catch {
    return false;
  }
}

export async function getVerifiedMemberBadge(uid: string): Promise<VerifiedMember | null> {
  if (!uid || !db) return null;
  try {
    const snap = await getDoc(doc(db, 'verifiedMembers', uid));
    return snap.exists() ? (snap.data() as VerifiedMember) : null;
  } catch {
    return null;
  }
}

export async function listVerifiedMemberBadges(): Promise<Map<string, VerifiedMember>> {
  if (!db) return new Map();
  try {
    const snap = await getDocs(query(collection(db, 'verifiedMembers'), limit(100)));
    const out = new Map<string, VerifiedMember>();
    for (const d of snap.docs) {
      const data = d.data() as VerifiedMember;
      if (data.uid) out.set(data.uid, data);
    }
    return out;
  } catch {
    return new Map();
  }
}

export async function listVerifiedMemberIds(): Promise<Set<string>> {
  const badges = await listVerifiedMemberBadges();
  const out = new Set<string>();
  for (const [uid, badge] of badges.entries()) {
    if (badge.verified) out.add(uid);
  }
  return out;
}

export async function syncMyVerifiedBadge(
  uid: string,
  hasPrivilegedRole = false,
  roles?: { isOwner?: boolean; isAdmin?: boolean }
): Promise<boolean> {
  if (!uid || !db) return false;
  try {
    let shouldBeVerified = hasPrivilegedRole;
    if (!shouldBeVerified) {
      const demo = await getMySkillVerification(uid);
      if (demo?.status === 'approved') {
        shouldBeVerified = true;
      }
    }

    const ref = doc(db, 'verifiedMembers', uid);
    const existingSnap = await getDoc(ref);
    const existingData = existingSnap.exists() ? (existingSnap.data() as VerifiedMember) : null;
    const currentFlag = existingData ? Boolean(existingData.verified) : null;
    const currentRole: MemberRoleBadge | undefined = existingData?.roleBadge;

    const desiredRole: MemberRoleBadge = roles?.isOwner
      ? 'owner'
      : roles?.isAdmin
      ? 'admin'
      : currentRole === 'moderator'
      ? 'moderator'
      : 'member';

    if (currentFlag === shouldBeVerified && currentRole === desiredRole) {
      return shouldBeVerified;
    }

    if (!shouldBeVerified && currentFlag === null && desiredRole === 'member') {
      return false;
    }

    await setDoc(ref, {
      uid,
      verified: shouldBeVerified,
      roleBadge: desiredRole,
      updatedAt: serverTimestamp(),
    });
    return shouldBeVerified;
  } catch {
    return hasPrivilegedRole;
  }
}

export async function setMemberRoleBadge(
  targetUid: string,
  roleBadge: 'moderator' | 'member'
): Promise<void> {
  const firestore = requireDb();
  const ref = doc(firestore, 'verifiedMembers', targetUid);
  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        roleBadge,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        uid: targetUid,
        verified: false,
        roleBadge,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `verifiedMembers/${targetUid}`);
  }
}

// -----------------------------------------------------------------------------
// Message Video Swap System (1-2 hrs/day Quota + Verified-Only Exchange)
// -----------------------------------------------------------------------------

export function buildVideoQuotaDocId(uid: string, dateKey = getTodayUtcDateKey()): string {
  return `${uid}_${dateKey}`;
}

export async function getOrInitTodayVideoQuota(uid: string): Promise<VideoSwapQuota> {
  const firestore = requireDb();
  const dateKey = getTodayUtcDateKey();
  const quotaId = buildVideoQuotaDocId(uid, dateKey);
  const ref = doc(firestore, 'videoSwapQuotas', quotaId);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as VideoSwapQuota;
    }
    const fresh: VideoSwapQuota = {
      id: quotaId,
      userId: uid,
      dateKey,
      dailyLimitSeconds: DEFAULT_DAILY_VIDEO_SWAP_SECONDS,
      secondsUsed: 0,
      videosSwappedCount: 0,
      updatedAt: null,
    };
    await setDoc(ref, {
      ...fresh,
      updatedAt: serverTimestamp(),
    });
    return fresh;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `videoSwapQuotas/${quotaId}`);
  }
}

export function subscribeToTodayVideoQuota(
  uid: string,
  onUpdate: (quota: VideoSwapQuota) => void
): Unsubscribe {
  const dateKey = getTodayUtcDateKey();
  const quotaId = buildVideoQuotaDocId(uid, dateKey);
  const fallback: VideoSwapQuota = {
    id: quotaId,
    userId: uid,
    dateKey,
    dailyLimitSeconds: DEFAULT_DAILY_VIDEO_SWAP_SECONDS,
    secondsUsed: 0,
    videosSwappedCount: 0,
    updatedAt: null,
  };
  if (!db) {
    onUpdate(fallback);
    return () => {};
  }
  const ref = doc(db, 'videoSwapQuotas', quotaId);
  void getOrInitTodayVideoQuota(uid).catch(() => {});
  return onSnapshot(
    ref,
    (snap) => {
      onUpdate(snap.exists() ? (snap.data() as VideoSwapQuota) : fallback);
    },
    () => {
      onUpdate(fallback);
    }
  );
}

export async function updateDailyVideoSwapLimit(
  uid: string,
  limitSeconds: number
): Promise<void> {
  const firestore = requireDb();
  const dateKey = getTodayUtcDateKey();
  const quotaId = buildVideoQuotaDocId(uid, dateKey);
  const ref = doc(firestore, 'videoSwapQuotas', quotaId);
  const clampedLimit = clampDailyVideoLimitSeconds(limitSeconds);
  try {
    await runTransaction(firestore, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) {
        tx.set(ref, {
          id: quotaId,
          userId: uid,
          dateKey,
          dailyLimitSeconds: clampedLimit,
          secondsUsed: 0,
          videosSwappedCount: 0,
          updatedAt: serverTimestamp(),
        });
        return;
      }
      const existing = snap.data() as VideoSwapQuota;
      const safeLimit = Math.max(clampedLimit, Math.round(Number(existing.secondsUsed || 0)));
      tx.update(ref, {
        dailyLimitSeconds: clampDailyVideoLimitSeconds(safeLimit),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `videoSwapQuotas/${quotaId}`);
  }
}

export async function recordSwapVideoUsage(
  uid: string,
  deltaSeconds: number,
  incrementVideosCount = 0
): Promise<VideoSwapQuota | null> {
  if (!db || !uid) return null;
  const firestore = db;
  const dateKey = getTodayUtcDateKey();
  const quotaId = buildVideoQuotaDocId(uid, dateKey);
  const ref = doc(firestore, 'videoSwapQuotas', quotaId);
  const safeDelta = Math.max(0, Math.round(deltaSeconds));
  const safeVideoInc = Math.max(0, Math.round(incrementVideosCount));
  if (safeDelta === 0 && safeVideoInc === 0) return null;

  try {
    return await runTransaction(firestore, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) {
        const initial: VideoSwapQuota = {
          id: quotaId,
          userId: uid,
          dateKey,
          dailyLimitSeconds: DEFAULT_DAILY_VIDEO_SWAP_SECONDS,
          secondsUsed: Math.min(DEFAULT_DAILY_VIDEO_SWAP_SECONDS, safeDelta),
          videosSwappedCount: safeVideoInc,
          updatedAt: null,
        };
        tx.set(ref, { ...initial, updatedAt: serverTimestamp() });
        return initial;
      }
      const current = snap.data() as VideoSwapQuota;
      const limitSec = clampDailyVideoLimitSeconds(current.dailyLimitSeconds);
      const nextUsed = Math.min(limitSec, Math.max(0, Math.round(current.secondsUsed)) + safeDelta);
      const nextCount = Math.min(500, Math.max(0, Math.round(current.videosSwappedCount)) + safeVideoInc);
      tx.update(ref, {
        secondsUsed: nextUsed,
        videosSwappedCount: nextCount,
        updatedAt: serverTimestamp(),
      });
      return {
        ...current,
        dailyLimitSeconds: limitSec,
        secondsUsed: nextUsed,
        videosSwappedCount: nextCount,
      };
    });
  } catch {
    return null;
  }
}

export async function sendVideoSwapMessage(params: {
  conversationId: string;
  senderId: string;
  senderName: string;
  recipientId: string;
  swapTopic: string;
  caption?: string;
  videoUrl: string;
  videoKey: string;
  videoFilename: string;
  videoDurationSec?: number;
}): Promise<void> {
  const firestore = requireDb();
  const msgId = makeId('msg');
  const cleanTopic = clampStr(params.swapTopic || 'Skill Swap Video', 120) || 'Skill Swap Video';
  const cleanCaption = clampStr(params.caption || '', 1800);
  const displayText = cleanCaption
    ? `[Video Swap: ${cleanTopic}] ${cleanCaption}`
    : `[Video Swap: ${cleanTopic}] ${clampStr(params.videoFilename, 120)}`;
  const cleanText = clampStr(displayText, 2000);
  const durationSec = Math.max(0, Math.min(7200, Math.round(Number(params.videoDurationSec || 0))));

  try {
    const batch = writeBatch(firestore);
    batch.set(doc(firestore, 'conversations', params.conversationId, 'messages', msgId), {
      id: msgId,
      conversationId: params.conversationId,
      senderId: params.senderId,
      text: cleanText,
      kind: 'video_swap',
      videoUrl: clampStr(params.videoUrl, 1000),
      videoKey: clampStr(params.videoKey, 300),
      videoFilename: clampStr(params.videoFilename, 255),
      videoDurationSec: durationSec,
      swapTopic: cleanTopic,
      createdAt: serverTimestamp(),
    });
    batch.update(doc(firestore, 'conversations', params.conversationId), {
      lastMessage: cleanText.slice(0, 500),
      lastSenderId: params.senderId,
      updatedAt: serverTimestamp(),
    });
    const notifId = makeId('notif');
    batch.set(doc(firestore, 'notifications', notifId), {
      id: notifId,
      userId: params.recipientId,
      type: 'message',
      title: `Video swap from ${clampStr(params.senderName, 40)}`,
      body: cleanText.slice(0, 120),
      read: false,
      relatedId: params.conversationId,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    await recordSwapVideoUsage(params.senderId, 0, 1);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `conversations/${params.conversationId}/messages/${msgId}`);
  }
}

// -----------------------------------------------------------------------------
// Community Rating System (Courses, Skills, Members, Swap Partners)
// -----------------------------------------------------------------------------

export async function listPublicRatings(maxItems = 100): Promise<Rating[]> {
  if (!db) return [];
  try {
    const snap = await getDocs(
      query(collection(db, 'ratings'), limit(Math.min(100, Math.max(1, maxItems))))
    );
    return snap.docs.map((d) => d.data() as Rating);
  } catch {
    return [];
  }
}

export async function listRatingsForTarget(
  targetType: RatingTargetType,
  targetId: string
): Promise<Rating[]> {
  if (!db || !targetId) return [];
  try {
    const snap = await getDocs(
      query(collection(db, 'ratings'), where('targetId', '==', targetId), limit(100))
    );
    return snap.docs
      .map((d) => d.data() as Rating)
      .filter((r) => r.targetType === targetType)
      .sort((a, b) => {
        const aTime =
          a.updatedAt && typeof (a.updatedAt as { toMillis?: () => number }).toMillis === 'function'
            ? (a.updatedAt as { toMillis: () => number }).toMillis()
            : 0;
        const bTime =
          b.updatedAt && typeof (b.updatedAt as { toMillis?: () => number }).toMillis === 'function'
            ? (b.updatedAt as { toMillis: () => number }).toMillis()
            : 0;
        return bTime - aTime;
      });
  } catch {
    return [];
  }
}

export async function submitRating(params: {
  targetType: RatingTargetType;
  targetId: string;
  targetOwnerId: string;
  raterId: string;
  raterName: string;
  score: number;
  comment?: string;
}): Promise<Rating> {
  const firestore = requireDb();
  if (params.targetOwnerId === params.raterId) {
    throw new Error('You cannot rate your own course, skill, or profile.');
  }
  const safeScore = Math.max(1, Math.min(5, Math.round(params.score)));
  const cleanComment = clampStr(params.comment || '', 500);
  const cleanRaterName = clampStr(params.raterName || 'Member', 80) || 'Member';
  const ratingId = `${params.targetType}_${params.targetId}_${params.raterId}`;
  const ref = doc(firestore, 'ratings', ratingId);

  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        raterName: cleanRaterName,
        score: safeScore,
        comment: cleanComment,
        updatedAt: serverTimestamp(),
      });
      return {
        ...(existing.data() as Rating),
        raterName: cleanRaterName,
        score: safeScore,
        comment: cleanComment,
      };
    }

    const record: Rating = {
      id: ratingId,
      targetType: params.targetType,
      targetId: params.targetId,
      targetOwnerId: params.targetOwnerId,
      raterId: params.raterId,
      raterName: cleanRaterName,
      score: safeScore,
      comment: cleanComment,
      createdAt: null,
      updatedAt: null,
    };
    await setDoc(ref, {
      ...record,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return record;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `ratings/${ratingId}`);
  }
}

export async function deleteRating(ratingId: string): Promise<void> {
  const firestore = requireDb();
  try {
    await deleteDoc(doc(firestore, 'ratings', ratingId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `ratings/${ratingId}`);
  }
}

// -----------------------------------------------------------------------------
// Verified-Only Scheduled Video Lessons in Messages (1-2 hrs/day Quota)
// -----------------------------------------------------------------------------

export function subscribeToConversationScheduledLessons(
  userId: string,
  conversationId: string,
  onData: (lessons: ScheduledVideoLesson[]) => void
): Unsubscribe {
  if (!db || !userId || !conversationId) {
    onData([]);
    return () => {};
  }
  const q = query(
    collection(db, 'scheduledVideoLessons'),
    where('participantIds', 'array-contains', userId),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const filtered = snap.docs
        .map((d) => d.data() as ScheduledVideoLesson)
        .filter((l) => l.conversationId === conversationId)
        .sort((a, b) => `${a.scheduledDate} ${a.startTime}`.localeCompare(`${b.scheduledDate} ${b.startTime}`));
      onData(filtered);
    },
    () => {
      onData([]);
    }
  );
}

export function computeScheduledLessonWindowMs(
  scheduledDate: string,
  startTime: string,
  durationMinutes: number
): { startsAtMs: number; endsAtMs: number; endTimeLabel: string } {
  const [y, m, d] = scheduledDate.split('-').map((n) => Number(n));
  const [hh, mm] = startTime.split(':').map((n) => Number(n));
  const startDt = new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0);
  const startsAtMs = startDt.getTime();
  const safeDur = Math.max(1, Math.min(1440, Math.round(Number(durationMinutes || 60))));
  const endsAtMs = startsAtMs + safeDur * 60_000;
  const endDt = new Date(endsAtMs);
  const endTimeLabel = `${String(endDt.getHours()).padStart(2, '0')}:${String(endDt.getMinutes()).padStart(2, '0')}`;
  return { startsAtMs, endsAtMs, endTimeLabel };
}

export async function createScheduledVideoLesson(params: {
  conversationId: string;
  proposedBy: string;
  proposedByName: string;
  partnerId: string;
  partnerName: string;
  topic: string;
  notes?: string;
  scheduledDate: string;
  startTime: string;
  durationMinutes: number;
  videoUrl: string;
  videoKey: string;
  videoFilename: string;
}): Promise<string> {
  const firestore = requireDb();
  const cleanTopic = clampStr(params.topic, 120);
  if (cleanTopic.length < 2) {
    throw new Error('Lesson topic must be at least 2 characters.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(params.scheduledDate)) {
    throw new Error('Please choose a valid lesson date.');
  }
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(params.startTime)) {
    throw new Error('Please choose a valid start time.');
  }
  const durationMinutes = Math.max(1, Math.min(1440, Math.round(Number(params.durationMinutes || 60))));
  const cleanVideoUrl = clampStr(params.videoUrl || '', 1000);
  const cleanVideoKey = clampStr(params.videoKey || '', 300);
  const cleanVideoFilename = clampStr(params.videoFilename || 'lesson.mp4', 255);
  if (!cleanVideoUrl.startsWith('/api/tigris/presign-download?key=') || !cleanVideoKey) {
    throw new Error('Please upload your lesson video before sending the invite.');
  }
  const { startsAtMs, endsAtMs, endTimeLabel } = computeScheduledLessonWindowMs(
    params.scheduledDate,
    params.startTime,
    durationMinutes
  );
  if (!Number.isFinite(startsAtMs) || !Number.isFinite(endsAtMs) || endsAtMs <= startsAtMs) {
    throw new Error('Invalid lesson start/end time window.');
  }
  const cleanNotes = clampStr(params.notes || '', 500);
  const lessonId = makeId('lesson');
  const msgId = makeId('msg');
  const notifId = makeId('notif');
  const summaryText = `Lesson invite: "${cleanTopic}" · ${params.scheduledDate} ${params.startTime}–${endTimeLabel} (${durationMinutes} min, runs once). Tap Accept to confirm.`;

  try {
    const batch = writeBatch(firestore);
    batch.set(doc(firestore, 'scheduledVideoLessons', lessonId), {
      id: lessonId,
      conversationId: params.conversationId,
      proposedBy: params.proposedBy,
      proposedByName: clampStr(params.proposedByName, 80) || 'Member',
      partnerId: params.partnerId,
      partnerName: clampStr(params.partnerName, 80) || 'Member',
      participantIds: [params.proposedBy, params.partnerId],
      topic: cleanTopic,
      notes: cleanNotes,
      scheduledDate: params.scheduledDate,
      startTime: params.startTime,
      durationMinutes,
      videoLink: '',
      videoUrl: cleanVideoUrl,
      videoKey: cleanVideoKey,
      videoFilename: cleanVideoFilename,
      startsAtMs: Math.round(startsAtMs),
      endsAtMs: Math.round(endsAtMs),
      runOnce: true,
      acceptedBy: [params.proposedBy],
      videoPlayedBy: [],
      status: 'pending_acceptance',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(firestore, 'conversations', params.conversationId, 'messages', msgId), {
      id: msgId,
      conversationId: params.conversationId,
      senderId: params.proposedBy,
      kind: 'lesson_invite',
      lessonId,
      swapTopic: cleanTopic,
      text: clampStr(summaryText, 2000),
      createdAt: serverTimestamp(),
    });
    batch.update(doc(firestore, 'conversations', params.conversationId), {
      lastMessage: clampStr(summaryText, 500),
      lastSenderId: params.proposedBy,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(firestore, 'notifications', notifId), {
      id: notifId,
      userId: params.partnerId,
      type: 'message',
      title: `Lesson invite from ${clampStr(params.proposedByName, 40)}`,
      body: clampStr(summaryText, 120),
      read: false,
      relatedId: params.conversationId,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return lessonId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `scheduledVideoLessons/${lessonId}`);
  }
}

export async function respondToScheduledVideoLesson(params: {
  lesson: ScheduledVideoLesson;
  actorUid: string;
  actorName: string;
  action: 'accept' | 'decline';
}): Promise<'pending_acceptance' | 'scheduled' | 'declined'> {
  const firestore = requireDb();
  const ref = doc(firestore, 'scheduledVideoLessons', params.lesson.id);
  const existingAccepted = Array.isArray(params.lesson.acceptedBy) ? params.lesson.acceptedBy : [];
  const nextAccepted = existingAccepted.includes(params.actorUid)
    ? existingAccepted
    : [...existingAccepted, params.actorUid].filter((uid) =>
        params.lesson.participantIds.includes(uid)
      );

  const bothAccepted = params.lesson.participantIds.every((uid) => nextAccepted.includes(uid));
  const nextStatus: ScheduledVideoLessonStatus =
    params.action === 'decline'
      ? 'declined'
      : bothAccepted
      ? 'scheduled'
      : 'pending_acceptance';

  const { endTimeLabel } = computeScheduledLessonWindowMs(
    params.lesson.scheduledDate,
    params.lesson.startTime,
    params.lesson.durationMinutes
  );

  const statusText =
    params.action === 'decline'
      ? `${clampStr(params.actorName, 40) || 'Member'} declined lesson "${params.lesson.topic}".`
      : bothAccepted
      ? `Both accepted! Lesson "${params.lesson.topic}" is confirmed for ${params.lesson.scheduledDate}, ${params.lesson.startTime}–${endTimeLabel} (runs once).`
      : `${clampStr(params.actorName, 40) || 'Member'} accepted lesson "${params.lesson.topic}". Waiting for the other participant to accept.`;

  try {
    const batch = writeBatch(firestore);
    const updatePayload: Record<string, unknown> = {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    };
    if (params.action === 'accept') {
      updatePayload.acceptedBy = nextAccepted;
    }
    batch.update(ref, updatePayload);

    const msgId = makeId('msg');
    batch.set(doc(firestore, 'conversations', params.lesson.conversationId, 'messages', msgId), {
      id: msgId,
      conversationId: params.lesson.conversationId,
      senderId: params.actorUid,
      text: clampStr(statusText, 2000),
      createdAt: serverTimestamp(),
    });
    batch.update(doc(firestore, 'conversations', params.lesson.conversationId), {
      lastMessage: clampStr(statusText, 500),
      lastSenderId: params.actorUid,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return nextStatus;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `scheduledVideoLessons/${params.lesson.id}`);
  }
}

export async function markScheduledVideoLessonPlayed(params: {
  lesson: ScheduledVideoLesson;
  actorUid: string;
}): Promise<void> {
  const firestore = requireDb();
  const existingPlayed = Array.isArray(params.lesson.videoPlayedBy)
    ? params.lesson.videoPlayedBy
    : [];
  if (existingPlayed.includes(params.actorUid)) return;
  const nextPlayed = [...existingPlayed, params.actorUid].filter((uid) =>
    params.lesson.participantIds.includes(uid)
  );
  const ref = doc(firestore, 'scheduledVideoLessons', params.lesson.id);
  try {
    await updateDoc(ref, {
      videoPlayedBy: nextPlayed,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `scheduledVideoLessons/${params.lesson.id}`);
  }
}

export async function updateScheduledVideoLessonStatus(params: {
  lesson: ScheduledVideoLesson;
  actorUid: string;
  nextStatus: ScheduledVideoLessonStatus;
}): Promise<void> {
  const firestore = requireDb();
  const ref = doc(firestore, 'scheduledVideoLessons', params.lesson.id);
  try {
    await updateDoc(ref, {
      status: params.nextStatus,
      updatedAt: serverTimestamp(),
    });
    if (params.lesson.status !== 'completed' && params.nextStatus === 'completed') {
      await recordSwapVideoUsage(
        params.actorUid,
        Math.max(1, Math.min(1440, Math.round(params.lesson.durationMinutes))) * 60,
        1
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `scheduledVideoLessons/${params.lesson.id}`);
  }
}

export async function setChatTypingStatus(params: {
  collectionKind: 'conversations' | 'studyGroups';
  targetId: string;
  userId: string;
  displayName: string;
  typing: boolean;
}): Promise<void> {
  if (!db) return;
  try {
    await setDoc(
      doc(db, params.collectionKind, params.targetId, 'typing', params.userId),
      {
        userId: params.userId,
        displayName: clampStr(params.displayName, 80) || 'Member',
        typing: params.typing,
        updatedAt: serverTimestamp(),
      }
    );
  } catch {
    // Ephemeral typing status is best-effort; never interrupt chat UX on transient errors.
  }
}

export function subscribeToChatTyping(
  collectionKind: 'conversations' | 'studyGroups',
  targetId: string,
  onData: (statuses: ChatTypingStatus[]) => void
): Unsubscribe {
  if (!db) {
    onData([]);
    return () => undefined;
  }
  const q = query(collection(db, collectionKind, targetId, 'typing'), limit(25));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as ChatTypingStatus));
    },
    () => {
      onData([]);
    }
  );
}
