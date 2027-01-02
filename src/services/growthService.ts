import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '@/src/lib/firebase';
import { summarizeRatings } from '@/src/lib/ratingsAndQuota';
import type {
  Certificate,
  Course,
  CourseBundle,
  CourseLesson,
  CourseProgress,
  CoursePromoCode,
  CourseWaitlistEntry,
  CreatorFollow,
  Enrollment,
  LessonQuestion,
  PublicPortfolio,
  PublicPortfolioCertificate,
  PublicProfile,
  Rating,
  Wallet,
} from '@/src/types';

function requireDb() {
  if (!db) throw new Error('Firestore is not configured.');
  return db;
}

function makeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

function clamp(val: string, max: number): string {
  return (val || '').trim().slice(0, max);
}

export function normalizePromoCode(raw: string): string {
  return (raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9\-_]/g, '')
    .slice(0, 24);
}

export function computeDiscountedPrice(originalPrice: number, discountPercent: number): number {
  const cleanPrice = Math.max(0, Math.round(originalPrice));
  const cleanDiscount = Math.max(0, Math.min(90, Math.round(discountPercent)));
  return Math.max(0, Math.floor((cleanPrice * (100 - cleanDiscount)) / 100));
}

// -----------------------------------------------------------------------------
// 1. Creator Analytics Dashboard
// -----------------------------------------------------------------------------

export interface LessonRetentionStat {
  lessonId: string;
  order: number;
  title: string;
  completedCount: number;
  completionRate: number; // 0..100
}

export interface CourseAnalyticsSummary {
  courseId: string;
  title: string;
  price: number;
  enrollmentsCount: number;
  revenueCoins: number;
  avgCompletionRate: number;
  avgRating: number;
  ratingCount: number;
  lessons: LessonRetentionStat[];
  lowestRetentionLesson: LessonRetentionStat | null;
}

export interface CreatorAnalyticsData {
  totalEnrollments: number;
  totalRevenueCoins: number;
  avgCompletionRate: number;
  avgRating: number;
  totalRatings: number;
  followersCount: number;
  waitlistCount: number;
  courses: CourseAnalyticsSummary[];
  recentRatings: Array<Rating & { courseTitle: string }>;
}

