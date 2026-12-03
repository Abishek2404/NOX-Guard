# NOX Guard — Setup

## Prerequisites

- Node.js >= 20 and npm
- Java JDK 17 or 21 (Android SDK builds)
- Android SDK with `ANDROID_HOME` set (e.g. `D:\AndroidSDK`)
- PostgreSQL server (for the backend)
- An Expo/EAS account (for development builds)

## Install

From the repository root:

```bash
npm install
```

This installs the mobile app, backend, and shared package.

## Backend

```bash
cd services/api
cp .env.example .env   # edit with your values
npx prisma generate
npx prisma migrate dev --name init   # or: npx prisma db push
npm run seed:admin        # creates the first SUPER_ADMIN from env vars
npm run dev               # Fastify on http://localhost:3333
```

### Initial super administrator

The first administrator is seeded from environment variables (never hardcoded):

```bash
cd services/api
SUPER_ADMIN_EMAIL="admin@example.com" \
SUPER_ADMIN_PASSWORD="a-strong-password-at-least-12-chars" \
SUPER_ADMIN_NAME="Platform Admin" \
npm run seed:admin
```

The script is idempotent — if the account already exists it makes no changes.
Additional accounts are created by the super admin through `POST /api/admin/users`
or the Admin screen in the app.

### Roles

`User.role` is one of `SUPER_ADMIN`, `SALESPERSON`, `CUSTOMER`. The backend
enforces roles on every protected route; see `docs/ARCHITECTURE.md`.

### Required environment variables

See `services/api/.env.example`. Required variables:

```
DATABASE_URL=postgresql://user:password@localhost:5432/nox_guard?schema=public
RESEND_API_KEY=re_xxxxxxxxxxxxxxxx
EMAIL_FROM="NOX Guard <alerts@yourdomain.com>"
APP_BASE_URL=http://localhost:3333
JWT_SECRET=<long random secret>
# Optional but recommended: dedicated key for IMEI/serial hashing.
# Falls back to JWT_SECRET when unset.
IDENTIFIER_HASH_SECRET=<long random secret>
# Optional but recommended: key for activation-ID / OTP hashes.
# Falls back to IDENTIFIER_HASH_SECRET, then JWT_SECRET.
ACTIVATION_HASH_SECRET=<long random secret>
# Device activation SMS (Phase 3). "none" means explicitly not configured:
# activation requests fail with SMS_NOT_CONFIGURED and nothing is faked.
SMS_PROVIDER=none            # none | twilio
TWILIO_ACCOUNT_SID=...
TWILIO_AUTH_TOKEN=...
TWILIO_FROM_NUMBER=+15550000000
# Defaults for the activation workflow (admins can change them at runtime)
ACTIVATION_DELAY_MINUTES=240
ACTIVATION_TTL_MINUTES=1440
OTP_TTL_MINUTES=10
OTP_MAX_ATTEMPTS=5
SMS_MAX_ATTEMPTS=3
# Initial super administrator (seed script only)
SUPER_ADMIN_EMAIL=admin@example.com
SUPER_ADMIN_PASSWORD=<strong password, min 12 chars>
SUPER_ADMIN_NAME="Platform Admin"
EVIDENCE_STORAGE_BUCKET=nox-guard-evidence
EVIDENCE_STORAGE_REGION=us-east-1
EVIDENCE_STORAGE_ACCESS_KEY=...
EVIDENCE_STORAGE_SECRET_KEY=...
# Optional: custom S3-compatible endpoint (e.g. MinIO)
EVIDENCE_STORAGE_ENDPOINT=http://localhost:9000
```

Never commit actual secrets.

### Backend verification

- Typecheck: `cd services/api && npm run typecheck` (PASS)
- Prisma client: `cd services/api && npx prisma generate` (PASS)
- Prisma schema: `cd services/api && npx prisma validate` (PASS)
- Unit tests (no DB): `cd services/api && npm test` (PASS — 76 passed, 24
  database tests skipped)
- Integration tests: require live PostgreSQL (not available in this environment);
  they are skipped unless `RUN_DB_TESTS=1` is set.

Phase 2 adds `CustomerRegistration` (customer + device, salesperson owner,
consent, hashed identifier). Phase 3 adds `Activation`, `ActivationChallenge`,
`SmsDelivery`, and the singleton `ActivationSettings` row. The schema change
must be applied to a **safe local/test** database before these features can be
exercised end to end:

```bash
# Point DATABASE_URL at a local/test database first, then:
cd services/api
npx prisma migrate dev --name init   # or: npx prisma db push
```

Do not run this against production data without explicit confirmation. The
repository currently has no `prisma/migrations` history, so `prisma migrate
deploy` cannot be used until an initial migration is created against a safe
database.

### Device activation (Phase 3)

