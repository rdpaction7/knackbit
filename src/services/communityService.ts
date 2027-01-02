import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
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
import { getSkillSwapConfig, isConfiguredValue } from '@/src/lib/appConfig';
import { getOrCreateConversation, sendMessage } from '@/src/services/firestoreService';
import type {
  AvailabilityBooking,
  AvailabilityBookingStatus,
  AvailabilitySlot,
  BountyClaim,
  ChallengeStatus,
  ChallengeSubmission,
  ChallengeVote,
  CommunityChallenge,
  MentorAvailability,
  SkillBounty,
  StudyGroup,
  StudyGroupAuditFlag,
  StudyGroupDailyAudit,
  StudyGroupInvite,
  StudyGroupInvitePolicy,
  StudyGroupMember,
  StudyGroupMessage,
  UserStudyGroupRef,
  Wallet,
} from '@/src/types';

function requireDb() {
  if (!db) throw new Error('Firestore database is not configured.');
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

function toMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof ts === 'object' && ts !== null) {
    const obj = ts as { toMillis?: () => number; seconds?: number };
    if (typeof obj.toMillis === 'function') {
      try {
        return obj.toMillis();
      } catch {
        // fall through to seconds check
      }
    }
    if (typeof obj.seconds === 'number') {
      return obj.seconds * 1000;
    }
  }
  return 0;
}

function slugify(input: string): string {
  const clean = (input || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return clean.length >= 2 ? clean : `circle-${Date.now().toString(36).slice(-5)}`;
}

// =============================================================================
// 1. SKILL BOUNTIES & REQUEST BOARD
// =============================================================================

export async function listBounties(viewerUid?: string): Promise<SkillBounty[]> {
  const firestore = requireDb();
  try {
    const publicSnap = await getDocs(
      query(
        collection(firestore, 'bounties'),
        where('status', 'in', ['open', 'in_progress', 'completed']),
        limit(80)
      )
    );
    const map = new Map<string, SkillBounty>();
    publicSnap.docs.forEach((d) => {
      map.set(d.id, d.data() as SkillBounty);
    });
    if (viewerUid) {
      try {
        const ownSnap = await getDocs(
          query(collection(firestore, 'bounties'), where('authorId', '==', viewerUid), limit(40))
        );
        ownSnap.docs.forEach((d) => {
          map.set(d.id, d.data() as SkillBounty);
        });
      } catch {
        // ignore optional own-bounties lookup error
      }
    }
    return Array.from(map.values()).sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'bounties');
  }
}

export async function createBounty(params: {
  authorId: string;
  authorName: string;
  authorAvatarUrl?: string;
  title: string;
  description: string;
  category: string;
  rewardCoins: number;
  durationMinutes: number;
}): Promise<SkillBounty> {
  const firestore = requireDb();
  const id = makeId('bty');
  const title = clamp(params.title, 120);
  const description = clamp(params.description, 1200);
  const category = clamp(params.category, 60) || 'General';
  const rewardCoins = Math.max(0, Math.min(100, Math.round(params.rewardCoins || 0)));
  const durationMinutes = Math.max(15, Math.min(180, Math.round(params.durationMinutes || 30)));
  if (title.length < 5) throw new Error('Title must be at least 5 characters.');
  if (description.length < 10) throw new Error('Please describe what you need in at least 10 characters.');

  const ref = doc(firestore, 'bounties', id);
  const payload = {
    id,
    authorId: params.authorId,
    authorName: clamp(params.authorName, 80) || 'Member',
    authorAvatarUrl: clamp(params.authorAvatarUrl || '', 500),
    title,
    description,
    category,
    rewardCoins,
    durationMinutes,
    status: 'open' as const,
    claimedById: '',
    claimedByName: '',
    claimsCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(ref, payload);
    const snap = await getDoc(ref);
    return snap.data() as SkillBounty;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `bounties/${id}`);
  }
}

export async function listBountyClaims(bountyId: string): Promise<BountyClaim[]> {
  const firestore = requireDb();
  try {
    const snap = await getDocs(
      query(collection(firestore, 'bounties', bountyId, 'claims'), limit(50))
    );
    return snap.docs
      .map((d) => d.data() as BountyClaim)
      .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `bounties/${bountyId}/claims`);
  }
}

export async function getMyBountyClaim(bountyId: string, uid: string): Promise<BountyClaim | null> {
  const firestore = requireDb();
  try {
    const snap = await getDoc(doc(firestore, 'bounties', bountyId, 'claims', uid));
    return snap.exists() ? (snap.data() as BountyClaim) : null;
  } catch {
    return null;
  }
}

