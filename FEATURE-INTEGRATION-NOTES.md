# FRIENDS FUND — supplied feature integration notes

This document describes how the supplied HTML/JavaScript snippet maps to this existing React + TypeScript + Firebase + Capacitor project. The project architecture is retained; the snippet must not be pasted as a standalone HTML page.

## Integrated in this source update

### Help & Support — 1–5 star rating sheet
- `src/pages/HelpPages.tsx` now opens a bottom-sheet rating dialog from **Rate This App**.
- The user selects 1–5 stars. **Send rating to Admin** opens WhatsApp with the selected rating in a prefilled message.
- The app does not claim that a rating was stored automatically. The user still has to send the WhatsApp message.

## Already implemented in the uploaded project (preserved)

| Supplied snippet feature | Existing implementation |
|---|---|
| Real one-to-one chat | `src/pages/ChatPages.tsx`, `src/services/chats.ts` — Firestore realtime listener, own Admin/member thread, unread counts and append-only text messages |
| Help/support attachments | `src/pages/HelpPages.tsx`, `src/services/helpRequests.ts`, `src/lib/help.ts` — validated image/PDF attachments on private help requests |
| UPI app launch | `src/pages/MemberPaymentPage.tsx`, `src/lib/upi.ts` — UPI URI generated from Admin-configured payment details; Capacitor AppLauncher on Android |
| QR create/save/share | `src/pages/MemberPaymentPage.tsx` — QR generated from the same configured UPI URI; native share sheet on Android and file download on web |
| 12-digit UTR validation | `src/lib/upi.ts` |
| Member payment claim | `src/services/paymentClaims.ts` — creates a pending claim; it does not mark the ledger paid |
| Admin verification | `src/pages/AdminPaymentReviewPage.tsx`, `src/services/paymentClaims.ts` — Admin checks bank evidence and approves/rejects; approval posts the ledger record |
| Firestore security | `firestore.rules` and `firestore-rules.txt` — rules for the project's `ff_` collections |

## Deliberate differences from the supplied snippet

1. **Do not hardcode `fznishere.wallet@phonepe` or ₹50.** The app uses the UPI ID, payee name, enable/disable switch and contribution amount configured by the Admin. This avoids sending members to an unverified or stale payment destination.
2. **Do not treat an opened UPI app as proof of payment.** The member submits a UTR; the Admin verifies it against their bank app/SMS. Only Admin approval records it in the ledger.
3. **Do not paste the Firebase Storage code into this app.** The current project does not rely on Firebase Storage for chat. Chat messages are text-only. Image/PDF attachments are supported in the Help Request flow, where size/type validation and Firestore rules are already part of the project. Adding chat-file uploads requires a separate Storage bucket, Storage security rules, message schema and UI; it is not represented as working here.
4. **The supplied emoji function is only a placeholder alert.** The existing chat composer does not claim to have an emoji-picker integration.
5. **The supplied rating alert did not persist ratings.** The integrated rating sheet sends a prefilled WhatsApp message only after the user chooses to send it.

## Configuration and safety

- Copy `.env.example` to `.env` locally and fill the Firebase Web app values. Never upload `.env`, private keys, service-role keys, or other credentials to GitHub.
- Set UPI details in the app's Admin Settings. Do not put personal UPI details into source code.
- Publish the matching `firestore.rules` to the correct Firebase project before testing features that write Firestore data.
- A successful build does not prove that Firebase is configured or that Android intents/permissions work on a physical device.

## Build and test

Use Node 22 and npm 10:

```sh
npm ci
npm run build
npm test
npm run test:rules
npm run cap:sync
```

`npm run test:rules` starts the Firestore emulator and requires Java. Test with non-production Firebase data first.

## GitHub upload

This ZIP is the complete source tree. Extract it and replace the repository working-tree files while preserving the `.git` directory. Review `git status` before committing. Do not upload `.env`, `node_modules`, `dist`, or build secrets. See `MANUAL-UPLOAD.md` for the Android-phone upload and APK workflow. The clone target was aligned to the repository shown in the supplied screenshot: `fznishere/Freinds-Fund`.


## Chat attachments deployment

The chat attachment implementation uses Firebase Storage with authenticated SDK reads (`getBlob`) rather than storing long-lived public download-token URLs. Firestore chat messages store the private Storage object path plus filename, MIME type and byte size. This prevents the message record from exposing a bearer download URL.

Before using chat attachments, deploy the Storage rules and configure bucket CORS for the app's WebView origin:

```bash
firebase deploy --only storage,firestore:rules
# Replace YOUR_BUCKET with the bucket from Firebase Console > Storage.
gcloud storage buckets update gs://YOUR_BUCKET --cors-file=storage-cors.json
```

The current Storage rules allow only the active Admin and the active member who owns that chat thread to read its files. The client enforces a 10 MB limit and a JPG, PNG, PDF, TXT, DOC or DOCX allowlist; the Storage rules enforce the same MIME/size limits.

The Admin Payment Requests screen now subscribes to Firestore changes and displays a live new-request indicator while that screen is open. Member payment request statuses also refresh live. This is an in-app real-time indicator, not an OS push notification; push delivery would require a deployed Cloud Function and FCM configuration.

The UPI QR now has separate Save and Share actions. Native Android saves a high-resolution PNG to Documents and uses the Android share sheet for sharing. Payment approval, UTR uniqueness, amount validation and ledger posting continue through the existing Admin-only review workflow.


## Subsequent implementation update — chat attachments and payment indicators

The earlier note that chat remained text-only is superseded by the latest source update. Chat now supports camera capture, gallery images, PDF/TXT/DOC/DOCX attachments, preview, 10 MB validation, upload progress, private Firebase Storage upload, and authenticated image/document retrieval. The file path and metadata are stored in Firestore; tokenized public download URLs are intentionally not stored, because they would act as bearer links and conflict with the private-chat requirement.

The Admin top bar now shows a pending-payment badge and links to `/upi-review`; that screen subscribes to payment claims in realtime. Member payment statuses also refresh live. This is an in-app indicator, not a push notification. UPI QR Save and Share are separate actions. The existing Admin-only approval flow and ledger writes remain in place.