export async function loadCreatorAnalytics(
  creatorId: string,
  creatorCourses: Course[]
): Promise<CreatorAnalyticsData> {
  const firestore = requireDb();
  if (!creatorId) {
    return {
      totalEnrollments: 0,
      totalRevenueCoins: 0,
      avgCompletionRate: 0,
      avgRating: 0,
      totalRatings: 0,
      followersCount: 0,
      waitlistCount: 0,
      courses: [],
      recentRatings: [],
    };
  }

  try {
    const [enrollSnap, progressSnap, ratingsSnap, followsSnap, waitlistSnap] = await Promise.all([
      getDocs(query(collection(firestore, 'enrollments'), where('creatorId', '==', creatorId), limit(500))),
      getDocs(query(collection(firestore, 'courseProgress'), where('creatorId', '==', creatorId), limit(500))).catch(
        () => null
      ),
      getDocs(query(collection(firestore, 'ratings'), where('targetOwnerId', '==', creatorId), limit(200))).catch(
        () => null
      ),
      getDocs(query(collection(firestore, 'creatorFollows'), where('creatorId', '==', creatorId), limit(500))).catch(
        () => null
      ),
      getDocs(query(collection(firestore, 'courseWaitlists'), where('creatorId', '==', creatorId), limit(500))).catch(
        () => null
      ),
    ]);

    const enrollments = enrollSnap.docs.map((d) => d.data() as Enrollment);
    const progresses = progressSnap ? progressSnap.docs.map((d) => d.data() as CourseProgress) : [];
    const allRatings = ratingsSnap
      ? ratingsSnap.docs.map((d) => d.data() as Rating).filter((r) => r.targetType === 'course')
      : [];

    const enrollByCourse = new Map<string, Enrollment[]>();
    for (const e of enrollments) {
      const list = enrollByCourse.get(e.courseId) || [];
      list.push(e);
      enrollByCourse.set(e.courseId, list);
    }

    const progressByCourse = new Map<string, CourseProgress[]>();
    for (const p of progresses) {
      const list = progressByCourse.get(p.courseId) || [];
      list.push(p);
      progressByCourse.set(p.courseId, list);
    }

    const ratingsByCourse = new Map<string, Rating[]>();
    for (const r of allRatings) {
      const list = ratingsByCourse.get(r.targetId) || [];
      list.push(r);
      ratingsByCourse.set(r.targetId, list);
    }

    const courseTitleMap = new Map<string, string>();
    creatorCourses.forEach((c) => courseTitleMap.set(c.id, c.title));

    const lessonsByCourse = new Map<string, CourseLesson[]>();
    await Promise.all(
      creatorCourses.slice(0, 20).map(async (course) => {
        try {
          const snap = await getDocs(
            query(collection(firestore, 'courses', course.id, 'lessons'), limit(100))
          );
          const rows = snap.docs
            .map((d) => d.data() as CourseLesson)
            .sort((a, b) => (a.order || 0) - (b.order || 0));
          lessonsByCourse.set(course.id, rows);
        } catch {
          lessonsByCourse.set(course.id, []);
        }
      })
    );

    const courseSummaries: CourseAnalyticsSummary[] = creatorCourses.map((course) => {
      const courseEnrolls = enrollByCourse.get(course.id) || [];
      const courseProgs = progressByCourse.get(course.id) || [];
      const courseRatings = ratingsByCourse.get(course.id) || [];
      const courseLessons = lessonsByCourse.get(course.id) || [];

      const enrollmentCount = Math.max(course.enrollmentsCount || 0, courseEnrolls.length);
      const revenueCoins = courseEnrolls.reduce((acc, e) => acc + Math.max(0, Number(e.pricePaid) || 0), 0);
      const rSummary = summarizeRatings(courseRatings);

      const denominator = Math.max(enrollmentCount, courseProgs.length);
      const lessonStats: LessonRetentionStat[] = courseLessons.map((lesson) => {
        const completedCount = courseProgs.filter(
          (p) => Array.isArray(p.completedLessonIds) && p.completedLessonIds.includes(lesson.id)
        ).length;
        const completionRate =
          denominator > 0 ? Math.min(100, Math.round((completedCount / denominator) * 100)) : 0;
        return {
          lessonId: lesson.id,
          order: lesson.order || 1,
          title: lesson.title || `Lesson ${lesson.order || 1}`,
          completedCount,
          completionRate,
        };
      });

      const avgCompletionRate =
        courseProgs.length > 0 && courseLessons.length > 0
          ? Math.min(
              100,
              Math.round(
                (courseProgs.reduce((acc, p) => {
                  const done = Array.isArray(p.completedLessonIds) ? p.completedLessonIds.length : 0;
                  return acc + Math.min(1, done / Math.max(1, courseLessons.length));
                }, 0) /
                  Math.max(1, denominator)) *
                  100
              )
            )
          : 0;

      const lowestRetentionLesson =
        lessonStats.length > 1 && denominator > 0
          ? [...lessonStats].sort((a, b) => a.completionRate - b.completionRate)[0]
          : null;

      return {
        courseId: course.id,
        title: course.title,
        price: course.price,
        enrollmentsCount: enrollmentCount,
        revenueCoins,
        avgCompletionRate,
        avgRating: rSummary.average,
        ratingCount: rSummary.count,
        lessons: lessonStats,
        lowestRetentionLesson,
      };
    });

    const totalEnrollments = courseSummaries.reduce((acc, c) => acc + c.enrollmentsCount, 0);
    const totalRevenueCoins = courseSummaries.reduce((acc, c) => acc + c.revenueCoins, 0);
    const activeWithProgress = courseSummaries.filter((c) => c.enrollmentsCount > 0);
    const avgCompletionRate =
      activeWithProgress.length > 0
        ? Math.round(
            activeWithProgress.reduce((acc, c) => acc + c.avgCompletionRate, 0) / activeWithProgress.length
          )
        : 0;
    const globalRatingSummary = summarizeRatings(allRatings);

    const recentRatings = [...allRatings]
      .sort((a, b) => {
        const at =
          a.updatedAt && typeof (a.updatedAt as { toMillis?: () => number }).toMillis === 'function'
            ? (a.updatedAt as { toMillis: () => number }).toMillis()
            : 0;
        const bt =
          b.updatedAt && typeof (b.updatedAt as { toMillis?: () => number }).toMillis === 'function'
            ? (b.updatedAt as { toMillis: () => number }).toMillis()
            : 0;
        return bt - at;
      })
      .slice(0, 12)
      .map((r) => ({
        ...r,
        courseTitle: courseTitleMap.get(r.targetId) || 'Course',
      }));

    return {
      totalEnrollments,
      totalRevenueCoins,
      avgCompletionRate,
      avgRating: globalRatingSummary.average,
      totalRatings: globalRatingSummary.count,
      followersCount: followsSnap ? followsSnap.size : 0,
      waitlistCount: waitlistSnap ? waitlistSnap.size : 0,
      courses: courseSummaries,
      recentRatings,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'creatorAnalytics');
  }
}

