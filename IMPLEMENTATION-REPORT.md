# FRIENDS FUND follow-up implementation report

**Workspace:** `/home/ubuntu/friends-fund`  
**Firebase project:** `insaneishere` (client config supplied by the user); billing plan could not be verified.  
**Publication:** no GitHub push, Firebase deployment, workflow run, or physical-device installation was performed.

## Item-wise status

### 7 — Android back handling: DONE

There is one global Capacitor `App.addListener('backButton')` handler in `src/main.tsx`; it dismisses a detected overlay first, returns from routes/tabs, shows “Press back again to exit” on the first Home press, and exits on the second press inside two seconds. Listener cleanup and registration state are exposed to Diagnostics. Android predictive-back handling is enabled in `android/app/src/main/AndroidManifest.xml`. The pure state-machine tests cover overlay, sub-screen, bottom-tab, first/second press, and timeout cases. Automated result: 4/4 back tests passed. The debug APK now builds successfully; Android runtime gestures still need phone verification through Diagnostics because this sandbox has no emulator or physical device.

### 9A — Monday reminders and closed-app push: PARTIAL

The client schedules explicit local notification instances for the next four Mondays, uses the high-importance “Weekly reminders” channel, requests notification/exact-alarm permissions, reschedules from reminder settings, and cancels paid-week slots when the signed-in member’s Firestore contribution listener observes payment. The Android manifest declares notification, exact-alarm, and boot permissions; the installed Capacitor Local Notifications plugin manifest supplies its boot-restore receiver. A friendly post-login prompt and a battery-settings action are included. The Settings helper text discloses that reminders already scheduled may still fire while the app is closed after payment.

For server delivery, the implementation uses the GitHub Actions route: `.github/workflows/weekly-reminders.yml` and `scripts/send-weekly-push.mjs`. It checks the 1/3/5-hour slot in India time, subscribes current active member tokens to the `members` topic, excludes paid members when `skipPaid` is set, and makes failed slots retryable. Local and FCM notifications share a per-slot Android tag.

**Why PARTIAL:** the Firebase CLI has no authenticated account (`npx firebase login:list` returned “No authorized accounts”), so the Firebase billing plan could not be checked. GitHub Actions, secrets, FCM delivery, and on-device exact alarms have not been configured or exercised. GitHub scheduled runs can be delayed or dropped, and this script skips a slot if it is more than ten minutes late.

### 9B — Event notifications: PARTIAL

Client Firestore listeners create foreground local notifications; notification events cover submitted, approved, and rejected UPI claims, Help requests, chats, loan outcomes, and recorded penalties. Tap routes are carried through local and push notifications. `.github/workflows/event-notifications.yml` polls every five minutes and `scripts/send-event-pushes.mjs` claims pending outbox events, sends to the recipient’s current FCM tokens, and marks successful events delivered. Local and FCM events use the same event tag, with best-effort de-duplication in local storage.

**Why PARTIAL:** these files are present but have not been pushed to an authorized GitHub repository, configured with credentials, or run against a live Firebase project. Closed-app delivery is therefore not yet proven. GitHub Actions delivery may take several minutes and is not real-time.

### 12 — Help-style chat images: DONE

Chat uses the existing Help photo compression pipeline. New messages are image-only, compressed to a maximum side of 1280 pixels and approximately 450 KiB before data-URL expansion, and saved directly in Firestore with image data and dimensions; there is no new Storage upload path. Camera, gallery, image viewer, close control, progress, retry, non-image rejection, and legacy attachment rendering are implemented. Rules constrain image data and dimensions and preserve participant/Admin access.

Automated Firestore emulator coverage passes for member image-send/Admin read and denial of another member’s read. The same suite denies an image wider than the allowed maximum. Help request image data is also verified readable to the Admin while another member is denied.

### 13 — UPI claim and authorization flows: DONE

