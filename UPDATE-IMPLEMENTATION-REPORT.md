# FRIENDS FUND — Professional UI/UX and Functional Update

## Existing project preserved

This update is based on the supplied Friends Fund project source. It retains the existing React/Vite app, Capacitor Android wrapper, authentication/profile model, existing chat threads/history, payment settings, UTR claim model, Admin review and ledger transaction logic, navigation, and APK workflow.

## Implemented

- Help & Support: safe-area-aware top spacing; rating sheet remains tap-triggered; selected star count is announced before opening the existing WhatsApp feedback destination.
- Chat: full-height responsive conversation layout; emoji picker; camera capture; gallery and document pickers; attachment preview/removal; 10 MB/type validation; upload progress; Firebase Storage upload; private attachment retrieval; image previews and document open/download cards.
- Payment: retained Admin-configured UPI intent and amount logic; separate high-resolution QR Save and native Share actions; member payment claim statuses refresh live.
- Admin requests: pending UPI claims refresh live; Admin top bar displays a pending count and direct link to `/upi-review`. Existing approve/reject and atomic ledger logic are unchanged.
- Android: `adjustResize` added for keyboard handling; existing UPI scheme query retained.
- Firebase: Firestore message rules allow validated attachment metadata; new `storage.rules` restricts chat file access to the active Admin and the active member who owns that thread; `firebase.json` references Storage rules; `firestore-rules.txt` mirrors `firestore.rules`.

## Important security/design choice

The Firestore message stores a Storage object path, filename, MIME type and size, not a tokenized public download URL. Chat attachment reads use Firebase Storage SDK authentication (`getBlob`) so Storage rules can enforce access. Bucket CORS must be configured using `storage-cors.json` for the app WebView origin.

## Required Firebase deployment

1. Select the correct Firebase project.
2. Deploy rules: `firebase deploy --project YOUR_FIREBASE_PROJECT_ID --only firestore:rules,storage`.
3. Configure bucket CORS: `gcloud storage buckets update gs://YOUR_STORAGE_BUCKET --cors-file=storage-cors.json`.
4. Ensure the six `VITE_FIREBASE_*` GitHub Actions secrets already used by the APK workflow are configured.

The Admin payment indicator is realtime in-app while the application is connected. It is not an OS push notification; push delivery requires Cloud Functions and FCM configuration.

## Files changed or added

- `src/firebase.ts`
- `src/types.ts`
- `src/services/chats.ts`
- `src/pages/ChatPages.tsx`
- `src/pages/HelpPages.tsx`
- `src/pages/MemberPaymentPage.tsx`
- `src/services/paymentClaims.ts`
- `src/pages/AdminPaymentReviewPage.tsx`
- `src/components.tsx`
- `src/styles-professional.css`
- `firestore.rules` and synchronized `firestore-rules.txt`
- `storage.rules` (new)
- `storage-cors.json` (new)
- `firebase.json`
- `android/app/src/main/AndroidManifest.xml`
- `README.md`, `MANUAL-UPLOAD.md`, `FEATURE-INTEGRATION-NOTES.md`

## Verification status

JSON and Android manifest XML parse successfully. A TypeScript syntax pass reported no syntax diagnostics. A full `npm run build` and automated test run could not be completed in this environment because `npm ci` repeatedly timed out while downloading dependencies from the npm registry. Run `npm ci`, `npm run build`, `npm test`, and `npm run test:rules` in GitHub Actions or a network-enabled development environment before installing this APK. Real camera, Android share-sheet, UPI chooser, keyboard and Storage access must also be smoke-tested on a physical Android device after Firebase rules/CORS deployment.


## 2026-11-30 user-requested update

- [x] Added seven selectable appearance themes and local persistence. Theme selection is available to members in Profile and to Admins in Profile/Fund Settings.
- [x] Added an Android native system-Back exit confirmation dialog.
- [x] Clarified the existing weekly notification is a reminder only, and added a visible AutoPay-unavailable status for members.
- [ ] Genuine UPI AutoPay is not implemented: no approved merchant/PSP account, mandate API, webhook credentials or server scheduler were supplied. This build does not debit money automatically.
- [ ] Full build and automated tests could not be run because npm dependencies were unavailable in the execution environment (npm registry install timed out; offline cache lacks the Capacitor Local Notifications package).
- [ ] Physical-device Back behavior, all seven theme layouts, camera/gallery uploads and Firebase Storage/CORS must be smoke-tested on Android after deployment.