// -----------------------------------------------------------------------------
// 2. Course Bundles & Promo Codes
// -----------------------------------------------------------------------------

export async function listActiveCourseBundles(): Promise<CourseBundle[]> {
  const firestore = requireDb();
  try {
    const snap = await getDocs(
      query(collection(firestore, 'courseBundles'), where('active', '==', true), limit(50))
    );
    return snap.docs.map((d) => d.data() as CourseBundle);
  } catch {
    return [];
  }
}

export async function listCreatorCourseBundles(creatorId: string): Promise<CourseBundle[]> {
  const firestore = requireDb();
  if (!creatorId) return [];
  try {
    const snap = await getDocs(
      query(collection(firestore, 'courseBundles'), where('creatorId', '==', creatorId), limit(50))
    );
    return snap.docs.map((d) => d.data() as CourseBundle);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'courseBundles');
  }
}

export async function createCourseBundle(params: {
  creatorId: string;
  creatorName: string;
  title: string;
  description: string;
  courses: Course[];
  discountPercent: number;
}): Promise<CourseBundle> {
  const firestore = requireDb();
  const uniqueCourses = params.courses.slice(0, 6);
  if (uniqueCourses.length < 2) {
    throw new Error('Select at least 2 approved courses to create a bundle.');
  }
  const discountPercent = Math.max(5, Math.min(70, Math.round(params.discountPercent)));
  const originalPrice = uniqueCourses.reduce((acc, c) => acc + Math.max(0, Math.round(c.price)), 0);
  if (originalPrice < 1) {
    throw new Error('Bundles require at least one paid course.');
  }
  const bundlePrice = computeDiscountedPrice(originalPrice, discountPercent);
  const id = makeId('bnd');
  const payload = {
    id,
    creatorId: params.creatorId,
    creatorName: clamp(params.creatorName || 'Creator', 80),
    title: clamp(params.title, 100),
    description: clamp(params.description, 400),
    courseIds: uniqueCourses.map((c) => c.id),
    courseTitles: uniqueCourses.map((c) => clamp(c.title, 120)),
    discountPercent,
    originalPrice,
    bundlePrice,
    active: true,
    enrollmentsCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(firestore, 'courseBundles', id), payload);
    return payload as unknown as CourseBundle;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `courseBundles/${id}`);
  }
}