UTRs are validated as exactly 12 digits, with no bank or UTR uniqueness checks. Claims use random Firestore document IDs; the target lock prevents only a second pending claim for the same member/payment target. Approval creates the weekly transaction and contribution record and removes the pending lock. Rejection records the reason, unlocks the target, and permits a retry with the same UTR. Member self-approval and cross-member claim/chat reads are denied by rules.

Automated Firestore emulator coverage includes valid/repeated UTRs, invalid-length UTR, pending duplicate-target denial, claim visibility to Admin, approval plus ledger/contribution writes, rejection and retry, member self-approval denial, Help image access, Chat image access, and cross-member isolation. The test exercises the Firestore transaction/batch and security-rule contract, not a full tap-by-tap Android UI session.

### D — In-app Diagnostics: PARTIAL

Diagnostics is linked from Admin Settings and Member Profile and displays notification permission, exact alarm, battery optimization, scheduled reminders and next three times, FCM token presence, back-handler registration, camera/gallery permissions, and Firestore read status. It includes actions to open battery settings, send an immediate notification, schedule a one-minute test reminder, request permissions, and test the camera/gallery picker.

**Why PARTIAL:** the screen compiles, is wired into the app, and is included in the debug APK, but live device permission states, FCM token registration, alarm firing, and camera/gallery behavior have not been tested on an Android emulator or phone. Firebase credentials are also not configured here.

## Validation performed

