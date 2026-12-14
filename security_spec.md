# Linx Security Specification (Phase 0 — Payload-First TDD)

## 1. Data Invariants
1. **Address & Gate Code Isolation**: Street addresses and gate codes are NEVER stored in `/jobs/{jobId}`. They live exclusively in `/properties/{propertyId}` (host-only) and `/jobs/{jobId}/access/details` (readable only by `hostId` or the `assignedCleanerId` when `job.status` is `hired`, `on_the_way`, `arrived`, `completed`, or `paid`).
2. **Owner-Only User PII**: `/users/{userId}` holds email and personal settings and is strictly readable/writable only by `request.auth.uid == userId`. No `list` access exists.
3. **Solo Cleaner Integrity**: A cleaner can only create/update their own `/cleanerProfiles/{cleanerId}` where `cleanerId == request.auth.uid`.
4. **Master Gate on Subcollections**: `/jobs/{jobId}/access/{docId}`, `/jobs/{jobId}/bids/{bidId}`, and `/jobs/{jobId}/messages/{messageId}` all verify the parent `/jobs/{jobId}` via `get()`/`exists()`.
5. **Terminal State Locking**: Once a job reaches `cancelled`, no further client mutations are allowed. Once `paid`, the host may ONLY issue a single immutable direct gratuity (`tipAmount` 1..500, `tipNote` <= 200, `tippedAt`, `updatedAt`) if not previously tipped; all prices, statuses, and parties remain permanently locked.
6. **Tiered Job Updates**:
   - Host can reschedule (`scheduledDate`, `timeWindow`, `guestCheckoutNote`, `notes`), hire a cleaner (`assignedCleanerId`, `assignedCleanerName`, `agreedPrice`, `status: 'hired'`), mark `paid` (from `completed`, optionally including a first-time direct tip), send a one-time direct tip on `completed` or `paid` jobs (`tipAmount`, `tipNote`, `tippedAt`), or `cancelled` (from `open` or `hired`).
   - Assigned cleaner can ONLY advance live execution status (`hired -> on_the_way`, `on_the_way -> arrived`, `arrived -> completed`) with matching timestamps.
7. **Temporal Integrity**: All `createdAt` on create and `updatedAt` on create/update must strictly equal `request.time`.
8. **Verified Post-Completion Reviews (1:1 with Completed/Paid Jobs)**: `/reviews/{reviewId}` uses `reviewId == jobId` so a homeowner can publish at most one immutable review per job, strictly after `jobs/{reviewId}` exists, belongs to `request.auth.uid`, has `status in ['completed', 'paid']`, and `assignedCleanerId == incoming().cleanerId`.
9. **Host-Only Room & Focus-Area Photo Ownership**: `/jobs/{jobId}/photos/{photoId}` requires `hostId == request.auth.uid` matching the parent job, strictly bounds `roomLabel` (`<= 60`), `focusArea` (`<= 140`), `imageDataUrl` (`<= 240000`), and `sortOrder` (`0..5`), and prevents photo mutations once the parent job is `paid` or `cancelled`.
10. **Owner-Only Cross-Device Calendar Sync**: `/users/{userId}/calendarRules/{propertyId}` and `/users/{userId}/syncedCalendarEvents/{jobId}` are strictly scoped to `request.auth.uid == userId` with validated fields and server `updatedAt == request.time`.
11. **Immutable Append-Only Financial Ledger**: `/ledgerEntries/{entryId}` can ONLY be created by the job's `hostId` atomically or after payment/tip transition with `cleanerId == job.assignedCleanerId`, valid non-negative integer cents, and `createdAt == request.time`. Reads are strictly restricted to `hostId` or `cleanerId`. Updates and deletes are unconditionally blocked.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unverified Cleaner Snooping Address**: Cleaner not hired on `job_1` reads `/jobs/job_1/access/details` -> `PERMISSION_DENIED`.
2. **Shadow Field Injection on Job**: Host adds `isFeatured: true` ghost key to `/jobs/job_2` -> `PERMISSION_DENIED`.
3. **Cleaner Self-Hiring**: Cleaner attempts to update `assignedCleanerId` and `status: 'hired'` on an `open` job -> `PERMISSION_DENIED`.
4. **Status Shortcutting**: Hired cleaner tries to jump directly from `hired` to `paid` -> `PERMISSION_DENIED`.
5. **Terminal State Mutation**: Host tries to modify `agreedPrice` on a job whose `status` is already `paid` -> `PERMISSION_DENIED`.
6. **Identity Spoofing on Bid**: Cleaner A submits a bid with `cleanerId: "cleaner_B"` -> `PERMISSION_DENIED`.
7. **Cross-User PII Read**: User A attempts `get` on `/users/user_B` -> `PERMISSION_DENIED`.
8. **Cross-Host Property Read**: User A attempts `get` on `/properties/prop_owned_by_B` -> `PERMISSION_DENIED`.
9. **Resource Poisoning via Oversized ID**: Creating `/jobs/<200-char-id>` or invalid characters -> `PERMISSION_DENIED`.
10. **Oversized String / Array Denial-of-Wallet**: Creating a cleaner profile with 25 `serviceTowns` or 5000-char `bio` -> `PERMISSION_DENIED`.
11. **Backdated Timestamp Forgery**: Creating a job with client-forged `createdAt` instead of `request.time` -> `PERMISSION_DENIED`.
12. **Uninvolved Third-Party Message Injection**: User C posts a message to `/jobs/job_1/messages/m1` where User C is neither `hostId` nor `assignedCleanerId`/`invitedCleanerId` -> `PERMISSION_DENIED`.
13. **Premature Review Before Completion**: Host attempts to create `/reviews/job_open` when `jobs/job_open.status == 'open'` or `'hired'` -> `PERMISSION_DENIED`.
14. **Review Cleaner Spoofing**: Host attempts to submit a review for `job_paid` with a `cleanerId` that does not match `jobs/job_paid.assignedCleanerId` -> `PERMISSION_DENIED`.
15. **Post-Submit Review Tampering / Rating Out of Range**: Host attempts to update an existing review or submit `rating: 6` -> `PERMISSION_DENIED`.
16. **Third-Party or Oversized Job Photo Injection**: Non-host attempts to upload/delete a photo under `/jobs/{jobId}/photos/{photoId}` or upload an oversized `> 240000` payload -> `PERMISSION_DENIED`.
17. **Post-Job Tip Abuse / Clawback**: Host attempts to lower/remove an existing `tipAmount`, tip on an `open` job, tip `$1000`, or non-host attempts to write `tipAmount` -> `PERMISSION_DENIED`.
18. **Financial Ledger Tampering / Forged Cleaner Payout**: Third party or cleaner attempts to create, update, or delete `/ledgerEntries/entry_1`, or host attempts to log a ledger entry for an `open` job -> `PERMISSION_DENIED`.
19. **Cross-User Calendar Rule Snooping**: User A attempts `list` or `write` on `/users/user_B/calendarRules` or `/users/user_B/syncedCalendarEvents` -> `PERMISSION_DENIED`.
20. **Invalid US State Code Injection**: Writing `stateCode: "maine"` instead of `^[A-Z]{2}$` -> `PERMISSION_DENIED`.