export async function submitBountyClaim(params: {
  bountyId: string;
  claimantId: string;
  claimantName: string;
  claimantAvatarUrl?: string;
  pitch: string;
  proposedEta?: string;
}): Promise<void> {
  const firestore = requireDb();
  const pitch = clamp(params.pitch, 600);
  if (pitch.length < 5) throw new Error('Share a short pitch (at least 5 characters).');
  const bountyRef = doc(firestore, 'bounties', params.bountyId);
  const claimRef = doc(firestore, 'bounties', params.bountyId, 'claims', params.claimantId);

  try {
    await runTransaction(firestore, async (tx) => {
      const bountySnap = await tx.get(bountyRef);
      if (!bountySnap.exists()) throw new Error('Bounty not found.');
      const bounty = bountySnap.data() as SkillBounty;
      if (bounty.status !== 'open') throw new Error('This bounty is no longer open for claims.');
      if (bounty.authorId === params.claimantId) throw new Error('You cannot claim your own bounty.');
      const existingClaim = await tx.get(claimRef);
      if (existingClaim.exists()) {
        tx.update(claimRef, {
          pitch,
          proposedEta: clamp(params.proposedEta || '', 80),
          updatedAt: serverTimestamp(),
        });
        return;
      }
      tx.set(claimRef, {
        id: params.claimantId,
        bountyId: params.bountyId,
        claimantId: params.claimantId,
        claimantName: clamp(params.claimantName, 80) || 'Member',
        claimantAvatarUrl: clamp(params.claimantAvatarUrl || '', 500),
        pitch,
        proposedEta: clamp(params.proposedEta || '', 80),
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      tx.update(bountyRef, {
        claimsCount: (bounty.claimsCount || 0) + 1,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `bounties/${params.bountyId}/claims/${params.claimantId}`);
  }
}

export async function acceptBountyClaim(params: {
  bounty: SkillBounty;
  claim: BountyClaim;
  authorName: string;
}): Promise<string> {
  const firestore = requireDb();
  const bountyRef = doc(firestore, 'bounties', params.bounty.id);
  const claimRef = doc(firestore, 'bounties', params.bounty.id, 'claims', params.claim.claimantId);

  try {
    const batch = writeBatch(firestore);
    batch.update(bountyRef, {
      status: 'in_progress',
      claimedById: params.claim.claimantId,
      claimedByName: clamp(params.claim.claimantName, 80),
      updatedAt: serverTimestamp(),
    });
    batch.update(claimRef, {
      status: 'accepted',
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    const conv = await getOrCreateConversation({
      myUid: params.bounty.authorId,
      myName: params.authorName,
      otherUid: params.claim.claimantId,
      otherName: params.claim.claimantName,
    });
    await sendMessage({
      conversationId: conv.id,
      senderId: params.bounty.authorId,
      senderName: params.authorName,
      recipientId: params.claim.claimantId,
      text: `Bounty Accepted: "${params.bounty.title}" (${params.bounty.rewardCoins > 0 ? `${params.bounty.rewardCoins} SC reward` : 'Skill exchange'}). Let's coordinate our ${params.bounty.durationMinutes} min session here!`,
    });
    return conv.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `bounties/${params.bounty.id}`);
  }
}

export async function completeAndPayBounty(bountyId: string, callerUid?: string): Promise<void> {
  const firestore = requireDb();
  const bountyRef = doc(firestore, 'bounties', bountyId);

  try {
    await runTransaction(firestore, async (tx) => {
      const bSnap = await tx.get(bountyRef);
      if (!bSnap.exists()) throw new Error('Bounty not found.');
      const bounty = bSnap.data() as SkillBounty;
      if (callerUid && bounty.authorId !== callerUid) {
        throw new Error('Only the bounty owner can mark this bounty complete and credit the mentor.');
      }
      if (bounty.status !== 'in_progress' || !bounty.claimedById) {
        throw new Error('Only an in-progress bounty with an assigned mentor can be completed.');
      }
      if (bounty.claimedById === bounty.authorId) {
        throw new Error('You cannot credit yourself for your own bounty.');
      }

      if (bounty.rewardCoins <= 0) {
        tx.update(bountyRef, {
          status: 'completed',
          updatedAt: serverTimestamp(),
        });
        return;
      }

      const payerWalletRef = doc(firestore, 'wallets', bounty.authorId);
      const mentorWalletRef = doc(firestore, 'wallets', bounty.claimedById);
      const [payerSnap, mentorSnap] = await Promise.all([
        tx.get(payerWalletRef),
        tx.get(mentorWalletRef),
      ]);
      if (!payerSnap.exists()) {
        throw new Error('Your SkillCoin wallet is not ready yet. Visit Rewards once and try again.');
      }
      if (!mentorSnap.exists()) {
        throw new Error('The mentor wallet is not initialized yet. Ask them to sign in once and try again.');
      }

      const payerWallet = payerSnap.data() as Wallet;
      const mentorWallet = mentorSnap.data() as Wallet;
      if (payerWallet.balance < bounty.rewardCoins) {
        throw new Error(`Insufficient SkillCoins (${payerWallet.balance} SC available, ${bounty.rewardCoins} SC needed).`);
      }

      const newPayerBal = payerWallet.balance - bounty.rewardCoins;
      const newMentorBal = mentorWallet.balance + bounty.rewardCoins;

      tx.update(bountyRef, {
        status: 'completed',
        updatedAt: serverTimestamp(),
      });
      tx.update(payerWalletRef, {
        balance: newPayerBal,
        totalSpent: (payerWallet.totalSpent || 0) + bounty.rewardCoins,
        lastActionRef: `bounty_pay_${bounty.id}`,
        updatedAt: serverTimestamp(),
      });
      tx.update(mentorWalletRef, {
        balance: newMentorBal,
        totalEarned: (mentorWallet.totalEarned || 0) + bounty.rewardCoins,
        lastActionRef: `bounty_earn_${bounty.id}`,
        updatedAt: serverTimestamp(),
      });

      const payTxId = makeId('tx');
      const earnTxId = makeId('tx');
      tx.set(doc(firestore, 'coinTransactions', payTxId), {
        id: payTxId,
        userId: bounty.authorId,
        type: 'bounty_payout',
        amount: -bounty.rewardCoins,
        balanceAfter: newPayerBal,
        reason: `Bounty completed: ${clamp(bounty.title, 120)}`,
        relatedId: bounty.id,
        actorId: bounty.authorId,
        createdAt: serverTimestamp(),
      });
      tx.set(doc(firestore, 'coinTransactions', earnTxId), {
        id: earnTxId,
        userId: bounty.claimedById,
        type: 'bounty_reward',
        amount: bounty.rewardCoins,
        balanceAfter: newMentorBal,
        reason: `Bounty reward: ${clamp(bounty.title, 120)}`,
        relatedId: bounty.id,
        actorId: bounty.authorId,
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('SkillCoin') ||
        error.message.includes('Insufficient') ||
        error.message.includes('wallet') ||
        error.message.includes('bounty owner') ||
        error.message.includes('in-progress bounty') ||
        error.message.includes('credit yourself'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, `bounties/${bountyId}`);
  }
}

export async function cancelBounty(bountyId: string): Promise<void> {
  const firestore = requireDb();
  try {
    await updateDoc(doc(firestore, 'bounties', bountyId), {
      status: 'cancelled',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `bounties/${bountyId}`);
  }
}

export async function deleteBounty(bountyId: string): Promise<void> {
  const firestore = requireDb();
  try {
    await deleteDoc(doc(firestore, 'bounties', bountyId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `bounties/${bountyId}`);
  }
}

// =============================================================================
// 2. WEEKLY COMMUNITY CHALLENGES
// =============================================================================

export async function listChallenges(): Promise<CommunityChallenge[]> {
  const firestore = requireDb();
  try {
    const snap = await getDocs(
      query(
        collection(firestore, 'challenges'),
        where('status', 'in', ['active', 'voting', 'completed']),
        limit(40)
      )
    );
    return snap.docs
      .map((d) => d.data() as CommunityChallenge)
      .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'challenges');
  }
}

export async function createChallenge(params: {
  title: string;
  prompt: string;
  category: string;
  rewardCoins: number;
  startsAt: string;
  endsAt: string;
  createdBy: string;
  createdByName: string;
}): Promise<CommunityChallenge> {
  const firestore = requireDb();
  const id = makeId('chl');
  const payload = {
    id,
    title: clamp(params.title, 120),
    prompt: clamp(params.prompt, 1500),
    category: clamp(params.category, 60) || 'General',
    rewardCoins: Math.max(0, Math.min(100, Math.round(params.rewardCoins || 0))),
    startsAt: params.startsAt,
    endsAt: params.endsAt,
    status: 'active' as ChallengeStatus,
    createdBy: params.createdBy,
    createdByName: clamp(params.createdByName, 80) || 'Admin',
    submissionsCount: 0,
    winnerSubmissionId: '',
    winnerName: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    const ref = doc(firestore, 'challenges', id);
    await setDoc(ref, payload);
    const snap = await getDoc(ref);
    return snap.data() as CommunityChallenge;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `challenges/${id}`);
  }
}

export async function updateChallengeStatus(params: {
  challengeId: string;
  status: ChallengeStatus;
  winnerSubmissionId?: string;
  winnerName?: string;
}): Promise<void> {
  const firestore = requireDb();
  const updates: Record<string, unknown> = {
    status: params.status,
    updatedAt: serverTimestamp(),
  };
  if (typeof params.winnerSubmissionId === 'string') {
    updates.winnerSubmissionId = clamp(params.winnerSubmissionId, 128);
  }
  if (typeof params.winnerName === 'string') {
    updates.winnerName = clamp(params.winnerName, 80);
  }
  try {
    await updateDoc(doc(firestore, 'challenges', params.challengeId), updates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `challenges/${params.challengeId}`);
  }
}

export async function listChallengeSubmissions(challengeId: string): Promise<ChallengeSubmission[]> {
  const firestore = requireDb();
  try {
    const snap = await getDocs(
      query(collection(firestore, 'challenges', challengeId, 'submissions'), limit(100))
    );
    return snap.docs
      .map((d) => d.data() as ChallengeSubmission)
      .sort((a, b) => (b.votesCount || 0) - (a.votesCount || 0) || toMillis(b.createdAt) - toMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `challenges/${challengeId}/submissions`);
  }
}

export async function getMyChallengeVote(challengeId: string, uid: string): Promise<ChallengeVote | null> {
  const firestore = requireDb();
  try {
    const snap = await getDoc(doc(firestore, 'challenges', challengeId, 'votes', uid));
    return snap.exists() ? (snap.data() as ChallengeVote) : null;
  } catch {
    return null;
  }
}

export async function submitChallengeEntry(params: {
  challengeId: string;
  authorId: string;
  authorName: string;
  authorAvatarUrl?: string;
  title: string;
  description: string;
  linkUrl?: string;
}): Promise<void> {
  const firestore = requireDb();
  const title = clamp(params.title, 100);
  const description = clamp(params.description, 1000);
  const rawLink = (params.linkUrl || '').trim();
  const linkUrl = rawLink ? (rawLink.startsWith('https://') ? rawLink.slice(0, 500) : '') : '';
  if (rawLink && !linkUrl) throw new Error('Project link must start with https://');
  if (title.length < 3) throw new Error('Submission title must be at least 3 characters.');
  if (description.length < 10) throw new Error('Describe your submission in at least 10 characters.');

  const chRef = doc(firestore, 'challenges', params.challengeId);
  const subRef = doc(firestore, 'challenges', params.challengeId, 'submissions', params.authorId);

  try {
    await runTransaction(firestore, async (tx) => {
      const chSnap = await tx.get(chRef);
      if (!chSnap.exists()) throw new Error('Challenge not found.');
      const ch = chSnap.data() as CommunityChallenge;
      const existingSub = await tx.get(subRef);
      if (existingSub.exists()) {
        tx.update(subRef, {
          title,
          description,
          linkUrl,
          updatedAt: serverTimestamp(),
        });
        return;
      }
      if (ch.status !== 'active') throw new Error('Submissions are closed for this challenge.');
      tx.set(subRef, {
        id: params.authorId,
        challengeId: params.challengeId,
        authorId: params.authorId,
        authorName: clamp(params.authorName, 80) || 'Member',
        authorAvatarUrl: clamp(params.authorAvatarUrl || '', 500),
        title,
        description,
        linkUrl,
        votesCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      tx.update(chRef, {
        submissionsCount: (ch.submissionsCount || 0) + 1,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `challenges/${params.challengeId}/submissions/${params.authorId}`);
  }
}

export async function toggleChallengeVote(params: {
  challengeId: string;
  submissionId: string;
  voterId: string;
}): Promise<'voted' | 'unvoted'> {
  const firestore = requireDb();
  const voteRef = doc(firestore, 'challenges', params.challengeId, 'votes', params.voterId);
  const subRef = doc(firestore, 'challenges', params.challengeId, 'submissions', params.submissionId);

  try {
    return await runTransaction(firestore, async (tx) => {
      const [voteSnap, subSnap] = await Promise.all([tx.get(voteRef), tx.get(subRef)]);
      if (!subSnap.exists()) throw new Error('Submission not found.');
      const sub = subSnap.data() as ChallengeSubmission;
      if (sub.authorId === params.voterId) throw new Error('You cannot vote for your own entry.');

      if (voteSnap.exists()) {
        const existingVote = voteSnap.data() as ChallengeVote;
        if (existingVote.submissionId === params.submissionId) {
          tx.delete(voteRef);
          tx.update(subRef, {
            votesCount: Math.max(0, (sub.votesCount || 0) - 1),
            updatedAt: serverTimestamp(),
          });
          return 'unvoted';
        }
        throw new Error('Remove your existing vote on the other entry first.');
      }

      tx.set(voteRef, {
        id: params.voterId,
        challengeId: params.challengeId,
        submissionId: params.submissionId,
        voterId: params.voterId,
        createdAt: serverTimestamp(),
      });
      tx.update(subRef, {
        votesCount: (sub.votesCount || 0) + 1,
        updatedAt: serverTimestamp(),
      });
      return 'voted';
    });
  } catch (error) {
    if (error instanceof Error && (error.message.includes('cannot vote') || error.message.includes('existing vote'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `challenges/${params.challengeId}/votes/${params.voterId}`);
  }
}

// =============================================================================
// 3. MENTOR AVAILABILITY CALENDAR & ONE-CLICK BOOKINGS
// =============================================================================

export const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export function getNextDateForWeekday(dayOfWeek: number): string {
  const now = new Date();
  const currentDay = now.getDay();
  let diff = (dayOfWeek - currentDay + 7) % 7;
  if (diff === 0) diff = 7;
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diff);
  const y = target.getFullYear();
  const m = String(target.getMonth() + 1).padStart(2, '0');
  const d = String(target.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export async function listEnabledMentorAvailabilities(): Promise<MentorAvailability[]> {
  const firestore = requireDb();
  try {
    const snap = await getDocs(
      query(collection(firestore, 'mentorAvailability'), where('enabled', '==', true), limit(100))
    );
    return snap.docs.map((d) => d.data() as MentorAvailability);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'mentorAvailability');
  }
}

export async function getMentorAvailability(userId: string): Promise<MentorAvailability | null> {
  const firestore = requireDb();
  try {
    const snap = await getDoc(doc(firestore, 'mentorAvailability', userId));
    return snap.exists() ? (snap.data() as MentorAvailability) : null;
  } catch {
    return null;
  }
}

export async function saveMentorAvailability(params: {
  userId: string;
  displayName: string;
  avatarUrl?: string;
  timezone: string;
  sessionMinutes: number;
  headline: string;
  enabled: boolean;
  slots: AvailabilitySlot[];
}): Promise<MentorAvailability> {
  const firestore = requireDb();
  const cleanSlots = params.slots
    .filter(
      (s) =>
        Number.isInteger(s.dayOfWeek) &&
        s.dayOfWeek >= 0 &&
        s.dayOfWeek <= 6 &&
        /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(s.startTime) &&
        /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(s.endTime) &&
        s.endTime > s.startTime
    )
    .slice(0, 28);

  const payload = {
    userId: params.userId,
    displayName: clamp(params.displayName, 80) || 'Mentor',
    avatarUrl: clamp(params.avatarUrl || '', 500),
    timezone: clamp(params.timezone, 64) || 'UTC',
    sessionMinutes: Math.max(15, Math.min(120, Math.round(params.sessionMinutes || 30))),
    headline: clamp(params.headline, 120),
    enabled: Boolean(params.enabled),
    slots: cleanSlots,
    updatedAt: serverTimestamp(),
  };

  try {
    const ref = doc(firestore, 'mentorAvailability', params.userId);
    await setDoc(ref, payload);
    const snap = await getDoc(ref);
    return snap.data() as MentorAvailability;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `mentorAvailability/${params.userId}`);
  }
}

export async function bookMentorSlot(params: {
  mentor: MentorAvailability;
  learnerId: string;
  learnerName: string;
  topic: string;
  note?: string;
  bookedDate: string;
  startTime: string;
}): Promise<{ bookingId: string; conversationId: string }> {
  const firestore = requireDb();
  const topic = clamp(params.topic, 120);
  if (topic.length < 2) throw new Error('Enter a short topic for your session.');

  const conv = await getOrCreateConversation({
    myUid: params.learnerId,
    myName: params.learnerName,
    otherUid: params.mentor.userId,
    otherName: params.mentor.displayName,
  });

  const id = makeId('bkg');
  try {
    await setDoc(doc(firestore, 'availabilityBookings', id), {
      id,
      mentorId: params.mentor.userId,
      mentorName: clamp(params.mentor.displayName, 80),
      learnerId: params.learnerId,
      learnerName: clamp(params.learnerName, 80) || 'Member',
      conversationId: conv.id,
      topic,
      note: clamp(params.note || '', 400),
      bookedDate: params.bookedDate,
      startTime: params.startTime,
      durationMinutes: params.mentor.sessionMinutes,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const noteLine = params.note?.trim() ? `\nNote: ${params.note.trim()}` : '';
    await sendMessage({
      conversationId: conv.id,
      senderId: params.learnerId,
      senderName: params.learnerName,
      recipientId: params.mentor.userId,
      text: `Session Request (${params.bookedDate} at ${params.startTime}, ${params.mentor.sessionMinutes} min): "${topic}".${noteLine}`,
    });
    return { bookingId: id, conversationId: conv.id };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `availabilityBookings/${id}`);
  }
}

export async function listMyBookings(userId: string): Promise<AvailabilityBooking[]> {
  const firestore = requireDb();
  try {
    const [asMentor, asLearner] = await Promise.all([
      getDocs(query(collection(firestore, 'availabilityBookings'), where('mentorId', '==', userId), limit(40))),
      getDocs(query(collection(firestore, 'availabilityBookings'), where('learnerId', '==', userId), limit(40))),
    ]);
    const map = new Map<string, AvailabilityBooking>();
    asMentor.docs.forEach((d) => map.set(d.id, d.data() as AvailabilityBooking));
    asLearner.docs.forEach((d) => map.set(d.id, d.data() as AvailabilityBooking));
    return Array.from(map.values()).sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'availabilityBookings');
  }
}

export async function updateBookingStatus(
  bookingId: string,
  status: AvailabilityBookingStatus
): Promise<void> {
  const firestore = requireDb();
  try {
    await updateDoc(doc(firestore, 'availabilityBookings', bookingId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `availabilityBookings/${bookingId}`);
  }
}

// =============================================================================
// 4. INVITE-ONLY STUDY GROUPS & TOPIC CIRCLES (Real-time Chat via onSnapshot)
// =============================================================================

const INVITE_CODE_RE = /^[a-zA-Z0-9_\-]{12,64}$/;

export function generateInviteCode(): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const length = 22;
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);
    let out = '';
    for (let i = 0; i < length; i++) {
      out += alphabet[bytes[i] % alphabet.length];
    }
    return out;
  }
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

export function buildStudyGroupInviteUrl(inviteCode: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://skillswap.is-a.dev';
  return `${origin}/messages?invite=${encodeURIComponent(inviteCode)}`;
}

export function extractInviteCode(input: string): string | null {
  const raw = (input || '').trim();
  if (!raw) return null;
  if (INVITE_CODE_RE.test(raw)) return raw;
  try {
    const parsed = new URL(raw);
    const param = parsed.searchParams.get('invite')?.trim() || '';
    if (INVITE_CODE_RE.test(param)) return param;
  } catch {
    const match = raw.match(/[?&]invite=([a-zA-Z0-9_\-]{12,64})/);
    if (match?.[1]) return match[1];
  }
  return null;
}

export async function listStudyGroups(viewerUid: string): Promise<StudyGroup[]> {
  const firestore = requireDb();
  if (!viewerUid) return [];
  try {
    const [refSnap, ownSnap] = await Promise.all([
      getDocs(query(collection(firestore, 'users', viewerUid, 'studyGroups'), limit(60))).catch(
        () => null
      ),
      getDocs(
        query(collection(firestore, 'studyGroups'), where('creatorId', '==', viewerUid), limit(40))
      ).catch(() => null),
    ]);

    const map = new Map<string, StudyGroup>();
    ownSnap?.docs.forEach((d) => map.set(d.id, d.data() as StudyGroup));

    const missingIds: string[] = [];
    refSnap?.docs.forEach((d) => {
      const refData = d.data() as UserStudyGroupRef;
      const gid = refData.groupId || d.id;
      if (gid && !map.has(gid)) {
        missingIds.push(gid);
      }
    });

    if (missingIds.length > 0) {
      const fetched = await Promise.all(
        missingIds.map(async (gid) => {
          try {
            const snap = await getDoc(doc(firestore, 'studyGroups', gid));
            return snap.exists() ? (snap.data() as StudyGroup) : null;
          } catch {
            return null;
          }
        })
      );
      fetched.forEach((g) => {
        if (g) map.set(g.id, g);
      });
    }

    return Array.from(map.values()).sort(
      (a, b) =>
        toMillis(b.updatedAt) - toMillis(a.updatedAt) || (b.membersCount || 0) - (a.membersCount || 0)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'studyGroups');
  }
}

export async function createStudyGroup(params: {
  name: string;
  topic: string;
  description: string;
  creatorId: string;
  creatorName: string;
  creatorAvatarUrl?: string;
}): Promise<StudyGroup> {
  const firestore = requireDb();
  const name = clamp(params.name, 80);
  const topic = clamp(params.topic, 60) || 'General';
  const description = clamp(params.description, 400);
  if (name.length < 3) throw new Error('Group name must be at least 3 characters.');
  if (description.length < 10) throw new Error('Describe the circle in at least 10 characters.');

  const id = makeId('grp');
  const slug = slugify(name);
  const inviteCode = generateInviteCode();
  const cleanCreatorName = clamp(params.creatorName, 80) || 'Member';
  const groupRef = doc(firestore, 'studyGroups', id);
  const memberRef = doc(firestore, 'studyGroups', id, 'members', params.creatorId);
  const userGroupRef = doc(firestore, 'users', params.creatorId, 'studyGroups', id);
  const inviteRef = doc(firestore, 'studyGroupInvites', inviteCode);

  try {
    const batch = writeBatch(firestore);
    batch.set(groupRef, {
      id,
      slug,
      name,
      topic,
      description,
      creatorId: params.creatorId,
      creatorName: cleanCreatorName,
      membersCount: 1,
      messagesCount: 0,
      lastMessage: '',
      lastSenderName: '',
      inviteCode,
      invitePolicy: 'anyone' as StudyGroupInvitePolicy,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(memberRef, {
      userId: params.creatorId,
      groupId: id,
      displayName: cleanCreatorName,
      avatarUrl: clamp(params.creatorAvatarUrl || '', 500),
      role: 'owner',
      joinedAt: serverTimestamp(),
    });
    batch.set(userGroupRef, {
      groupId: id,
      role: 'owner',
      joinedAt: serverTimestamp(),
    });
    batch.set(inviteRef, {
      inviteCode,
      groupId: id,
      groupName: name,
      topic,
      description,
      creatorId: params.creatorId,
      creatorName: cleanCreatorName,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    const snap = await getDoc(groupRef).catch(() => null);
    if (snap?.exists()) {
      return snap.data() as StudyGroup;
    }
    return {
      id,
      slug,
      name,
      topic,
      description,
      creatorId: params.creatorId,
      creatorName: cleanCreatorName,
      membersCount: 1,
      messagesCount: 0,
      lastMessage: '',
      lastSenderName: '',
      inviteCode,
      invitePolicy: 'anyone',
      active: true,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `studyGroups/${id}`);
  }
}

export async function getStudyGroupInvite(inviteCode: string): Promise<StudyGroupInvite | null> {
  const firestore = requireDb();
  const clean = extractInviteCode(inviteCode);
  if (!clean) return null;
  try {
    const snap = await getDoc(doc(firestore, 'studyGroupInvites', clean));
    return snap.exists() ? (snap.data() as StudyGroupInvite) : null;
  } catch {
    return null;
  }
}

export async function rotateStudyGroupInvite(group: StudyGroup): Promise<string> {
  const firestore = requireDb();
  const newCode = generateInviteCode();
  const groupRef = doc(firestore, 'studyGroups', group.id);
  const newInviteRef = doc(firestore, 'studyGroupInvites', newCode);

  try {
    const batch = writeBatch(firestore);
    if (group.inviteCode && INVITE_CODE_RE.test(group.inviteCode)) {
      const oldInviteRef = doc(firestore, 'studyGroupInvites', group.inviteCode);
      const oldSnap = await getDoc(oldInviteRef).catch(() => null);
      if (oldSnap?.exists()) {
        batch.update(oldInviteRef, {
          active: false,
          updatedAt: serverTimestamp(),
        });
      }
    }
    const shouldBeActive = (group.invitePolicy || 'anyone') !== 'disabled';
    batch.set(newInviteRef, {
      inviteCode: newCode,
      groupId: group.id,
      groupName: clamp(group.name, 80),
      topic: clamp(group.topic, 60) || 'General',
      description: clamp(group.description, 400),
      creatorId: group.creatorId,
      creatorName: clamp(group.creatorName, 80) || 'Member',
      active: shouldBeActive,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(groupRef, {
      inviteCode: newCode,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return newCode;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `studyGroups/${group.id}`);
  }
}

export async function updateStudyGroupInvitePolicy(params: {
  group: StudyGroup;
  policy: StudyGroupInvitePolicy;
}): Promise<{ policy: StudyGroupInvitePolicy; inviteCode: string }> {
  const firestore = requireDb();
  const { group, policy } = params;
  const groupRef = doc(firestore, 'studyGroups', group.id);
  const currentCode =
    group.inviteCode && INVITE_CODE_RE.test(group.inviteCode) ? group.inviteCode : '';

  try {
    const batch = writeBatch(firestore);
    let activeCode = currentCode;

    if (policy === 'disabled') {
      if (currentCode) {
        const inviteRef = doc(firestore, 'studyGroupInvites', currentCode);
        const inviteSnap = await getDoc(inviteRef).catch(() => null);
        if (inviteSnap?.exists()) {
          batch.update(inviteRef, {
            active: false,
            updatedAt: serverTimestamp(),
          });
        }
      }
      batch.update(groupRef, {
        invitePolicy: 'disabled',
        updatedAt: serverTimestamp(),
      });
    } else {
      let updatedExisting = false;
      if (currentCode) {
        const inviteRef = doc(firestore, 'studyGroupInvites', currentCode);
        const inviteSnap = await getDoc(inviteRef).catch(() => null);
        if (inviteSnap?.exists()) {
          batch.update(inviteRef, {
            active: true,
            updatedAt: serverTimestamp(),
          });
          updatedExisting = true;
        }
      }

      if (!updatedExisting) {
        activeCode = generateInviteCode();
        const newInviteRef = doc(firestore, 'studyGroupInvites', activeCode);
        batch.set(newInviteRef, {
          inviteCode: activeCode,
          groupId: group.id,
          groupName: clamp(group.name, 80),
          topic: clamp(group.topic, 60) || 'General',
          description: clamp(group.description, 400),
          creatorId: group.creatorId,
          creatorName: clamp(group.creatorName, 80) || 'Member',
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.update(groupRef, {
          invitePolicy: policy,
          inviteCode: activeCode,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.update(groupRef, {
          invitePolicy: policy,
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
    return { policy, inviteCode: activeCode };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `studyGroups/${group.id}`);
  }
}

export async function getStudyGroupMembership(
  groupId: string,
  userId: string
): Promise<StudyGroupMember | null> {
  const firestore = requireDb();
  try {
    const snap = await getDoc(doc(firestore, 'studyGroups', groupId, 'members', userId));
    return snap.exists() ? (snap.data() as StudyGroupMember) : null;
  } catch {
    return null;
  }
}

export async function listStudyGroupMembers(groupId: string): Promise<StudyGroupMember[]> {
  const firestore = requireDb();
  try {
    const snap = await getDocs(
      query(collection(firestore, 'studyGroups', groupId, 'members'), limit(60))
    );
    return snap.docs.map((d) => d.data() as StudyGroupMember);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `studyGroups/${groupId}/members`);
  }
}

export async function joinStudyGroupViaInvite(params: {
  invite: StudyGroupInvite;
  userId: string;
  displayName: string;
  avatarUrl?: string;
}): Promise<string> {
  const firestore = requireDb();
  if (!params.invite.active) {
    throw new Error('This invite link has been revoked or expired.');
  }
  const groupId = params.invite.groupId;
  const existingMem = await getStudyGroupMembership(groupId, params.userId);
  if (existingMem) {
    if (existingMem.suspended) {
      throw new Error('You have been suspended from this study circle.');
    }
    // Ensure user index doc exists even if joined earlier
    const userGroupRef = doc(firestore, 'users', params.userId, 'studyGroups', groupId);
    const idxSnap = await getDoc(userGroupRef).catch(() => null);
    if (!idxSnap?.exists()) {
      await setDoc(userGroupRef, {
        groupId,
        role: existingMem.role,
        joinedAt: serverTimestamp(),
      }).catch(() => undefined);
    }
    return groupId;
  }

  const groupRef = doc(firestore, 'studyGroups', groupId);
  const memberRef = doc(firestore, 'studyGroups', groupId, 'members', params.userId);
  const userGroupRef = doc(firestore, 'users', params.userId, 'studyGroups', groupId);

  try {
    const batch = writeBatch(firestore);
    batch.set(memberRef, {
      userId: params.userId,
      groupId,
      displayName: clamp(params.displayName, 80) || 'Member',
      avatarUrl: clamp(params.avatarUrl || '', 500),
      role: 'member',
      inviteCode: params.invite.inviteCode,
      joinedAt: serverTimestamp(),
    });
    batch.set(userGroupRef, {
      groupId,
      role: 'member',
      joinedAt: serverTimestamp(),
    });
    batch.update(groupRef, {
      membersCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return groupId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `studyGroups/${groupId}/members/${params.userId}`);
  }
}

export async function leaveStudyGroup(groupId: string, userId: string): Promise<void> {
  const firestore = requireDb();
  const groupRef = doc(firestore, 'studyGroups', groupId);
  const memberRef = doc(firestore, 'studyGroups', groupId, 'members', userId);
  const userGroupRef = doc(firestore, 'users', userId, 'studyGroups', groupId);

  try {
    const batch = writeBatch(firestore);
    batch.delete(memberRef);
    batch.delete(userGroupRef);
    batch.update(groupRef, {
      membersCount: increment(-1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `studyGroups/${groupId}/members/${userId}`);
  }
}

export function subscribeToStudyGroupMessages(
  groupId: string,
  onData: (messages: StudyGroupMessage[]) => void,
  onErr?: (err: unknown) => void
): Unsubscribe {
  const firestore = requireDb();
  const q = query(
    collection(firestore, 'studyGroups', groupId, 'messages'),
    orderBy('createdAt', 'asc'),
    limit(120)
  );
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => d.data() as StudyGroupMessage)),
    (error) => {
      if (onErr) onErr(error);
      else handleFirestoreError(error, OperationType.LIST, `studyGroups/${groupId}/messages`);
    }
  );
}

export async function sendStudyGroupMessage(params: {
  groupId: string;
  senderId: string;
  senderName: string;
  senderAvatarUrl?: string;
  text: string;
  isAi?: boolean;
  aiModel?: string;
  replyToId?: string;
  replyToSender?: string;
  replyToText?: string;
}): Promise<void> {
  const firestore = requireDb();
  const cleanText = clamp(params.text, 1200);
  if (!cleanText) return;
  const msgId = makeId('gmsg');
  const groupRef = doc(firestore, 'studyGroups', params.groupId);
  const msgRef = doc(firestore, 'studyGroups', params.groupId, 'messages', msgId);

  const messageDoc: Record<string, unknown> = {
    id: msgId,
    groupId: params.groupId,
    senderId: params.senderId,
    senderName: clamp(params.senderName, 80) || 'Member',
    senderAvatarUrl: clamp(params.senderAvatarUrl || '', 500),
    text: cleanText,
    createdAt: serverTimestamp(),
  };
  if (params.isAi) messageDoc.isAi = true;
  if (params.aiModel) messageDoc.aiModel = clamp(params.aiModel, 64);
  if (params.replyToId) messageDoc.replyToId = clamp(params.replyToId, 128);
  if (params.replyToSender) messageDoc.replyToSender = clamp(params.replyToSender, 80);
  if (params.replyToText) messageDoc.replyToText = clamp(params.replyToText, 240);

  try {
    await runTransaction(firestore, async (tx) => {
      const gSnap = await tx.get(groupRef);
      if (!gSnap.exists()) throw new Error('Study group not found.');
      const group = gSnap.data() as StudyGroup;
      tx.set(msgRef, messageDoc);
      tx.update(groupRef, {
        messagesCount: (group.messagesCount || 0) + 1,
        lastMessage: cleanText.slice(0, 240),
        lastSenderName: clamp(params.senderName, 80) || 'Member',
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `studyGroups/${params.groupId}/messages/${msgId}`);
  }
}

export const EDUHELP_MENTION_RE = /@eduhelp\b/i;

export function parseEduhelpQuestion(text: string): string | null {
  if (!EDUHELP_MENTION_RE.test(text)) return null;
  const stripped = text
    .replace(/@eduhelp\b[:,\-\s]*/i, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return stripped;
}

function resolveEduhelpEndpoint(endpointPath: string): string {
  const cfg = getSkillSwapConfig();
  if (isConfiguredValue(cfg.renderServerUrl)) {
    const base = cfg.renderServerUrl.trim().replace(/\/+$/, '');
    if (/^https?:\/\//i.test(base)) {
      return `${base}${endpointPath}`;
    }
  }
  return endpointPath;
}

export async function askEduhelpAi(params: {
  idToken: string;
  groupId: string;
  question: string;
  context: Array<{ senderName: string; text: string }>;
  onChunk?: (partialReply: string, model?: string) => void;
}): Promise<{ reply: string; model: string }> {
  const endpoint = resolveEduhelpEndpoint('/api/eduhelp');
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.idToken}`,
      'Content-Type': 'application/json',
      Accept: 'text/event-stream, application/json',
    },
    body: JSON.stringify({
      groupId: params.groupId,
      question: params.question.slice(0, 800),
      context: params.context.slice(-6).map((m) => ({
        senderName: clamp(m.senderName, 50),
        text: clamp(m.text, 300),
      })),
      stream: true,
    }),
  });

  const contentType = (response.headers.get('content-type') || '').toLowerCase();

  if (!response.ok) {
    const errData = (await response.json().catch(() => ({}))) as { error?: unknown };
    throw new Error(
      typeof errData.error === 'string' && errData.error.trim()
        ? errData.error
        : `EduHelp AI error (HTTP ${response.status}). Check /api/eduhelp on your deployed site.`
    );
  }

  if (contentType.includes('text/event-stream') && response.body) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let accumulated = '';
    let finalReply = '';
    let activeModel = 'gemma-4-26b-a4b-it';

    const processEventBlock = (block: string) => {
      const lines = block.split(/\r?\n/);
      const dataLines: string[] = [];
      for (const line of lines) {
        if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trimStart());
        }
      }
      if (dataLines.length === 0) return;
      const rawJson = dataLines.join('\n').trim();
      if (!rawJson) return;

      let evt: {
        type?: unknown;
        text?: unknown;
        reply?: unknown;
        model?: unknown;
        error?: unknown;
      };
      try {
        evt = JSON.parse(rawJson) as typeof evt;
      } catch {
        return;
      }

      if (typeof evt.model === 'string' && evt.model.trim()) {
        activeModel = clamp(evt.model, 64);
      }

      if (evt.type === 'delta' && typeof evt.text === 'string' && evt.text) {
        accumulated += evt.text;
        params.onChunk?.(clamp(accumulated, 1200), activeModel);
      } else if (evt.type === 'done') {
        if (typeof evt.reply === 'string' && evt.reply.trim()) {
          finalReply = clamp(evt.reply, 1200);
          params.onChunk?.(finalReply, activeModel);
        } else if (accumulated.trim()) {
          finalReply = clamp(accumulated, 1200);
        }
      } else if (evt.type === 'error') {
        throw new Error(
          typeof evt.error === 'string' && evt.error.trim()
            ? evt.error
            : 'EduHelp AI could not reply right now.'
        );
      }
    };

    while (true) {
      const { done, value } = await reader.read();
      if (value) {
        buffer += decoder.decode(value, { stream: !done });
        const parts = buffer.split(/\r?\n\r?\n/);
        buffer = parts.pop() || '';
        for (const part of parts) {
          processEventBlock(part);
        }
      }
      if (done) {
        buffer += decoder.decode();
        if (buffer.trim()) {
          processEventBlock(buffer);
        }
        break;
      }
    }

    const resolvedReply = (finalReply || clamp(accumulated, 1200)).trim();
    if (!resolvedReply) {
      throw new Error('EduHelp AI returned an empty response.');
    }

    return {
      reply: resolvedReply,
      model: activeModel,
    };
  }

  const data = (await response.json().catch(() => ({}))) as {
    reply?: unknown;
    model?: unknown;
    error?: unknown;
  };

  if (typeof data.reply !== 'string' || !data.reply.trim()) {
    throw new Error('EduHelp AI returned an empty response.');
  }

  const reply = clamp(data.reply, 1200);
  const model = typeof data.model === 'string' ? clamp(data.model, 64) : 'gemma-4-26b-a4b-it';
  params.onChunk?.(reply, model);

  return { reply, model };
}

export function getTodayAuditWindow(nowDate = new Date()): {
  dateKey: string;
  dayStartMs: number;
  dayEndMs: number;
} {
  const year = nowDate.getFullYear();
  const month = String(nowDate.getMonth() + 1).padStart(2, '0');
  const day = String(nowDate.getDate()).padStart(2, '0');
  const dateKey = `${year}-${month}-${day}`;
  const start = new Date(year, nowDate.getMonth(), nowDate.getDate(), 0, 0, 0, 0).getTime();
  const end = new Date(year, nowDate.getMonth(), nowDate.getDate(), 23, 59, 59, 999).getTime();
  return { dateKey, dayStartMs: start, dayEndMs: end };
}

export async function getStudyGroupById(groupId: string): Promise<StudyGroup | null> {
  const firestore = requireDb();
  try {
    const snap = await getDoc(doc(firestore, 'studyGroups', groupId));
    return snap.exists() ? (snap.data() as StudyGroup) : null;
  } catch {
    return null;
  }
}

export async function getStudyGroupDailyAudit(
  groupId: string,
  dateKey: string
): Promise<StudyGroupDailyAudit | null> {
  const firestore = requireDb();
  try {
    const snap = await getDoc(doc(firestore, 'studyGroups', groupId, 'dailyAudits', dateKey));
    return snap.exists() ? (snap.data() as StudyGroupDailyAudit) : null;
  } catch {
    return null;
  }
}

export async function runStudyGroupDailyAudit(params: {
  idToken: string;
  groupId: string;
}): Promise<StudyGroupDailyAudit> {
  const firestore = requireDb();
  const { dateKey, dayStartMs, dayEndMs } = getTodayAuditWindow();
  const existing = await getStudyGroupDailyAudit(params.groupId, dateKey);
  if (existing && existing.checkedMessagesCount > 0) {
    throw new Error('Today’s AI check has already been used for this circle (limit: 1 per day).');
  }
  const endpoint = resolveEduhelpEndpoint('/api/eduhelp');

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      mode: 'daily_audit',
      groupId: params.groupId,
      dateKey,
      dayStartMs,
      dayEndMs,
    }),
  });

  const data = (await response.json().catch(() => ({}))) as {
    dateKey?: unknown;
    checkedMessagesCount?: unknown;
    summary?: unknown;
    flaggedUsers?: unknown;
    model?: unknown;
    error?: unknown;
  };

  if (!response.ok) {
    throw new Error(
      typeof data.error === 'string' && data.error.trim()
        ? data.error
        : `Daily AI check failed (HTTP ${response.status}).`
    );
  }

  const flaggedUsers: StudyGroupAuditFlag[] = Array.isArray(data.flaggedUsers)
    ? data.flaggedUsers
        .filter((f): f is Record<string, unknown> => Boolean(f && typeof f === 'object'))
        .slice(0, 50)
        .map((f): StudyGroupAuditFlag => {
          const severity: StudyGroupAuditFlag['severity'] =
            f.severity === 'high' ? 'high' : f.severity === 'medium' ? 'medium' : 'low';
          return {
            userId: clamp(String(f.userId || ''), 128),
            displayName: clamp(String(f.displayName || ''), 80) || 'Member',
            severity,
            reason: clamp(String(f.reason || ''), 240),
            sampleMessages: Array.isArray(f.sampleMessages)
              ? f.sampleMessages.map((s) => clamp(String(s || ''), 140)).filter(Boolean).slice(0, 3)
              : [],
          };
        })
        .filter((f) => Boolean(f.userId && f.reason))
    : [];

  const checkedCount = Math.max(0, Number(data.checkedMessagesCount) || 0);
  const auditPayload = {
    id: dateKey,
    groupId: params.groupId,
    dateKey,
    checkedMessagesCount: checkedCount,
    summary: clamp(String(data.summary || 'Today’s chat check complete.'), 600),
    flaggedUsers,
    model: clamp(String(data.model || 'gemma-4-26b-a4b-it'), 64) || 'none',
    auditedAt: serverTimestamp(),
  };

  if (checkedCount > 0) {
    await setDoc(doc(firestore, 'studyGroups', params.groupId, 'dailyAudits', dateKey), auditPayload);
  }

  return {
    ...auditPayload,
    auditedAt: Date.now(),
  };
}

export async function moderateStudyGroupMember(params: {
  groupId: string;
  memberId: string;
  muteMinutes?: number | null;
  suspended?: boolean;
  reason?: string;
}): Promise<void> {
  const firestore = requireDb();
  const memberRef = doc(firestore, 'studyGroups', params.groupId, 'members', params.memberId);
  const updates: Record<string, unknown> = {
    moderatedAt: serverTimestamp(),
  };

  if (params.muteMinutes !== undefined) {
    updates.mutedUntil =
      params.muteMinutes && params.muteMinutes > 0
        ? Timestamp.fromMillis(Date.now() + params.muteMinutes * 60_000)
        : null;
  }
  if (typeof params.suspended === 'boolean') {
    updates.suspended = params.suspended;
  }
  if (params.reason !== undefined) {
    updates.moderationReason = clamp(params.reason, 240);
  }

  try {
    await updateDoc(memberRef, updates);
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `studyGroups/${params.groupId}/members/${params.memberId}`
    );
  }
}

export async function adminModerateStudyGroupChat(params: {
  groupId: string;
  chatDisabled?: boolean;
  muteMinutes?: number | null;
  note?: string;
}): Promise<void> {
  const firestore = requireDb();
  const groupRef = doc(firestore, 'studyGroups', params.groupId);
  const updates: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (typeof params.chatDisabled === 'boolean') {
    updates.chatDisabled = params.chatDisabled;
  }
  if (params.muteMinutes !== undefined) {
    updates.chatMutedUntil =
      params.muteMinutes && params.muteMinutes > 0
        ? Timestamp.fromMillis(Date.now() + params.muteMinutes * 60_000)
        : null;
  }
  if (params.note !== undefined) {
    updates.chatModerationNote = clamp(params.note, 240);
  }

  try {
    await updateDoc(groupRef, updates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `studyGroups/${params.groupId}`);
  }
}

export async function deleteStudyGroup(group: StudyGroup): Promise<void> {
  const firestore = requireDb();
  try {
    await deleteDoc(doc(firestore, 'studyGroups', group.id));
    await Promise.allSettled([
      group.inviteCode
        ? deleteDoc(doc(firestore, 'studyGroupInvites', group.inviteCode))
        : Promise.resolve(),
      deleteDoc(doc(firestore, 'users', group.creatorId, 'studyGroups', group.id)),
    ]);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `studyGroups/${group.id}`);
  }
}
