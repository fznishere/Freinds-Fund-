# Database migration notes

No Firestore collection names, document identifiers, financial fields, contribution calculations, loan calculations, UPI claim states, or transaction workflows were intentionally migrated.

## Firebase configuration

Remove `VITE_FIREBASE_STORAGE_BUCKET` from local `.env` files and GitHub Actions secrets. The application now initializes Firebase Auth and Cloud Firestore only; no Firebase Storage instance is created or exported.

## Chat attachments

New chat attachments remain in the existing Firestore path `ff_chats/{memberUid}/files/{fileId}` and retain the existing `dataUrl`, `contentType`, `size`, `fileName`, and `createdAt` fields. The app now rejects original files larger than 350 KiB before base64 encoding. Firestore rules reject data URLs over 700,000 characters. Existing attachment metadata and legacy `storagePath` fields are not rewritten by this update.

## Security rules

The existing `ff_` rules are retained. Unconditional `get` access on `ff_memberIndex` was restricted to verified authenticated users. Existing Admin/member role checks and validation rules remain in place. Deploy `firestore.rules` with the Firebase CLI after reviewing the rules against the active project.
