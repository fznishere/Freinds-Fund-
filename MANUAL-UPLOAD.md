# Upload FRIENDS FUND from an Android phone

The authorized GitHub connection could not access `fznishere/Freinds-Fund` (GitHub returned 404), so no push was made. This ZIP is a source project, not an APK.

## 1. Download and upload the source

1. Download `friends-fund-update.zip` from the chat and leave it in your phone's **Downloads** folder.
2. Install **Termux from F-Droid** (not the obsolete Play Store build), open it, and run:

   ```sh
   pkg update -y
   pkg install -y git gh unzip
   termux-setup-storage
   ```

   Accept Android's storage permission. Sign in to the GitHub account that owns or has write access to the repository:

   ```sh
   gh auth login -h github.com -p https -w
   ```

   Follow the one-time device-code instructions in the terminal/browser. Never send your code or password in chat.
3. Extract and clone the repository:

   ```sh
   mkdir -p ~/friendsfund-update
   unzip /storage/emulated/0/Download/friends-fund-update.zip -d ~/friendsfund-update
   gh repo clone fznishere/Freinds-Fund ~/friends-fund-android
   ```

   The repository name above follows the GitHub screenshot supplied in this conversation (`fznishere/Freinds-Fund`). If GitHub reports “Not Found”, confirm the exact capitalization/spelling and that the signed-in account has write access.
4. Copy the extracted project over the cloned working tree, preserving Git history and leaving any ignored local `.env` alone:

   ```sh
   cp -a ~/friendsfund-update/. ~/friends-fund-android/
   cd ~/friends-fund-android
   git status --short
   ```

   Check that `.env`, Firebase secrets, `node_modules`, and `dist` are not listed. Then commit and push:

   ```sh
   git add -A
   git commit -m "Update FRIENDS FUND Android app"
   git push origin main
   ```

## 2. Add Firebase secrets (required before an APK build)

In the repository on GitHub, open **Settings → Secrets and variables → Actions → New repository secret**. Add each exact secret name below, with its value copied from the Firebase project's **Web app config**. Do not add quotes or commit these values to files.

| GitHub Actions secret | Firebase Web config field |
|---|---|
| `VITE_FIREBASE_API_KEY` | `apiKey` |
| `VITE_FIREBASE_AUTH_DOMAIN` | `authDomain` |
| `VITE_FIREBASE_PROJECT_ID` | `projectId` |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | `messagingSenderId` |
| `VITE_FIREBASE_APP_ID` | `appId` |

## 3. Run and download the APK

The source workflow runs `npm run cap:sync` (which builds the web files and syncs the Capacitor plugins) and `./gradlew assembleDebug`, then uploads an artifact named `friends-fund-new-apk-<run number>`.

After pushing, open the repository's **Actions** tab, choose **Build Android debug APK**, and select **Run workflow** if a push did not start it automatically. Wait for a green completed run, open that run, and download **friends-fund-new-apk-<run number>** under Artifacts. Android downloads it as a ZIP; extract `app-debug.apk`, tap it, and approve installation if Android asks. A debug APK is for testing, not a Play Store release.

## 4. Publish Firestore rules from the phone

1. In Files, extract `friends-fund-update.zip`, then open the extracted `firestore-rules.txt` using a text editor. Use **Select all → Copy**.
2. In your phone browser, open Firebase Console and select the same project used by the app. Go to **Firestore Database → Rules**.
3. Select all text in the Rules editor, paste the copied rules, and tap **Publish**. **You must publish these rules** or members can receive Firestore permission errors. Do not paste `firestore-debug.log` or edit the rules by hand. The identical rules are also included as `firestore.rules` in the project ZIP.
4. No composite index needs to be created; `firestore.indexes.json` is intentionally empty.

## 5. Deploy chat attachment Storage rules


## 6. Authorized domain and first setup

In Firebase Console, open **Authentication → Settings → Authorized domains** and add `friendsfund-ilqyjm8v.manus.space` (hostname only, no scheme or path) if that remains the published FRIENDS FUND address. Keep the Firebase-provided domain too.

Create the very first Firebase Authentication user in **Authentication → Users → Add user**. Sign in to FRIENDS FUND with that verified email, choose **First Admin setup**, and complete the one-time bootstrap. The Admin then adds members from the Members screen. Each invited member signs up with the already-added email, verifies it, and taps **I was added by Admin**. Do not manually create Admin/member documents; the app creates the protected documents and audit records.


## Updated Android APK workflow

The updated `.github/workflows/android.yml` builds from project files at the repository root when `package.json` is present. If the repository contains only ZIP uploads, it extracts `friends-fund-integrated-with-android-workflow.zip`, then `friends-fund-integrated.zip`, then `friends-fund-update (3).zip`, and finally the highest version-sorted `friends-fund-update*.zip` available. It requires the six `VITE_FIREBASE_*` GitHub Actions secrets listed in the workflow, runs `npm ci`, `npm run cap:sync`, and `./gradlew assembleDebug`, then uploads the debug APK as a 14-day Actions artifact.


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
