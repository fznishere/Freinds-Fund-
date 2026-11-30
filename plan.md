# FRIENDS FUND — implementation plan

## Scope and approach

Build the requested mobile-first React + TypeScript + Vite + Tailwind app, using HashRouter, Firebase Authentication and Cloud Firestore (Spark plan), and Capacitor Android source. All Firebase SDK operations are isolated in `src/services/`. Keep the financial defaults in exactly one TypeScript constants file and store editable operational settings at `ff_settings/config`; each new record snapshots the applicable limits/dates so later changes do not rewrite history. The app records only in-person cash received or handed over; it does not transfer money.

Firebase config values remain supplied through protected build environment / local `.env`; never store them in source. The user has now supplied the portrait used as the app logo, favicon, Android launcher icon and padded splash artwork. Until valid Firebase values are configured for the target web/APK builds, live authentication and real-fund data remain unverified. Firestore rules are tested separately against the local demo-project emulator and do not touch production data.

Use a rules-enforced one-time bootstrap batch, admin-created member records with pre-registration indexes, email/password auth and verified-email claims. Transactions are immutable ledger entries. Store per-record snapshots for contribution amount, loan limit, repayment days, and penalty amount. Witness decisions are stored per witness and displayed as a derived overall state because there is no Cloud Functions backend. Compute days-left/overdue from the actual cash-handover date, with the due date valid through the end of that calendar day. Include unit tests for penalty math, ledger math and validation, plus emulator rules tests and config. For Android, use Capacitor StatusBar with overlay disabled plus CSS safe-area insets. Generate PDF ledgers client-side with bundled Roboto glyphs for ₹; members export only their own permitted transactions, while Admin can export the complete fund ledger or a selected member, and Android saves to cache then opens the native share sheet.

## Project structure

- `src/constants/config.ts` — the sole defaults/constants file: app identity, currency, collection prefix, default settings and footer.
- `src/firebase.ts` — browser/Capacitor Firebase initialization and persistence.
- `src/services/` — Firebase Auth, Firestore settings, members, loans, contributions, ledger, audit operations and client-only PDF ledger export; no Firebase calls in view components.
- `src/context.tsx` — authenticated user and live settings state.
- `src/pages/` and `src/components/` — login/verification/bootstrap, role dashboards, member management, weekly cash records, loan/witness flow, profile/settings, shared navigation, PDF export controls, confirmation dialogs and footer.
- `src/lib/` — pure penalty, validation, date and ledger-math helpers.
- `tests/` — unit and Firestore emulator rules tests.
- Root `firestore.rules`, `firestore.indexes.json`, Firebase emulator config, `.env.example`, `capacitor.config.ts`, Android workflow and phone-friendly rules copy.
- `public/` — route manifest and supplied portrait branding; `assets/` contains the 1024px Android icon and padded splash source.

## Design

The latest user supplied a dark-blue login/onboarding reference and explicitly wants a near-black navy background with a blue-to-cyan top glow, cyan primary buttons and no gold/brown treatment. Use **Blue-hour ledger** as the visual direction; it supersedes the previous charcoal/gold iteration. The real existing portrait logo remains the only brand art.

- **Design Movement:** restrained contemporary financial ledger, mobile-first and practical rather than ornamental.
- **Core Principles:** legible cash status; clear separation between member and admin actions; large touch targets; disclose that entries represent in-person cash.
- **Color Philosophy:** `#04060D` navy-black and `#0D1220` glassy cards set a calm financial tone; a soft `#4F7BF0` to `#5CE1FF` glow supplies energy, while green/yellow/red preserve status meaning.
- **Layout Paradigm:** stacked phone-first ledger cards and full-width pill form controls, with fixed bottom navigation and a high-visibility balance header.
- **Signature Elements:** a soft top-edge blue/cyan glow, rounded 20px dark glass panels and high-contrast cyan pill actions; keep compact green/yellow/red status badges.
- **Interaction Philosophy:** consequential cash/account actions retain explicit confirmation; intro steps are skippable; external help/social URLs open outside the app WebView.
- **Animation:** short fade/slide between the two onboarding pages; keep form and navigation transitions restrained and accessible.
- **Typography System:** system sans-serif for legibility; tabular numerals for rupee amounts; headings use a compact semibold hierarchy.
- **Brand Essence:** a transparent shared savings-and-loan ledger for a private friend group; practical, accountable, calm.
- **Brand Voice:** direct and plain. Examples: “Record cash received in person.” “This deadline has not been penalized yet.”
- **Wordmark & Logo:** use the supplied group portrait as-is, padded rather than cropped for Android launcher/splash layouts, alongside the FRIENDS FUND wordmark.
- **Signature Brand Color:** cyan `#5CE1FF` paired with electric blue `#4F7BF0`.

The new update keeps the current React/Firebase/Capacitor structure. It derives Android adaptive icons/splash from the existing `src/assets/logo.png`, registers external links through Capacitor Browser, gates two intro slides behind signed-out startup, and adds the help bubble/footer links through shared components. The GitHub Actions workflow regenerates the Android assets before assembling each APK.

## Delivery constraints

The source may include Capacitor Android packaging and an unsigned `assembleDebug` GitHub Actions workflow. GitHub requires an enabled account connector and authorized access to `fznishere/friends-fund-android`; no repo is pushed unless access is granted and the existing repo can be preserved. A published web URL requires a successful build, checkpoint and publish receipt. The GitHub workflow must require the six exact Firebase Web config secrets and stop with a clear error when any are empty. Stage-six exports, notifications, animation and visual polish are deferred unless core checks pass and credits permit.
