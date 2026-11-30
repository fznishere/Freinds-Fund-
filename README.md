# FRIENDS FUND

A private, mobile-first cash ledger for a friends savings and loan group. It records cash that an Admin receives or hands over in person; it does not process payments or move money. The app uses React, TypeScript, Vite, Firebase Authentication, Cloud Firestore and Capacitor Android. No demo members or demo credentials are included.

## Before the app can sign in

No Firebase Web configuration was supplied, so `.env.example` contains blank values. Create a Firebase project on the Spark plan, register a Web app, enable **Authentication → Sign-in method → Email/Password**, and create **Firestore Database**. Copy the six values from the Firebase Web app configuration into a local `.env` file using the exact names in `.env.example`. Do not commit `.env`.

To start locally, use Node 22 and npm 10.9.9:

```sh
npm ci
cp .env.example .env
# Fill in your Firebase Web app values in .env
npm run dev
```

Build with `npm run build`. Run pure utility tests with `npm test`. Run the Firestore security tests against the local emulator with `npm run test:rules` (Java is required; tests use the `demo-friends-fund` emulator project, not production data).

## Firestore rules

The app's live limits are in the single `ff_settings/config` document. The first Admin setup writes default settings from `src/constants/config.ts`; the initial active-member cap is 50, and Admin may change it in Settings. Firestore Rules use the live values for the checks they can enforce. The app keeps money records append-only; a correction is a separately reasoned reversal entry. A borrower-specific `ff_loanLocks` record is created with each loan request, so two concurrent requests cannot both create an open loan; a witness rejection or full repayment releases the lock.

**Username lookup privacy trade-off:** because this app has no backend or Cloud Function, username login must look up the matching Firebase email before Firebase Auth can sign in. The `ff_memberIndex` rules allow only direct document gets and deny collection listing, as requested, but a person who guesses an exact username can retrieve its linked email/member ID. Do not use publicly guessable usernames. Passwords are never stored there. Fully hiding this mapping while supporting username/password login would require a trusted server-side lookup, which is outside the Firebase Spark-only scope. Use the app rather than manually editing Firestore loan, ledger or profile documents; Admin-only direct Firestore edits are not forced by rules to create matching audit/ledger records, while the normal app operations do so atomically.

From a phone browser, open Firebase Console → your project → **Firestore Database → Rules**, replace the editor contents with the full contents of `firestore.rules`, then select **Publish**. To deploy the included rules and the empty composite-index manifest from a computer with Firebase CLI access, run:

```sh
firebase use <your-firebase-project-id>
firebase deploy --only firestore:rules,firestore:indexes
```

`firestore.indexes.json` is intentionally empty: app queries use Firestore's automatic single-field indexes, so no composite index setup is expected.

## First Admin and first member

The Admin bootstrap is one-time and requires a verified Firebase Auth user. Because member self-registration is disabled, create the very first Auth user in Firebase Console → **Authentication → Users → Add user** (set a temporary password for the Admin). After putting the Firebase config into `.env` and publishing the rules, sign in in the app using **Admin Login**, complete email verification, then use **First Admin setup** once. The setup creates the Admin profile, `ff_settings/config`, and the permanent bootstrap record together. If setup was already completed, ask the existing Admin to add an account instead.

From the Admin Members screen, add each person with their name, phone, email, username and joined date; share the app-created Member ID privately. Members use **I was added by Admin** to activate an account, verify their email, and sign in. They cannot register an email that the Admin has not pre-registered. Deactivate former members; do not delete them.

Current member-edit scope: Admin can update name, phone, username, joined date and active/inactive status. Email is fixed after profile creation, and role is displayed but not editable; member-to-Admin promotion/email-change flows are not implemented in this no-backend version.

## GitHub Actions debug APK

The workflow is `.github/workflows/android.yml`. It runs on pushes to `main` and via **Actions → Build Android debug APK → Run workflow**. In the repository, open **Settings → Secrets and variables → Actions → New repository secret** and add these Firebase Web app fields (the values come from Firebase Console; never paste them in source files):

| GitHub Actions secret | Firebase Web config field |
| --- | --- |
| `VITE_FIREBASE_API_KEY` | `apiKey` |
| `VITE_FIREBASE_AUTH_DOMAIN` | `authDomain` |
| `VITE_FIREBASE_PROJECT_ID` | `projectId` |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | `messagingSenderId` |
| `VITE_FIREBASE_APP_ID` | `appId` |

The workflow fails and lists any missing secret. Once it succeeds, open its run, scroll to **Artifacts**, and download `friends-fund-debug-apk`. On Android, open the downloaded ZIP in Files, extract `app-debug.apk`, tap it to install, and allow installation from that file app if Android asks. This is a debug build for testing, not a Play Store release; it uses Gradle's debug signing and no custom release keystore.

