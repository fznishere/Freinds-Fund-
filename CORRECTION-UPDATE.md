# FRIENDS FUND correction update

This repository contains the locally updated React/Vite + Capacitor app. The original theme, authentication, footer, existing contribution/loan/member flows, UPI claim service, and Help-request feature code were left in place.

## Changes in this update

- The shared top bar no longer has a Chat shortcut. A single app-level, role-aware bubble stack is rendered outside the routes: Admin sees Chat / UPI Claims / Help; members see Chat / Help. Badges subscribe to chat unread counts, pending claims, and open help requests. The stack fades while the page scrolls and is hidden on chat/help composer/detail routes.
- The Admin dashboard Quick actions includes Chat and its unread badge. The Admin Chats list has a Back button. Chat threads preserve whether they were opened from Chats or Members.
- Member cards use a compact 2×2 details grid and equal-width action controls; at widths under 360 CSS px the action controls become 2×2.
- Android back is handled by Capacitor in the React router. It closes common overlays first, returns from subroutes, routes tabs to Home, and uses a two-second double-back exit toast/exit. The old Java exit-confirmation dialog was removed.
- Chat attachments are now images only for new sends. Camera/gallery picks are resized to a maximum 1280 px and recompressed to JPEG at ≤1 MB; the UI has progress and retry behavior. New Firestore/Storage writes reject document attachments. Old attachment messages remain rendered as file chips. Chat image reads use authenticated Firebase Storage blobs.
- Admin Settings has a Firestore-backed weekly reminder card, fixed Monday/09:00–21:00 window, 1/3/5-hour intervals and live preview. Member devices subscribe to the settings and schedule repeating local notifications using their device's local time, Android notification/exact-alarm permission checks, and the Capacitor plugin's boot restore receiver.
- Updated `firestore.rules`, matching `firestore-rules.txt`, `storage.rules`, Android manifest permissions, and added `storage-cors.json`.

## Source mismatch discovered

The provided request says Help-request image uploads already use Firebase Storage. In the checked-out repository, `src/pages/HelpPages.tsx` and `src/services/helpRequests.ts` instead store Help attachment data URLs in Firestore (the relevant implementation is in `src/lib/help.ts`); there is no Help Storage path/helper to reuse. The correction preserves that existing Help pipeline and uses the app's existing chat Storage service/path for Chat. The image compression is performed in the Chat client before that upload.

## Weekly `skipPaid` behavior

A member app checks the current week's contribution when it opens/resumes or when the admin reminder document changes. If already paid and skipping is enabled, the app cancels the local reminder schedule. This is a device-local design without a paid backend/FCM. It cannot learn about a payment while the app process is closed; reopen the app to refresh the schedule. This also means a device that cancels after payment must reopen in a later week to recreate its repeating reminders. Validate this operational tradeoff against the intended member usage before release.

## Verification

- `npm ci --prefer-offline --no-audit --no-fund`: completed.
- `npm run build`: passed.
- `npm test`: passed.
- `npm run test:rules`: passed; 10 Firestore rules tests pass, including the new reminder write/read rules and image-only chat rules.
- `npx cap sync android`: passed; Capacitor discovered the Android local-notifications plugin and copied web assets.
- A physical-device test has not been done. Camera/gallery, Android back gestures, notification delivery/boot restore, exact alarms, and private Storage reads require Firebase deployment and device smoke tests.
- APK build was attempted with `bash gradlew assembleDebug` and failed before compilation: Gradle's Java toolchain at `/usr/lib/jvm/java-21-openjdk-arm64` does not provide `JAVA_COMPILER` (the environment has a JRE without `javac`). The wrapper also is not executable, so invoke it via `bash`. Install a full JDK (with `javac`) and Android SDK on the build machine, then run `npm ci`, `npm run build`, `npx cap sync android`, then `cd android && bash gradlew assembleDebug`. The debug APK output is `android/app/build/outputs/apk/debug/app-debug.apk`.

## Firebase deployment

Deploy both rules files to the correct project, then configure the bucket CORS:

```bash
firebase deploy --project insaneishere --only firestore:rules,storage

gcloud storage buckets update gs://your-project.firebasestorage.app --cors-file=storage-cors.json
```

Confirm the bucket name and Firebase project in Console before deploying. The app build still needs the repository's expected `VITE_FIREBASE_*` environment variables/secrets.
