# SkillSwap Firestore Security Specification

## 1. Data Invariants
1. **Identity Isolation**: Private user records (`/users/{userId}` containing email) are readable only by the owner or verified admins. Public profiles (`/publicProfiles/{userId}`) contain zero PII.
2. **Authoritative Wallets**: Clients cannot arbitrarily modify `wallets/{userId}.balance`. Creation is locked to the exact `10` SkillCoin welcome bonus (`balance == 10, totalEarned == 10, totalSpent == 0`). Updates are permitted only for verified admins or atomic transactions coupled via `existsAfter` / `getAfter` to a valid `enrollment` (exact `course.price` deduction), a valid `rewardClaims` daily streak (`+2`), or a valid 50-unique-view creator milestone (`+1`).
3. **Immutable Ledger & Audit Trail**: `/coinTransactions/{txId}` and `/adminAuditLogs/{logId}` are strictly append-only (`update` and `delete` always denied).
4. **Participant-Only Messaging**: `/conversations/{conversationId}` and subcollection `/messages/{messageId}` strictly require `request.auth.uid in participantIds` (`participantIds.size() == 2`).
5. **Course Moderation & Purchase Integrity**: Public discovery only lists `courses` with `status == 'approved'` and `skills` with `status == 'approved'`. Free courses (`price == 0`) enroll with `pricePaid == 0`; paid courses (`1..50`) require an atomic wallet deduction matching `course.price` and prohibit creators from purchasing their own paid courses.
6. **Idempotent Views & Streaks**: Unique course views use deterministic IDs `{courseId}_{viewerId}` and daily streak claims use `{userId}_streak_{YYYY-MM-DD}`.
7. **Verified Admin Gate**: Admin privileges require either `/admins/{uid}` membership or a verified token email matching the authorized admin allowlist (`request.auth.token.email_verified == true`).
8. **Course Completion Certificate Gate**: Certificates (`/certificates/{certificateId}`) contain zero user PII and can only be minted atomically alongside a completed `/courseProgress/{courseId}_{uid}` record (`completed == true`, `completedLessonIds.size() >= totalLessons`) when `/courseCertificateSettings/{courseId}` does not disable certificates (`certificateEnabled != false`) and no prior `certificateId` exists on that course progress record. Templates and course certificate settings are admin-managed.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Shadow Field Injection on Profile**: Updating `/publicProfiles/{uid}` with an extra undocumented field `isAdmin: true`.
2. **Self-Granted SkillCoins**: Calling `updateDoc` on `/wallets/{uid}` to set `balance: 99999` without an atomic enrollment/claim.
3. **Spoofed Admin Email (Unverified)**: Authenticating with `email: "tanishqlalwani202@gmail.com"` and `email_verified: false` to read `/adminAuditLogs`.
4. **PII Blanket Read**: Signed-in User A calling `getDoc` or `getDocs` on `/users/{userB}`.
5. **Non-Participant Message Read**: User C calling `getDocs` on `/conversations/{convAB}/messages`.
6. **Free-Riding Paid Course Enrollment**: Creating `/enrollments/{paidCourseId}_{uid}` with `pricePaid: 0` when `course.price == 25`.
7. **Duplicate Daily Streak Claim**: Creating a second streak wallet increment for the same `YYYY-MM-DD` date key.
8. **Unapproved Course Public Read**: Unauthenticated or non-owner user reading `/courses/{pendingCourseId}` where `status == 'pending'`.
9. **Client Timestamp Forgery**: Creating a `/courses/{id}` document with backdated `createdAt` not equal to `request.time`.
10. **ID Poisoning / Resource Exhaustion**: Writing to `/skills/{1500_char_junk_id}` exceeding `isValidId` 128-char regex bounds.
11. **Ledger Tampering**: Owner attempting to `updateDoc` or `deleteDoc` on `/coinTransactions/{txId}`.
12. **Creator Self-Approval**: Course creator updating `/courses/{courseId}` to change `status` from `'pending'` to `'approved'`.
13. **Forged Incomplete Certificate**: Creating `/certificates/{certId}` without an atomic completed `/courseProgress/{courseId}_{uid}` document.
14. **Disabled-Course Certificate Minting**: Creating `/certificates/{certId}` when `/courseCertificateSettings/{courseId}.certificateEnabled == false`.
15. **Non-Admin Template Mutation**: Non-admin user creating or updating `/certificateTemplates/{templateId}` or `/courseCertificateSettings/{courseId}`.
16. **Progress Certificate Overwrite**: Updating `/courseProgress/{courseId}_{uid}` to swap an already-issued `certificateId` for a new one.