If the repository source needs to be updated from the project ZIP on a phone, GitHub's mobile app does not reliably upload a complete source folder. Use the repository's Codespaces web editor from a mobile browser if enabled, upload the project ZIP, extract/replace its files in the workspace, then commit and push to `main`. Do not upload `.env` or any secret file.

For a computer with the project source, the usual build sequence is:

```sh
npm ci
npm run build
npx cap sync android
cd android && ./gradlew assembleDebug
```

## Firebase Authorized domain for the published web app

After the web app URL is published, open Firebase Console → **Authentication → Settings → Authorized domains** and add the published hostname (hostname only, no `https://` or path). Also keep the domain that Firebase created for the project. Email verification, reset-password and authentication links depend on the correct authorized domains.

## Project identity and asset note

Capacitor app ID: `com.friendsfund.app`; display name: `FRIENDS FUND`. The user-supplied portrait is used as the app logo, browser favicon, Android launcher icon and splash; no logo placeholder remains. The adaptive icon foreground preserves the full logo within its safe area. Capacitor Assets requires a 2732×2732 splash canvas, so the 1024px logo is centered at native resolution on that canvas.


## Latest mobile update

The supplied portrait is used as the app logo, browser favicon, Android launcher icon and splash artwork. The app uses a navy-black and blue/cyan palette. Android status-bar handling places app content below the system status icons; the sticky header adds safe-area padding and bottom navigation clears the gesture area. Admin Settings and Member Profile each have a full-width confirmed Log Out action at the bottom.

On the Cash history screen, Admins can create a PDF for all members or one selected member; a member can export only their own ledger. Choose From/To dates or This month, Last month, Last 3 months, This financial year or All time. PDF generation uses bundled Roboto fonts for the ₹ symbol. On Android, the generated file is written to app cache and opened in the native share sheet; on web it downloads normally. Date filtering is done on already-authorized client-side records and adds no Firestore index. Empty periods are stated in the PDF and export panel. This update adds PDF export; spreadsheet export is not included in this change.


## Update handoff

For the phone-based repository upload, exact Firebase Actions secret names, and APK download instructions, see [MANUAL-UPLOAD.md](./MANUAL-UPLOAD.md). Earlier upload attempts targeted a different repository name. The latest supplied GitHub screenshot shows `fznishere/Freinds-Fund`; the manual upload guide now uses that repository name. No push or APK build is performed from this chat. Existing automated workflow remains on manual dispatch and pushes to `main`; it validates six Firebase secrets, synchronizes Capacitor, assembles the debug APK and retains `friends-fund-debug-apk` for 14 days. This update does not add Excel export.


## 2026-11-13 reference-inspired UI update

On startup, a signed-out user sees two skippable, animated intro screens; an already signed-in user goes straight to the dashboard. The About screen names the project, lists `MD SHAHBAZ ALAM` as manager, and states that cash is handled in person. The Developer screen uses the requested `INSANE x 4SAKEN` title and supplied short copy. The app uses the supplied portrait everywhere; no placeholder, stock art or Floxy reference branding is used.

The refreshed theme is navy-black with blue-to-cyan accents, dark bordered cards and status colors retained. The 48px floating Help bubble opens the exact WhatsApp support link through Capacitor Browser and keeps clear of the bottom navigation on mobile. The footer reads `Powered by INS4N3 x 4SAKEN`; only the two names open the user-supplied Instagram URLs externally.

Android source files are `assets/icon-only.png`, `assets/icon-foreground.png`, `assets/icon-background.png` (1024×1024) and `assets/splash.png` (2732×2732 canvas required by Capacitor Assets, with the 1024px portrait centered without upscaling). The Android workflow runs `npx @capacitor/assets generate --android`, verifies launcher resources in five densities and checks the manifest references both launcher icon variants before building. The Browser and Camera plugins are synchronized by the existing `npm run cap:sync` step.

The requested repository still returned HTTP 404 to the connected GitHub account, so this UI update has not been pushed there and no new APK workflow artifact has been produced. The complete project ZIP and `MANUAL-UPLOAD.md` provide the phone-based update steps. WhatsApp/Instagram app dispatch and actual keyboard behavior still need confirmation on a physical Android phone.

## Private chat, profile photos and reversal update

The Member **Chat** screen and Admin **Chats** inbox provide private one-to-one realtime messages. Members can only read their own thread; Admins can read the inbox. Messages are append-only and limited to 1,000 characters. Admin member cards show unread message counts. Firestore rules bind thread updates to a new message in the same atomic write, and restrict each side to clearing its own unread counter.

Admin can add or change member profile photos from the device photo picker. Images are square-cropped JPEG Data URLs under 45 KB in Firestore. Private Admin/member chat attachments use Firebase Storage with authenticated reads and per-thread Storage rules. Members can see their own photo and the Admin's public name/photo. The `ff_memberDirectory/{uid}` records expose only first name and active/inactive status for member-facing witness selection. New claims and Admin edits synchronize automatically; the Admin Members and Loans screens repair missing directory entries from previously claimed profiles.

