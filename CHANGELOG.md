# Friends Fund update — 2026-12-02

- Replaced the Admin Home UPI and Help cards with stacked neon action bubbles above bottom navigation, including realtime pending badges.
- Standardized payment claims on `ff_upi_claims`; preserved duplicate UTR/target locks and atomic approval ledger updates, and added member-facing Firestore notifications for approval/rejection.
- Removed the App appearance controls and locked the app to Midnight Blue.
- Reduced private Admin↔Member chat attachments to 1 MB, added client-side image resize/compression (max 1280 px, JPEG quality 0.7), and enabled JPG, PNG, PDF, TXT, DOC, and DOCX validation on Android.
- Updated Firestore and Storage rules, Android permissions, and the Android CI source marker.
- Validation: `npm run build`, `npm test`, and `npm run test:rules` pass.

# Friends Fund — 2026-11-30 update

- Removed Firebase Storage initialization and the `VITE_FIREBASE_STORAGE_BUCKET` environment requirement. The app initializes Firebase Auth and Cloud Firestore only.
- Limited chat attachments to 350 KiB (350 × 1024 bytes) before encoding and added the explicit `File too large - max 350 KB allowed` validation message. Firestore attachment data URLs are separately capped at 700,000 characters in security rules.
- Kept existing Firestore `ff_` collections, financial calculations, transaction flows, and role checks intact; changed the two previously unconditional member-index document reads to require a verified signed-in user.
- Added shared premium visual tokens and consistent styling for dialogs, sheets, cards, forms, controls, dropdown options, and empty states.
- Repaired malformed route JSX and the missing active-flag initialization in the weekly reminder effect in `src/main.tsx`.
- Added the Android workflow requested for ZIP-based CI, five Firebase secrets, Node 22, Java 21, Android SDK 35, Capacitor sync, APK upload, and failure diagnostics.