Workflow:

1. A salesperson submits a registration (`SUBMITTED`).
2. A super admin approves it — automatically scheduled after the configured
   delay, or immediately. An immediate approval issues an activation ID at once.
3. When the delay elapses, the background worker (started by `npm run dev` /
   `npm start`) issues a single-use activation ID and sends it by SMS.
4. The customer signs in with the `CUSTOMER` account, enters the ID, receives an
   OTP on the registered phone, and verifies it.
5. Only a successful OTP verification marks the registration `ACTIVATED` and
   links the device. The activation ID is consumed atomically.

Honest states: a provider "accepted" SMS is recorded as `ACCEPTED` and moves the
registration to `SMS_SENT` — it never activates anything. If no SMS provider is
configured, the API returns `SMS_NOT_CONFIGURED` (HTTP 503) and the delivery row
is `FAILED`. Nothing is simulated.

Admin controls are in the app at **Admin → Device activation control**, or via
`/api/admin/activation/*` (settings, pause/resume) and
`/api/admin/registrations/:id/*` (approve, reject, issue, resend, revoke,
expire, activation detail). Every sensitive action is written to the audit log.

The raw activation ID is returned **once** to the admin when issued/rescanned;
the database stores only an HMAC-SHA256 hash and the last four characters.

## Mobile

```bash
cd apps/mobile
npm start               # Expo dev server (Expo Go works for UI-only testing)
```

### Native Android security features (device-admin, background monitoring)

Expo Go does NOT support the native Android security modules. Build a
development build:

```bash
# Step 1: Generate native projects and auto-wire the native module
cd apps/mobile
npx expo prebuild --clean --no-install

# Step 2: Build and install debug APK (requires Android device/emulator)
npx expo run:android
# or use EAS Build:
npx eas build --platform android --profile development
```

The config plugin `plugins/withSecurityEventDetector.js` automatically:
- Copies `device_admin_receiver.xml` into Android resources
- Adds `android-src/` as a Gradle source directory for Kotlin compilation
- Registers the `NoxDeviceAdminReceiver` in `AndroidManifest.xml`

No manual file copying is required. The plugin is idempotent and safe to run
multiple times, including after `npx expo prebuild --clean`.

### Mobile verification

- Typecheck: `cd apps/mobile && npx tsc --noEmit` (PASS)
- Unit tests: `cd apps/mobile && npm test` (49/49 PASS)
- Android JS bundle: `cd apps/mobile && npx expo export --platform android` (PASS)
- Expo prebuild: `cd apps/mobile && npx expo prebuild --clean --no-install` (PASS)
- Android debug APK: `cd apps/mobile/android && gradle assembleDebug` — PASS,
  produces `app/build/outputs/apk/debug/app-debug.apk` (155 MB) from a clean
  prebuild. Installation requires a connected, authorized device (`adb install -r`).

### Customer screens (Phase 4)

Customer-facing screens are exposed through Expo Router:

- `/customer` — account, linked devices, registrations, consent records, and the
  backend-provided next step for each registration. Protection is shown as
  "confirmed" only when the native monitor reports active and the backend has a
  recent report for the linked device.
- `/customer-profile` — display name, account status, masked phone, consent
  records, support-request logging, and sign-out.
- `/activate` — Phase 3 activation: enter an activation ID, then the SMS OTP to
  link the registered device.

Customers can only read their own account, registration, activation, and linked
device data. Ownership is enforced by the backend (`request.user.sub`), never by
mobile filtering.

## Google Play requirements

If publishing to Google Play:
- Declare device-admin usage and justify it in the Play Console data safety form.
- Request foreground service permissions for camera/location as appropriate.
- Provide a privacy policy (see docs/PRIVACY.md).
- Target the latest Android API level.

## Verification summary

| Component | Check | Status |
|---|---|---|
| Mobile typecheck | `npx tsc --noEmit` | PASS |
| Mobile unit tests | `npm test` | 49/49 PASS |
| Backend typecheck | `npx tsc --noEmit` | PASS |
| Backend unit tests | `npm test` | 112 PASS, 30 DB tests skipped |
| Backend integration tests | Requires PostgreSQL | Not runnable (no DB server) |
| Expo prebuild (clean) | `npx expo prebuild --clean --no-install` | PASS |
| Expo prebuild (incremental) | `npx expo prebuild --no-install` | PASS (idempotent) |
| Android JS bundle | `npx expo export --platform android` | PASS |
| Android debug APK | `cd apps/mobile/android && gradle assembleDebug` | PASS (APK built) |
| Email delivery (Resend) | Requires API key + domain | Not tested |
| SMS delivery (Twilio) | Requires provider credentials | Not configured / not tested |
| Native Android security | Requires physical device | Not tested |
