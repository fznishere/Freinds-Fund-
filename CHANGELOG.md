# Friends Fund — 2026-11-30 update

- Removed Firebase Storage initialization and the `VITE_FIREBASE_STORAGE_BUCKET` environment requirement. The app initializes Firebase Auth and Cloud Firestore only.
- Limited chat attachments to 350 KiB (350 × 1024 bytes) before encoding and added the explicit `File too large - max 350 KB allowed` validation message. Firestore attachment data URLs are separately capped at 700,000 characters in security rules.
- Kept existing Firestore `ff_` collections, financial calculations, transaction flows, and role checks intact; changed the two previously unconditional member-index document reads to require a verified signed-in user.
- Added shared premium visual tokens and consistent styling for dialogs, sheets, cards, forms, controls, dropdown options, and empty states.
- Repaired malformed route JSX and the missing active-flag initialization in the weekly reminder effect in `src/main.tsx`.
- Added the Android workflow requested for ZIP-based CI, five Firebase secrets, Node 22, Java 21, Android SDK 35, Capacitor sync, APK upload, and failure diagnostics.
