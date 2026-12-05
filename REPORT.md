# FRIENDS FUND — Final Correction Report

Date: 2026-12-03

## Verification summary

| Task | Status | Reason |
|---|---|---|
| A | **PASS** | `npm ci`, `npm run build`, `npm test`, and `npm run test:rules` all completed successfully. Build completed with only the existing large-chunk warning; unit tests: 13/13; Firestore rule tests: 12/12. |
| B | **PASS** | The member submit batch, Admin approve path, and Admin reject path match the final rules; the Firestore emulator verifies the exact client batch and both review flows. |
| C | **PASS** | The only executable `PushNotifications.register()` call is after the `isPushConfigured()` check; the notification flow is wrapped in try/catch and uses Local Notifications for permission. No `PushNotifications.requestPermissions()` path remains. |
| D | **PASS** | No `ThemeSelector`, `useAppTheme`, `APP_THEMES`, or `App appearance` reference remains under `src`. |
| E | **PASS** | No UI redesign or collection rename was made. The existing UI/features remain in the candidate source; only the missing existing logo asset, a stale test fixture, CI secret fallbacks, and a documentation placeholder were corrected. |

## Task B — Firestore write proof

`createPaymentClaim()` writes exactly four documents in one batch:

1. **`ff_payment_claims/{claimId}`** — `claimId` is generated with `doc(collection(db, COLLECTIONS.paymentClaims))`, therefore it is Firebase's 20-character auto ID. Fields are `memberUid`, `memberName`, `memberEmail`, `memberId`, `purpose`, `weekKey`, `loanId`, `penaltyId`, `targetKey`, `targetLockId`, `amount`, `utr`, `paidDate`, `status: 'pending'`, `createdAt`, `reviewedBy: ''`, `reviewedAt: null`, and `rejectReason: ''`. Rules require exactly these keys, an active member, enabled `ff_settings/payment`, matching profile identity, a 20-character alphanumeric claim ID, a 12-digit UTR, a valid target, and the pending state. See `firestore.rules` lines 196–218 and 694–710.

2. **`ff_utrLocks/{targetLockId}`** — a target lock with `kind: 'target'`, the generated claim ID, member UID, purpose, target key, UTR, and `createdAt`. Rules require the lock ID to equal the expected `target__{memberUid}__{purpose}__{target}` value, require the same pending claim in the atomic batch, and require matching purpose/target data. See `firestore.rules` lines 713–746.

3. **`ff_admin_notifications/{notificationId}`** — an auto-ID Admin notification with title `Payment Claim Review`, bounded body text, type `payment_claim_review`, the generated claim ID, `isRead: false`, and `createdAt`. Rules require the notification to point to the same pending claim created in the batch and permit creation by an active member. See `firestore.rules` lines 935–953.

4. **`ff_notificationEvents/{eventId}`** — an auto-ID event with `type: claim_submitted`, Admin recipient (`recipientRole: 'admin'`, empty `recipientUid`), route `/upi-review`, source path `ff_payment_claims/{claimId}`, source ID, `notified: false`, and `createdAt`. Rules require a valid event and the same pending claim to exist after the batch. See `firestore.rules` lines 887–933.

The client accepts any UTR that passes `validateUtr`; the rules enforce exactly 12 digits with `validUtr()`. The UTR is not the claim document ID and there is no separate UTR lock in the current client batch. This allows a repeated 12-digit UTR after a prior claim is no longer active while the target lock prevents duplicate pending payment for the same target.

For **Admin approval**, the client updates only `status`, `reviewedBy`, `reviewedAt`, and `rejectReason`, creates the `upi__{claimId}` ledger transaction and any purpose-specific contribution/loan/penalty update, creates a member notification event, and deletes the target lock. The rules require Admin identity, a pending claim, only those four claim-field changes, a verified ledger write tied to the approved claim, and deletion of the target lock after approval. The emulator approval test passed.

For **Admin rejection**, the client updates only the same four review fields, creates the member rejection event, and deletes the target lock. The rules require a non-empty rejection reason of at most 240 characters and the target lock to be deleted after the claim becomes rejected. The emulator rejection/retry test passed.

## Phone test required

On a real Android phone, sign in as an active Member, ensure Admin has enabled UPI payments, submit a current weekly payment with a valid 12-digit UTR, confirm the success state and that the Admin sees the claim in Claim Review, then reject it and confirm the target can be resubmitted with a different UTR. Submit another claim, verify the bank record as Admin, approve it, and confirm the member ledger/weekly status updates. Finally, install an APK without `google-services.json`, tap **Allow notifications**, and confirm the app stays open; on an APK built with FCM configuration, repeat and confirm registration does not close the app.

## Files changed

- `src/assets/logo.png` — restored the existing project logo omitted from the lean archive so the documented import and production build work.
- `tests/firestore.rules.test.ts` — corrected one stale fixture from a 21-character claim ID to a Firebase-compatible 20-character auto-ID-shaped value.
- `.github/workflows/android.yml` — removed embedded Firebase configuration fallbacks; CI now requires repository secrets and validates the secret-provided values.
- `Friends-Fund-final-update.diff` — removed the same embedded Firebase fallback values from the checked-in patch artifact.
- `CORRECTION-UPDATE.md` — replaced the repository-specific bucket example with a placeholder.
- `REPORT.md` — this report.
- `FINAL-FIRESTORE-RULES.md` — full final rules in a fenced code block.

`firestore.rules` and `firestore-rules.txt` are identical (SHA-256: `a004bda391dfcef8605147d33f30cfcbeb95303d79829090ebd7663cb8becf43`). No Firebase configuration values or credentials are included in the corrected project.