export async function toggleCourseBundleActive(bundleId: string, active: boolean): Promise<void> {
  const firestore = requireDb();
  try {
    await updateDoc(doc(firestore, 'courseBundles', bundleId), {
      active,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `courseBundles/${bundleId}`);
  }
}

export async function deleteCourseBundle(bundleId: string): Promise<void> {
  const firestore = requireDb();
  try {
    await deleteDoc(doc(firestore, 'courseBundles', bundleId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `courseBundles/${bundleId}`);
  }
}

export async function purchaseCourseBundle(
  bundleId: string,
  userId: string
): Promise<{ bundlePrice: number; newBalance: number; unlockedCount: number }> {
  const firestore = requireDb();
  const bundleRef = doc(firestore, 'courseBundles', bundleId);
  const walletRef = doc(firestore, 'wallets', userId);

  try {
    return await runTransaction(firestore, async (tx) => {
      const [bundleSnap, walletSnap] = await Promise.all([tx.get(bundleRef), tx.get(walletRef)]);
      if (!bundleSnap.exists()) throw new Error('Course bundle not found.');
      const bundle = bundleSnap.data() as CourseBundle;
      if (!bundle.active) throw new Error('This bundle is no longer active.');
      if (bundle.creatorId === userId) throw new Error('Creators cannot buy their own bundle.');
      if (!walletSnap.exists()) throw new Error('Wallet not initialized. Refresh your profile.');
      const wallet = walletSnap.data() as Wallet;

      const courseSnaps = await Promise.all(
        bundle.courseIds.map((cid) => tx.get(doc(firestore, 'courses', cid)))
      );
      const enrollSnaps = await Promise.all(
        bundle.courseIds.map((cid) => tx.get(doc(firestore, 'enrollments', `${cid}_${userId}`)))
      );

      const unEnrolled = bundle.courseIds
        .map((cid, idx) => ({
          courseId: cid,
          courseSnap: courseSnaps[idx],
          alreadyEnrolled: enrollSnaps[idx].exists(),
        }))
        .filter((item) => !item.alreadyEnrolled && item.courseSnap.exists());

      if (unEnrolled.length === 0) {
        throw new Error('You already own every course in this bundle.');
      }

      const price = Math.max(0, Math.round(bundle.bundlePrice));
      if (price > 0 && wallet.balance < price) {
        throw new Error(`Insufficient SkillCoins. Need ${price} SC, current balance is ${wallet.balance} SC.`);
      }

      const newBalance = price > 0 ? wallet.balance - price : wallet.balance;

      if (price > 0) {
        tx.update(walletRef, {
          balance: newBalance,
          totalSpent: (wallet.totalSpent || 0) + price,
          lastActionRef: `bundle_${bundleId}`,
          updatedAt: serverTimestamp(),
        });

        const txId = makeId('tx');
        tx.set(doc(firestore, 'coinTransactions', txId), {
          id: txId,
          userId,
          type: 'course_purchase',
          amount: -price,
          balanceAfter: newBalance,
          reason: `Purchased bundle: ${clamp(bundle.title, 100)}`,
          relatedId: bundleId,
          actorId: userId,
          createdAt: serverTimestamp(),
        });
      }

      tx.update(bundleRef, {
        enrollmentsCount: (bundle.enrollmentsCount || 0) + 1,
        updatedAt: serverTimestamp(),
      });

      const sharePerCourse = Math.floor(price / Math.max(1, unEnrolled.length));
      unEnrolled.forEach(({ courseId, courseSnap }, idx) => {
        const course = courseSnap.data() as Course;
        const paidShare =
          idx === unEnrolled.length - 1 ? price - sharePerCourse * (unEnrolled.length - 1) : sharePerCourse;
        tx.set(doc(firestore, 'enrollments', `${courseId}_${userId}`), {
          id: `${courseId}_${userId}`,
          courseId,
          courseTitle: clamp(course.title, 120),
          creatorId: course.creatorId,
          userId,
          pricePaid: Math.max(0, paidShare),
          originalPrice: Math.max(0, course.price),
          bundleId,
          createdAt: serverTimestamp(),
        });
        tx.update(doc(firestore, 'courses', courseId), {
          enrollmentsCount: (course.enrollmentsCount || 0) + 1,
          updatedAt: serverTimestamp(),
        });
      });

      return { bundlePrice: price, newBalance, unlockedCount: unEnrolled.length };
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('Insufficient SkillCoins') ||
        error.message.includes('already own') ||
        error.message.includes('no longer active') ||
        error.message.includes('cannot buy their own'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `courseBundles/${bundleId}`);
  }
}

export async function listCreatorPromoCodes(creatorId: string): Promise<CoursePromoCode[]> {
  const firestore = requireDb();
  if (!creatorId) return [];
  try {
    const snap = await getDocs(
      query(collection(firestore, 'coursePromoCodes'), where('creatorId', '==', creatorId), limit(100))
    );
    return snap.docs.map((d) => d.data() as CoursePromoCode);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'coursePromoCodes');
  }
}

export async function createPromoCode(params: {
  course: Course;
  creatorId: string;
  code: string;
  discountPercent: number;
  maxUses: number;
  expiresAt: string;
}): Promise<CoursePromoCode> {
  const firestore = requireDb();
  const code = normalizePromoCode(params.code);
  if (code.length < 3) {
    throw new Error('Promo code must be at least 3 letters/numbers.');
  }
  const discountPercent = Math.max(5, Math.min(90, Math.round(params.discountPercent)));
  const maxUses = Math.max(1, Math.min(1000, Math.round(params.maxUses)));
  const id = `${params.course.id}_${code}`;
  const payload = {
    id,
    code,
    courseId: params.course.id,
    courseTitle: clamp(params.course.title, 120),
    creatorId: params.creatorId,
    discountPercent,
    maxUses,
    usedCount: 0,
    expiresAt: clamp(params.expiresAt || '', 20),
    active: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(firestore, 'coursePromoCodes', id), payload);
    return payload as unknown as CoursePromoCode;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `coursePromoCodes/${id}`);
  }
}

export async function togglePromoCodeActive(codeId: string, active: boolean): Promise<void> {
  const firestore = requireDb();
  try {
    await updateDoc(doc(firestore, 'coursePromoCodes', codeId), {
      active,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `coursePromoCodes/${codeId}`);
  }
}

export async function deletePromoCode(codeId: string): Promise<void> {
  const firestore = requireDb();
  try {
    await deleteDoc(doc(firestore, 'coursePromoCodes', codeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `coursePromoCodes/${codeId}`);
  }
}

export async function validatePromoCodeForCourse(
  course: Course,
  rawCode: string
): Promise<{ promo: CoursePromoCode; finalPrice: number }> {
  const firestore = requireDb();
  const code = normalizePromoCode(rawCode);
  if (code.length < 3) throw new Error('Enter a valid promo code.');
  const id = `${course.id}_${code}`;
  const snap = await getDoc(doc(firestore, 'coursePromoCodes', id));
  if (!snap.exists()) throw new Error(`Promo code "${code}" is not valid for this course.`);
  const promo = snap.data() as CoursePromoCode;
  if (!promo.active) throw new Error('This promo code has been deactivated.');
  if (promo.usedCount >= promo.maxUses) throw new Error('This promo code has reached its usage limit.');
  if (promo.expiresAt && promo.expiresAt < new Date().toISOString().slice(0, 10)) {
    throw new Error('This promo code has expired.');
  }
  return {
    promo,
    finalPrice: computeDiscountedPrice(course.price, promo.discountPercent),
  };
}

export async function enrollCourseWithPromo(
  courseId: string,
  userId: string,
  rawPromoCode: string
): Promise<{ enrollmentId: string; pricePaid: number; newBalance: number }> {
  const firestore = requireDb();
  const code = normalizePromoCode(rawPromoCode);
  const enrollmentId = `${courseId}_${userId}`;
  const courseRef = doc(firestore, 'courses', courseId);
  const promoRef = doc(firestore, 'coursePromoCodes', `${courseId}_${code}`);
  const enrollRef = doc(firestore, 'enrollments', enrollmentId);
  const walletRef = doc(firestore, 'wallets', userId);

  try {
    return await runTransaction(firestore, async (tx) => {
      const [courseSnap, promoSnap, enrollSnap, walletSnap] = await Promise.all([
        tx.get(courseRef),
        tx.get(promoRef),
        tx.get(enrollRef),
        tx.get(walletRef),
      ]);
      if (!courseSnap.exists()) throw new Error('Course not found.');
      const course = courseSnap.data() as Course;
      if (course.status !== 'approved') throw new Error('This course is not open for enrollment.');
      if (enrollSnap.exists()) throw new Error('You are already enrolled in this course.');
      if (course.creatorId === userId && course.price > 0) {
        throw new Error('Creators cannot purchase their own paid courses.');
      }
      if (!promoSnap.exists()) throw new Error(`Promo code "${code}" is not valid for this course.`);
      const promo = promoSnap.data() as CoursePromoCode;
      if (!promo.active) throw new Error('This promo code is inactive.');
      if (promo.usedCount >= promo.maxUses) throw new Error('This promo code has reached its limit.');
      if (promo.expiresAt && promo.expiresAt < new Date().toISOString().slice(0, 10)) {
        throw new Error('This promo code has expired.');
      }
      if (!walletSnap.exists()) throw new Error('Wallet not initialized.');
      const wallet = walletSnap.data() as Wallet;

      const finalPrice = computeDiscountedPrice(course.price, promo.discountPercent);
      if (finalPrice > 0 && wallet.balance < finalPrice) {
        throw new Error(`Insufficient SkillCoins. Need ${finalPrice} SC, current balance is ${wallet.balance} SC.`);
      }
      const newBalance = finalPrice > 0 ? wallet.balance - finalPrice : wallet.balance;

      tx.set(enrollRef, {
        id: enrollmentId,
        courseId,
        courseTitle: clamp(course.title, 120),
        creatorId: course.creatorId,
        userId,
        pricePaid: finalPrice,
        originalPrice: course.price,
        promoCode: code,
        createdAt: serverTimestamp(),
      });

      tx.update(promoRef, {
        usedCount: promo.usedCount + 1,
        updatedAt: serverTimestamp(),
      });

      tx.update(courseRef, {
        enrollmentsCount: (course.enrollmentsCount || 0) + 1,
        updatedAt: serverTimestamp(),
      });

      if (finalPrice > 0) {
        tx.update(walletRef, {
          balance: newBalance,
          totalSpent: (wallet.totalSpent || 0) + finalPrice,
          lastActionRef: courseId,
          updatedAt: serverTimestamp(),
        });

        const txId = makeId('tx');
        tx.set(doc(firestore, 'coinTransactions', txId), {
          id: txId,
          userId,
          type: 'course_purchase',
          amount: -finalPrice,
          balanceAfter: newBalance,
          reason: `Purchased course (${code} -${promo.discountPercent}%): ${clamp(course.title, 80)}`,
          relatedId: courseId,
          actorId: userId,
          createdAt: serverTimestamp(),
        });
      }

      return { enrollmentId, pricePaid: finalPrice, newBalance };
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('Promo code') ||
        error.message.includes('Insufficient SkillCoins') ||
        error.message.includes('already enrolled') ||
        error.message.includes('Creators cannot purchase'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `enrollments/${enrollmentId}`);
  }
}

// -----------------------------------------------------------------------------
// 3. Creator Follows & Course Waitlists / "Notify Me"
// -----------------------------------------------------------------------------

export async function listMyFollowingCreatorIds(userId: string): Promise<Set<string>> {
  const firestore = requireDb();
  if (!userId) return new Set();
  try {
    const snap = await getDocs(
      query(collection(firestore, 'creatorFollows'), where('followerId', '==', userId), limit(200))
    );
    return new Set(snap.docs.map((d) => (d.data() as CreatorFollow).creatorId));
  } catch {
    return new Set();
  }
}

export async function followCreator(params: {
  creatorId: string;
  creatorName: string;
  followerId: string;
  followerName: string;
}): Promise<void> {
  const firestore = requireDb();
  const id = `${params.creatorId}_${params.followerId}`;
  try {
    await setDoc(doc(firestore, 'creatorFollows', id), {
      id,
      creatorId: params.creatorId,
      creatorName: clamp(params.creatorName || 'Creator', 80),
      followerId: params.followerId,
      followerName: clamp(params.followerName || 'Learner', 80),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `creatorFollows/${id}`);
  }
}

export async function unfollowCreator(creatorId: string, followerId: string): Promise<void> {
  const firestore = requireDb();
  const id = `${creatorId}_${followerId}`;
  try {
    await deleteDoc(doc(firestore, 'creatorFollows', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `creatorFollows/${id}`);
  }
}

export async function listMyWaitlistCourseIds(userId: string): Promise<Set<string>> {
  const firestore = requireDb();
  if (!userId) return new Set();
  try {
    const snap = await getDocs(
      query(collection(firestore, 'courseWaitlists'), where('userId', '==', userId), limit(200))
    );
    return new Set(snap.docs.map((d) => (d.data() as CourseWaitlistEntry).courseId));
  } catch {
    return new Set();
  }
}

export async function joinCourseWaitlist(params: {
  courseId: string;
  courseTitle: string;
  creatorId: string;
  userId: string;
  userName: string;
}): Promise<void> {
  const firestore = requireDb();
  const id = `${params.courseId}_${params.userId}`;
  try {
    await setDoc(doc(firestore, 'courseWaitlists', id), {
      id,
      courseId: params.courseId,
      courseTitle: clamp(params.courseTitle || 'Course', 120),
      creatorId: params.creatorId,
      userId: params.userId,
      userName: clamp(params.userName || 'Learner', 80),
      notified: false,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `courseWaitlists/${id}`);
  }
}

export async function leaveCourseWaitlist(courseId: string, userId: string): Promise<void> {
  const firestore = requireDb();
  const id = `${courseId}_${userId}`;
  try {
    await deleteDoc(doc(firestore, 'courseWaitlists', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `courseWaitlists/${id}`);
  }
}

export async function notifyFollowersAndWaitlistOnCoursePublish(
  course: Pick<Course, 'id' | 'title' | 'creatorId' | 'creatorName'>
): Promise<number> {
  const firestore = requireDb();
  try {
    const [waitSnap, followSnap] = await Promise.all([
      getDocs(query(collection(firestore, 'courseWaitlists'), where('courseId', '==', course.id), limit(200))),
      getDocs(query(collection(firestore, 'creatorFollows'), where('creatorId', '==', course.creatorId), limit(200))),
    ]);

    const recipientIds = new Set<string>();
    waitSnap.docs.forEach((d) => {
      const data = d.data() as CourseWaitlistEntry;
      if (!data.notified && data.userId !== course.creatorId) recipientIds.add(data.userId);
    });
    followSnap.docs.forEach((d) => {
      const data = d.data() as CreatorFollow;
      if (data.followerId !== course.creatorId) recipientIds.add(data.followerId);
    });

    if (recipientIds.size === 0) return 0;
    const batch = writeBatch(firestore);
    recipientIds.forEach((uid) => {
      const nid = makeId('notif');
      batch.set(doc(firestore, 'notifications', nid), {
        id: nid,
        userId: uid,
        type: 'course',
        title: 'New Course Published!',
        body: `"${clamp(course.title, 80)}" by ${clamp(course.creatorName || 'Creator', 60)} is now live on SkillSwap.`,
        read: false,
        relatedId: course.id,
        createdAt: serverTimestamp(),
      });
    });
    waitSnap.docs.forEach((d) => {
      const data = d.data() as CourseWaitlistEntry;
      if (!data.notified) {
        batch.update(d.ref, { notified: true });
      }
    });
    await batch.commit();
    return recipientIds.size;
  } catch {
    return 0;
  }
}

// -----------------------------------------------------------------------------
// 4. Lesson Q&A / Comments
// -----------------------------------------------------------------------------

export async function listLessonQuestions(courseId: string, lessonId: string): Promise<LessonQuestion[]> {
  const firestore = requireDb();
  if (!courseId || !lessonId) return [];
  try {
    const snap = await getDocs(
      query(
        collection(firestore, 'lessonQuestions'),
        where('courseId', '==', courseId),
        limit(200)
      )
    );
    return snap.docs
      .map((d) => d.data() as LessonQuestion)
      .filter((q) => q.lessonId === lessonId && q.status === 'active')
      .sort((a, b) => {
        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
        const at =
          a.createdAt && typeof (a.createdAt as { toMillis?: () => number }).toMillis === 'function'
            ? (a.createdAt as { toMillis: () => number }).toMillis()
            : 0;
        const bt =
          b.createdAt && typeof (b.createdAt as { toMillis?: () => number }).toMillis === 'function'
            ? (b.createdAt as { toMillis: () => number }).toMillis()
            : 0;
        return at - bt;
      });
  } catch (error) {
    console.warn('Unable to load lesson Q&A:', error);
    return [];
  }
}

export async function postLessonQuestion(params: {
  courseId: string;
  lessonId: string;
  creatorId: string;
  authorId: string;
  authorName: string;
  authorAvatarUrl: string;
  parentId?: string;
  body: string;
  isInstructorReply?: boolean;
  notifyUserId?: string;
}): Promise<LessonQuestion> {
  const firestore = requireDb();
  const cleanBody = clamp(params.body, 1200);
  if (cleanBody.length < 2) throw new Error('Write at least 2 characters.');
  const id = makeId('qa');
  const payload = {
    id,
    courseId: params.courseId,
    lessonId: clamp(params.lessonId, 160),
    creatorId: params.creatorId,
    authorId: params.authorId,
    authorName: clamp(params.authorName || 'Learner', 80),
    authorAvatarUrl: clamp(params.authorAvatarUrl || '', 500),
    parentId: params.parentId || '',
    body: cleanBody,
    isInstructorReply: Boolean(params.isInstructorReply),
    isPinned: false,
    status: 'active' as const,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(firestore);
    batch.set(doc(firestore, 'lessonQuestions', id), payload);
    if (params.notifyUserId && params.notifyUserId !== params.authorId) {
      const nid = makeId('notif');
      batch.set(doc(firestore, 'notifications', nid), {
        id: nid,
        userId: params.notifyUserId,
        type: 'message',
        title: params.parentId ? 'New reply on your lesson question' : 'New question on your course',
        body: `${clamp(params.authorName, 50)}: "${clamp(cleanBody, 110)}"`,
        read: false,
        relatedId: params.courseId,
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return {
      ...payload,
      createdAt: { toMillis: () => Date.now() },
      updatedAt: { toMillis: () => Date.now() },
    } as LessonQuestion;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `lessonQuestions/${id}`);
  }
}

export async function togglePinLessonQuestion(
  questionId: string,
  nextPinned: boolean,
  isInstructorReply?: boolean
): Promise<void> {
  const firestore = requireDb();
  try {
    await updateDoc(doc(firestore, 'lessonQuestions', questionId), {
      isPinned: nextPinned,
      ...(typeof isInstructorReply === 'boolean' ? { isInstructorReply } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `lessonQuestions/${questionId}`);
  }
}

export async function deleteLessonQuestion(questionId: string): Promise<void> {
  const firestore = requireDb();
  try {
    await deleteDoc(doc(firestore, 'lessonQuestions', questionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `lessonQuestions/${questionId}`);
  }
}

// -----------------------------------------------------------------------------
// 5. Public Learner Showcase / Portfolio
// -----------------------------------------------------------------------------

export async function getPublicPortfolio(userId: string): Promise<PublicPortfolio | null> {
  const firestore = requireDb();
  if (!userId) return null;
  try {
    const snap = await getDoc(doc(firestore, 'publicPortfolios', userId));
    return snap.exists() ? (snap.data() as PublicPortfolio) : null;
  } catch {
    return null;
  }
}

export async function savePublicPortfolio(params: {
  userId: string;
  profile: PublicProfile | null;
  fallbackName: string;
  headline: string;
  bio: string;
  enabled: boolean;
  certificates: Certificate[];
  coursesCompleted: number;
}): Promise<PublicPortfolio> {
  const firestore = requireDb();
  const certSummaries: PublicPortfolioCertificate[] = params.certificates
    .filter((c) => !c.revoked)
    .slice(0, 50)
    .map((c) => ({
      certificateCode: clamp(c.certificateCode || c.id, 64),
      courseTitle: clamp(c.courseTitle || 'SkillSwap Course', 120),
      courseCategory: clamp(c.courseCategory || 'Course', 60),
      creatorName: clamp(c.creatorName || 'Instructor', 80),
      completionDate: clamp(c.completionDate || '', 30),
    }));

  const payload = {
    userId: params.userId,
    displayName: clamp(params.profile?.displayName || params.fallbackName || 'SkillSwap Learner', 80),
    username: clamp(params.profile?.username || '', 40),
    avatarUrl: clamp(params.profile?.avatarUrl || '', 500),
    headline: clamp(params.headline, 140),
    bio: clamp(params.bio || params.profile?.bio || '', 600),
    location: clamp(params.profile?.location || '', 100),
    skillsOffered: (params.profile?.skillsOffered || []).slice(0, 15).map((s) => clamp(s, 80)),
    skillsWanted: (params.profile?.skillsWanted || []).slice(0, 15).map((s) => clamp(s, 80)),
    swapsCompleted: Math.max(0, Math.round(params.profile?.swapsCompleted || 0)),
    coursesCompleted: Math.max(0, Math.round(params.coursesCompleted)),
    certificates: certSummaries,
    profileAnimation: clamp(params.profile?.profileAnimation || 'none', 32),
    enabled: params.enabled,
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(firestore, 'publicPortfolios', params.userId), payload);
    return payload as unknown as PublicPortfolio;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `publicPortfolios/${params.userId}`);
  }
}
