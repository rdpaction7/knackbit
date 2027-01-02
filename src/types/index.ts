export type UserRole = 'member' | 'admin' | 'owner';
export type AccountStatus = 'active' | 'suspended';
export type SkillLevel = 'Beginner' | 'Intermediate' | 'Advanced' | 'Master';
export type CourseLevel = 'Beginner' | 'Intermediate' | 'Advanced';
export type ModerationStatus = 'pending' | 'approved' | 'rejected';
export type CourseStatus = 'draft' | 'pending' | 'approved' | 'rejected' | 'suspended';
export type SwapStatus = 'pending' | 'accepted' | 'rejected' | 'cancelled' | 'completed';
export type LeagueTier = 'Bronze' | 'Silver' | 'Gold' | 'Atelier';

export interface UserAccount {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  status: AccountStatus;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface PublicProfile {
  uid: string;
  username: string;
  displayName: string;
  bio: string;
  location: string;
  avatarUrl: string;
  learningGoals: string;
  interests: string[];
  skillsOffered: string[];
  skillsWanted: string[];
  coursesCount: number;
  swapsCompleted: number;
  xp: number;
  league: LeagueTier;
  profileAnimation?: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface SkillCategory {
  id: string;
  name: string;
  slug: string;
  description: string;
  sortOrder: number;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface SkillListing {
  id: string;
  ownerId: string;
  ownerName: string;
  title: string;
  category: string;
  description: string;
  level: SkillLevel;
  status: ModerationStatus;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface SwapRequest {
  id: string;
  fromUserId: string;
  fromUserName: string;
  toUserId: string;
  toUserName: string;
  offeredSkill: string;
  requestedSkill: string;
  note: string;
  status: SwapStatus;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface Conversation {
  id: string;
  participantIds: string[];
  participantA: string;
  participantB: string;
  participantAName: string;
  participantBName: string;
  lastMessage: string;
  lastSenderId: string;
  blockedBy: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  text: string;
  kind?: 'text' | 'video_swap' | 'lesson_invite';
  lessonId?: string;
  videoUrl?: string;
  videoKey?: string;
  videoFilename?: string;
  videoDurationSec?: number;
  swapTopic?: string;
  replyToId?: string;
  replyToSender?: string;
  replyToText?: string;
  createdAt: unknown;
}

export interface Course {
  id: string;
  creatorId: string;
  creatorName: string;
  title: string;
  description: string;
  category: string;
  level: CourseLevel;
  price: number; // 0 = free, 1..50 = paid SkillCoins
  thumbnailUrl: string;
  previewVideoUrl: string;
  assetUrl: string;
  assetFilename: string;
  syllabusSummary: string;
  status: CourseStatus;
  uniqueViewsCount: number;
  enrollmentsCount: number;
  rewardedMilestones: number;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface CourseChangeRequest {
  id: string;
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
  lessonsCount: number;
  status: ModerationStatus;
  reviewNote: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export type LessonContentType = 'video' | 'article' | 'document' | 'image' | 'audio';

export interface LessonAsset {
  id: string;
  name: string;
  url: string;
  size?: number;
  type?: string;
}

export interface CourseLesson {
  id: string;
  courseId: string;
  creatorId: string;
  order: number;
  title: string;
  contentType: LessonContentType;
  mediaUrl: string;
  altMediaUrl: string;
  filename: string;
  durationLabel: string;
  notes: string;
  isFreePreview: boolean;
  assets?: LessonAsset[];
  createdAt: unknown;
  updatedAt: unknown;
}

export interface Enrollment {
  id: string;
  courseId: string;
  courseTitle: string;
  creatorId: string;
  userId: string;
  pricePaid: number;
  originalPrice?: number;
  promoCode?: string;
  bundleId?: string;
  createdAt: unknown;
}

export interface Wallet {
  userId: string;
  balance: number;
  totalEarned: number;
  totalSpent: number;
  lastActionRef: string;
  updatedAt: unknown;
}

export type CoinTransactionType =
  | 'welcome_bonus'
  | 'course_purchase'
  | 'course_sale'
  | 'daily_streak'
  | 'creator_view_reward'
  | 'bounty_payout'
  | 'bounty_reward'
  | 'admin_grant'
  | 'admin_deduct';

export interface CoinTransaction {
  id: string;
  userId: string;
  type: CoinTransactionType;
  amount: number;
  balanceAfter: number;
  reason: string;
  relatedId: string;
  actorId: string;
  createdAt: unknown;
}

export interface StreakRecord {
  userId: string;
  currentStreak: number;
  longestStreak: number;
  lastClaimDate: string;
  claimHistory: string[];
  updatedAt: unknown;
}

export interface Report {
  id: string;
  reporterId: string;
  targetType: 'user' | 'course' | 'skill' | 'message' | 'study_group';
  targetId: string;
  reason: string;
  details: string;
  status: 'open' | 'resolved' | 'dismissed';
  createdAt: unknown;
  updatedAt: unknown;
}

export interface AppNotification {
  id: string;
  userId: string;
  type: 'swap' | 'message' | 'course' | 'reward' | 'system';
  title: string;
  body: string;
  read: boolean;
  relatedId: string;
  createdAt: unknown;
}

export interface AdminAuditLog {
  id: string;
  adminId: string;
  adminEmail: string;
  command: string;
  targetUserId: string;
  targetLabel: string;
  amount: number;
  beforeBalance: number;
  afterBalance: number;
  reason: string;
  createdAt: unknown;
}

export type BroadcastMode = 'header' | 'popup';
export type BroadcastFormat = 'text' | 'markdown' | 'sml';
export type BroadcastAudience = 'all' | 'guests' | 'members' | 'admins';
export type AnnouncementDraftStatus = 'draft' | 'published' | 'archived';

export interface PlatformBroadcast {
  id: BroadcastMode;
  mode: BroadcastMode;
  active: boolean;
  title: string;
  message: string;
  format?: BroadcastFormat;
  smlSource?: string;
  audience?: BroadcastAudience;
  pinned?: boolean;
  expiresAt?: string;
  authorId: string;
  revision: number;
  updatedAt: unknown;
}

export interface AnnouncementDraft {
  id: string;
  title: string;
  message: string;
  format: BroadcastFormat;
  smlSource: string;
  slot: BroadcastMode | 'both';
  audience: BroadcastAudience;
  pinned: boolean;
  expiresAt: string;
  status: AnnouncementDraftStatus;
  authorId: string;
  authorEmail: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export type CertificateLayoutStyle = 'classic-editorial' | 'modern-glass' | 'royal-crest';

export interface CertificateTemplate {
  id: string;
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
  updatedBy: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface CourseCertificateSetting {
  id: string;
  courseId: string;
  courseTitle: string;
  courseCategory?: string;
  certificateIdPrefix?: string;
  certificateEnabled: boolean;
  templateId: string;
  updatedBy: string;
  updatedAt: unknown;
}

export interface CourseProgress {
  id: string;
  courseId: string;
  creatorId?: string;
  userId: string;
  completedLessonIds: string[];
  totalLessons: number;
  completed: boolean;
  certificateId: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface Certificate {
  id: string;
  certificateCode: string;
  userId: string;
  studentName: string;
  courseId: string;
  courseTitle: string;
  courseCategory: string;
  creatorId?: string;
  creatorName: string;
  templateId: string;
  templateName: string;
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
  completedAt?: string;
  completionDate: string;
  revoked: boolean;
  issuedAt: unknown;
  updatedAt: unknown;
}

export type SkillVerificationStatus = 'pending' | 'approved' | 'rejected';

export interface SkillDemoVerification {
  uid: string;
  displayName: string;
  username: string;
  claimedSkills: string[];
  demoNotes: string;
  videoUrl: string;
  videoFilename: string;
  videoAssetId: string;
  releaseTag: string;
  status: SkillVerificationStatus;
  reviewNote: string;
  reviewedBy: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export type MemberRoleBadge = 'member' | 'moderator' | 'admin' | 'owner';

export interface VerifiedMember {
  uid: string;
  verified: boolean;
  roleBadge?: MemberRoleBadge;
  updatedAt: unknown;
}

export interface VideoSwapQuota {
  id: string;
  userId: string;
  dateKey: string;
  dailyLimitSeconds: number;
  secondsUsed: number;
  videosSwappedCount: number;
  updatedAt: unknown;
}

export type RatingTargetType = 'course' | 'skill' | 'user' | 'swap';

export interface Rating {
  id: string;
  targetType: RatingTargetType;
  targetId: string;
  targetOwnerId: string;
  raterId: string;
  raterName: string;
  score: number;
  comment: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface RatingSummary {
  average: number;
  count: number;
  breakdown: [number, number, number, number, number];
}

export type ScheduledVideoLessonStatus =
  | 'pending_acceptance'
  | 'scheduled'
  | 'completed'
  | 'cancelled'
  | 'declined';

export interface ScheduledVideoLesson {
  id: string;
  conversationId: string;
  proposedBy: string;
  proposedByName: string;
  partnerId: string;
  partnerName: string;
  participantIds: string[];
  topic: string;
  notes: string;
  scheduledDate: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  durationMinutes: number; // 15..120
  videoLink: string; // legacy field ('' for uploaded lessons)
  videoUrl?: string; // /api/tigris/presign-download?key=...
  videoKey?: string; // swap-videos/{conversationId}/...
  videoFilename?: string;
  startsAtMs?: number;
  endsAtMs?: number;
  runOnce?: boolean;
  acceptedBy?: string[];
  videoPlayedBy?: string[];
  status: ScheduledVideoLessonStatus;
  createdAt: unknown;
  updatedAt: unknown;
}

export type VideoServerProvider = 'b2' | 'archive';

export interface VideoServerSetting {
  id: 'videoServer';
  provider: VideoServerProvider;
  cfWorkerBaseUrl: string;
  updatedBy: string;
  updatedAt: unknown;
}

export interface CourseBundle {
  id: string;
  creatorId: string;
  creatorName: string;
  title: string;
  description: string;
  courseIds: string[];
  courseTitles: string[];
  discountPercent: number;
  originalPrice: number;
  bundlePrice: number;
  active: boolean;
  enrollmentsCount: number;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface CoursePromoCode {
  id: string;
  code: string;
  courseId: string;
  courseTitle: string;
  creatorId: string;
  discountPercent: number;
  maxUses: number;
  usedCount: number;
  expiresAt: string;
  active: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface CreatorFollow {
  id: string;
  creatorId: string;
  creatorName: string;
  followerId: string;
  followerName: string;
  createdAt: unknown;
}

export interface CourseWaitlistEntry {
  id: string;
  courseId: string;
  courseTitle: string;
  creatorId: string;
  userId: string;
  userName: string;
  notified: boolean;
  createdAt: unknown;
}

export interface LessonQuestion {
  id: string;
  courseId: string;
  lessonId: string;
  creatorId: string;
  authorId: string;
  authorName: string;
  authorAvatarUrl: string;
  parentId: string;
  body: string;
  isInstructorReply: boolean;
  isPinned: boolean;
  status: 'active' | 'hidden';
  createdAt: unknown;
  updatedAt: unknown;
}

export interface PublicPortfolioCertificate {
  certificateCode: string;
  courseTitle: string;
  courseCategory: string;
  creatorName: string;
  completionDate: string;
}

export interface PublicPortfolio {
  userId: string;
  displayName: string;
  username: string;
  avatarUrl: string;
  headline: string;
  bio: string;
  location: string;
  skillsOffered: string[];
  skillsWanted: string[];
  swapsCompleted: number;
  coursesCompleted: number;
  certificates: PublicPortfolioCertificate[];
  profileAnimation?: string;
  enabled: boolean;
  updatedAt: unknown;
}

// ---------------------------------------------------------------------------
// Skill Bounties & Request Board
// ---------------------------------------------------------------------------

export type BountyStatus = 'open' | 'in_progress' | 'completed' | 'cancelled';
export type BountyClaimStatus = 'pending' | 'accepted' | 'declined';

export interface SkillBounty {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatarUrl: string;
  title: string;
  description: string;
  category: string;
  rewardCoins: number; // 0 = skill trade / free, 1..100 = SkillCoins
  durationMinutes: number;
  status: BountyStatus;
  claimedById: string;
  claimedByName: string;
  claimsCount: number;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface BountyClaim {
  id: string;
  bountyId: string;
  claimantId: string;
  claimantName: string;
  claimantAvatarUrl: string;
  pitch: string;
  proposedEta: string;
  status: BountyClaimStatus;
  createdAt: unknown;
  updatedAt: unknown;
}

// ---------------------------------------------------------------------------
// Weekly Community Challenges
// ---------------------------------------------------------------------------

export type ChallengeStatus = 'active' | 'voting' | 'completed';

export interface CommunityChallenge {
  id: string;
  title: string;
  prompt: string;
  category: string;
  rewardCoins: number;
  startsAt: string; // YYYY-MM-DD
  endsAt: string; // YYYY-MM-DD
  status: ChallengeStatus;
  createdBy: string;
  createdByName: string;
  submissionsCount: number;
  winnerSubmissionId: string;
  winnerName: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface ChallengeSubmission {
  id: string;
  challengeId: string;
  authorId: string;
  authorName: string;
  authorAvatarUrl: string;
  title: string;
  description: string;
  linkUrl: string;
  votesCount: number;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface ChallengeVote {
  id: string;
  challengeId: string;
  submissionId: string;
  voterId: string;
  createdAt: unknown;
}

// ---------------------------------------------------------------------------
// Mentor Availability Calendar & Bookings
// ---------------------------------------------------------------------------

export interface AvailabilitySlot {
  dayOfWeek: number; // 0 = Sun .. 6 = Sat
  startTime: string; // HH:MM
  endTime: string; // HH:MM
}

export interface MentorAvailability {
  userId: string;
  displayName: string;
  avatarUrl: string;
  timezone: string;
  sessionMinutes: number;
  headline: string;
  enabled: boolean;
  slots: AvailabilitySlot[];
  updatedAt: unknown;
}

export type AvailabilityBookingStatus = 'pending' | 'confirmed' | 'declined' | 'cancelled';

export interface AvailabilityBooking {
  id: string;
  mentorId: string;
  mentorName: string;
  learnerId: string;
  learnerName: string;
  conversationId: string;
  topic: string;
  note: string;
  bookedDate: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  durationMinutes: number;
  status: AvailabilityBookingStatus;
  createdAt: unknown;
  updatedAt: unknown;
}

// ---------------------------------------------------------------------------
// Study Groups & Topic Circles
// ---------------------------------------------------------------------------

export type StudyGroupInvitePolicy = 'anyone' | 'owner_only' | 'disabled';

export interface StudyGroup {
  id: string;
  slug: string;
  name: string;
  topic: string;
  description: string;
  creatorId: string;
  creatorName: string;
  membersCount: number;
  messagesCount: number;
  lastMessage: string;
  lastSenderName: string;
  inviteCode?: string;
  invitePolicy?: StudyGroupInvitePolicy;
  chatDisabled?: boolean;
  chatMutedUntil?: unknown;
  chatModerationNote?: string;
  active: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface StudyGroupInvite {
  inviteCode: string;
  groupId: string;
  groupName: string;
  topic: string;
  description: string;
  creatorId: string;
  creatorName: string;
  active: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface UserStudyGroupRef {
  groupId: string;
  role: 'owner' | 'member';
  joinedAt: unknown;
}

export interface StudyGroupMember {
  userId: string;
  groupId: string;
  displayName: string;
  avatarUrl: string;
  role: 'owner' | 'member';
  inviteCode?: string;
  mutedUntil?: unknown;
  suspended?: boolean;
  moderationReason?: string;
  moderatedAt?: unknown;
  joinedAt: unknown;
}

export interface StudyGroupMessage {
  id: string;
  groupId: string;
  senderId: string;
  senderName: string;
  senderAvatarUrl: string;
  text: string;
  isAi?: boolean;
  aiModel?: string;
  replyToId?: string;
  replyToSender?: string;
  replyToText?: string;
  createdAt: unknown;
}

export interface StudyGroupAuditFlag {
  userId: string;
  displayName: string;
  severity: 'low' | 'medium' | 'high';
  reason: string;
  sampleMessages: string[];
}

export interface StudyGroupDailyAudit {
  id: string; // YYYY-MM-DD
  groupId: string;
  dateKey: string;
  checkedMessagesCount: number;
  summary: string;
  flaggedUsers: StudyGroupAuditFlag[];
  model: string;
  auditedAt: unknown;
}

export interface ChatTypingStatus {
  userId: string;
  displayName: string;
  typing: boolean;
  updatedAt: unknown;
}