Corrections to a contribution stay append-only: **Mark Unpaid** adds a reasoned reversal record and safely updates the contribution state rather than editing a financial transaction. `firestore-rules.txt` is the plain-text duplicate of `firestore.rules` for phone-based Firebase Console upload. `npm run test:rules` covers six emulator scenarios, including photo limits, directory privacy, chat isolation and reversals; `npm test` covers six finance utility cases.

The last confirmed published web hostname was `friendsfund-ilqyjm8v.manus.space`. Add this hostname (without `https://`) under Firebase Authentication → Settings → Authorized domains if that is still the published app URL. The requested GitHub repository is currently inaccessible to the connected account (GitHub 404), so no APK artifact has been generated from this update.


## 2026-11-18 mobile layout and profile polish

The mobile app now uses one shared, safe-area-aware page container (maximum 640px), 15px body text, 24px page headings, 18px section headings, and bounded flexible rows. The signed-in header stays on one line with a 36px circular logo, a 40px chat button and a 40px profile avatar. All profile images use fixed circular sizes and crop/fallback behavior rather than natural image dimensions. Android WebView text zoom is explicitly set to 100%.

The Profile screen now shows a centered 96px avatar, photo camera badge, identity chips, read-only registered-detail rows, existing password controls, member chat and the existing confirmed Log Out action. On device, the photo sheet uses the Capacitor Camera plugin for camera and gallery, locally makes a centered JPEG crop/preview, and can remove a photo. A hidden file input is only used as the browser fallback. Member Weekly displays only the signed-in member's own status/history; the Admin collection-progress view remains unchanged. Member ledger totals remain scoped to that member and are labeled as personal. The 48px Help bubble sits 12px above mobile bottom navigation with extra scroll clearance.

The production TypeScript/Vite build passed, as did the six finance tests and six Firestore emulator scenarios. The Intro screens were visually rendered at 360×800, 390×844 and 430×932, and Login was smoke-tested in the session browser. Without signed-in Admin/Member test accounts or a physical Android phone, the authenticated-screen matrix, large browser-font matrix, precise document scroll-width measurements, camera permissions and real-device safe-area/keyboard behavior remain unverified. The repository continues to return GitHub 404 to the connected account, so the new source has not been pushed and no Actions APK artifact has been generated.


## Supplied feature snippet — integration status

The rating UI is integrated as a 1–5 star bottom sheet on Help & Support; submitting opens a prefilled WhatsApp message for the user to send. The existing configurable UPI launch, QR, 12-digit UTR claims and Admin verification are preserved. Chat now supports private image/document attachments through Firebase Storage with authenticated reads; the supplied hardcoded UPI ID/₹50 were not copied because payment details remain Admin-configured. See [FEATURE-INTEGRATION-NOTES.md](./FEATURE-INTEGRATION-NOTES.md) for the exact mapping and limitations.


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

## Theme and Android exit updates

The app includes seven selectable appearance themes (Midnight Blue, Ocean Blue, Purple Galaxy, Emerald Green, Sunset Orange, Royal Dark and Light Premium). Members can choose a theme from Profile; Admins can choose from Profile or Fund Settings. The choice is saved locally on that device and does not change other members' themes.

The Android system Back action displays a native confirmation dialog before exiting FRIENDS FUND. Normal in-app navigation remains available through the app's navigation controls.

## AutoPay status

The current build does **not** perform automatic weekly UPI debits. It supports direct UPI handoff, member UTR claims, Admin verification and local weekly reminders. A genuine recurring mandate requires an approved merchant/PSP integration, explicit mandate consent, a secure server scheduler and verified webhooks. See [docs/AUTOPAY.md](./docs/AUTOPAY.md).


## Private chat attachments (up to 10 MB)

Configure `VITE_FIREBASE_STORAGE_BUCKET` in the local `.env` file and as a GitHub Actions secret. Enable Firebase Storage for the same Firebase project, then deploy both `firestore.rules` and `storage.rules` (the Firebase CLI deploy command is `firebase deploy --only firestore:rules,storage`). Chat uploads use private Firebase Storage objects under `ff_chat_attachments/`; only the active member in that thread and an active Admin can read them. Allowed file types are JPG, PNG, PDF, TXT, DOC and DOCX. The app rejects files larger than 10 MiB.

## UPI AutoPay status

The weekly reminder is not an automatic debit. A real UPI mandate still requires an approved merchant/gateway integration, a trusted server-side scheduler, signed webhook verification and mandate lifecycle handling. Do not enable a fake client-side switch or claim that recurring debits are active until that provider integration has been configured and tested.