- `npm run build`: **passed** (`tsc -b` and Vite production build); Vite reports the pre-existing large-chunk warning (main JS bundle approximately 3.42 MB before gzip).
- `npm test`: **passed** — 2 files, 13 tests (4 back-state tests and 9 finance tests).
- `npm run test:rules`: **passed** — Firestore emulator, 1 file, 11 tests; all 11 passed. Expected permission-denied log lines are produced by intentional `assertFails` security tests.
- `npx cap sync android`: **passed**; 9 Capacitor Android plugins synced.
- `node --check scripts/send-weekly-push.mjs` and `node --check scripts/send-event-pushes.mjs`: **passed**.
- `firestore.rules` and `firestore-rules.txt`: **identical**.
- `bash android/gradlew -Pandroid.aapt2FromMavenOverride=/tmp/armtools-35.0.1/aapt2 assembleDebug --no-daemon`: **passed** after installing the API 35 Android platform and using a checksum-verified Linux ARM64 AAPT2 binary. The binary came from the [Commit451 ARM64 build-tools 35.0.1 release](https://github.com/Commit451/android-arm-build-tools/releases/tag/platform-tools-35.0.1); the archive SHA-256 was `a6a8d0fbc40bf42dddd88ebd336c4f5c71d638dbd760e239fff93c15445ecc84`. `npx cap sync android` also passed immediately before the build.
- The user-provided Firebase client config was saved in ignored `.env.local`; `git check-ignore` confirms it is not tracked. Production build and Capacitor sync both passed with that config, and the copied JavaScript assets contain the expected project ID, auth domain, and API-key string. No values were printed during verification.
- The Firebase-configured debug APK exists at `android/app/build/outputs/apk/debug/app-debug.apk`; size **17,744,190 bytes**; SHA-256 `1be60092f759d86da87410c53237912e5039175610f1b5f1aa85bc912bce1e11`. Firebase sign-in with a real account, deployment, GitHub Actions execution, and device/emulator UI checks have not been performed.

## Manual Firebase and GitHub Actions setup

1. In Firebase Console, select the FRIENDS FUND project and open **Project settings → Usage and billing**. Confirm whether it is on Blaze. If Blaze is active, review whether scheduled Cloud Functions are preferable before deploying; this workspace could not verify the plan. The source currently contains the GitHub Actions alternative.
2. In Firebase Console, open **Project settings → Service accounts** and generate a private key for a service account with only the required Firestore read/write and Firebase Cloud Messaging send permissions. Keep the JSON private; do not commit it to the repository.
3. In GitHub on the repository containing these files, open **Settings → Secrets and variables → Actions → Secrets → New repository secret**. Name it `FIREBASE_SERVICE_ACCOUNT_JSON` and paste the entire service-account JSON document as the secret value.
4. Under **Settings → Secrets and variables → Actions → Variables → New repository variable**, set `FIREBASE_PROJECT_ID` to the Firebase project ID. Ensure Actions are enabled for the repository and that the workflow files are present on the default branch. The credentials and workflows are not configured by this workspace.
5. Confirm Firestore rules are deployed to the intended Firebase project before enabling client features. After the workflows are installed, use GitHub’s **Actions** tab and `workflow_dispatch` for a controlled test. The scheduled weekly job is hourly on Monday UTC times that map to 09:00–21:00 India time; the event worker is scheduled every five minutes. GitHub can delay or drop scheduled runs.

## Phone verification steps

1. Install the debug APK after building it (steps below), sign in, and accept or defer the notification prompt. To verify local setup later, open **Admin → Settings → Diagnostics** or **Member Profile → Diagnostics**.
2. In Diagnostics, check notification permission, exact alarm, battery optimization, FCM token, back-handler status, camera/gallery, and Firestore. Tap **Allow background activity** and follow Android’s battery-optimization settings screen if desired.
3. Tap **Send test notification now**, then **Schedule test reminder in 1 minute**. Tap **Test image pick** and verify the Android camera/gallery chooser opens. On the same screen, confirm pending reminder count and the next three fire times.
4. To test back navigation, open a chat/image viewer or another dialog and press Android back to close it. Open a detail route and press back to return. On Home, press back once for the toast, then again within two seconds to exit. Diagnostics should report **Back handler registered: yes**.
5. To validate chat images, send one from a member account and open it from Admin chat; try a non-image file and verify the “Only images” validation. For UPI, submit a 12-digit UTR, approve or reject it from Admin review, and verify the member’s status/ledger. Reuse a UTR for another unpaid target and confirm it is allowed; a second pending claim for the same member and target should be blocked.

## Android APK build and install

Install Android Studio or Android SDK command-line tools, API platform 35 and Android build tools, plus JDK 21. On ARM64 Linux, an AOSP-based ARM64 AAPT2 may be required because Google’s SDK AAPT2 is not available for this host architecture. This task used the [Commit451 ARM64 35.0.1 release](https://github.com/Commit451/android-arm-build-tools/releases/tag/platform-tools-35.0.1). Set `ANDROID_HOME` or `ANDROID_SDK_ROOT` to the SDK location and accept SDK licenses. To download and verify the AAPT2 archive on ARM64 Linux:

```bash
curl -fL 'https://github.com/Commit451/android-arm-build-tools/releases/download/platform-tools-35.0.1/android-build-tools-35.0.1-linux-arm64-20260521.tar.xz' -o /tmp/android-build-tools-35.0.1-linux-arm64.tar.xz
echo 'a6a8d0fbc40bf42dddd88ebd336c4f5c71d638dbd760e239fff93c15445ecc84  /tmp/android-build-tools-35.0.1-linux-arm64.tar.xz' | sha256sum -c -
mkdir -p /tmp/armtools-35.0.1
tar -xJf /tmp/android-build-tools-35.0.1-linux-arm64.tar.xz -C /tmp/armtools-35.0.1
npm ci
npm run build
npx cap sync android
cd android
bash gradlew -Pandroid.aapt2FromMavenOverride=/tmp/armtools-35.0.1/aapt2 assembleDebug --no-daemon
```

The output is `android/app/build/outputs/apk/debug/app-debug.apk`. This task produced and verified that file. To install it with Android platform-tools on a connected device or emulator:

```bash
adb devices
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

The Gradle wrapper is not executable in the repository, so invoke it through `bash`. The downloadable APK is delivered separately from the source archive. Install only on a test device you control; because it is a debug build, Android may require allowing installation from the app used to open the downloaded file.
