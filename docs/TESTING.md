# NOX Guard — Testing

## Mobile unit tests (Jest + React Native Testing Library)

Run from `apps/mobile`:

```bash
npm test
```

### Actual results (verified 2026-12-02)

| Test Suite | Tests | Status |
|---|---|---|
| `emailValidation.test.ts` | 5 | PASS |
| `database.test.ts` | 6 | PASS |
| `authStore.test.ts` | 5 | PASS |
| `sessionStore.test.ts` | 8 | PASS |
| `registrationValidation.test.ts` | 7 | PASS |
| `activationInput.test.ts` | 7 | PASS |
| `customerStatus.test.ts` | 11 | PASS |
| **Total** | **49** | **PASS** |

Test suites:
- `src/__tests__/customerStatus.test.ts` — Phase 4 protection level reporting: confirmation requires native monitor + fresh backend report; never confirms on native alone or stale report; honest unknown/unsupported/off states.

Test suites:
- `src/__tests__/emailValidation.test.ts` — Zod email validation (valid/invalid/empty/trimming).
- `src/__tests__/database.test.ts` — event creation, retrieval, email status, backup marking, single/all deletion (mocked expo-sqlite).
- `src/__tests__/authStore.test.ts` — recipient email persistence, verification, clearing, SecureStore loading (mocked expo-secure-store).
- `src/__tests__/sessionStore.test.ts` — role-based login persistence, failed login, session restore, corrupt-profile cleanup, logout, role→home routing (mocked expo-secure-store + auth API).
- `src/__tests__/registrationValidation.test.ts` — Phase 2 form validation: required fields, phone/email rules, IMEI (15 digits) and serial (6–32 alphanumeric) rules, identifier normalization, mandatory consent.
- `src/__tests__/activationInput.test.ts` — Phase 3 activation input: normalization, progressive `NXACT-XXXX-XXXX-XXXX-XXXX` formatting, rejection of malformed/ambiguous IDs, six-digit OTP sanitizing, and honest failure copy (expired/revoked/reused/attempts/`SMS_NOT_CONFIGURED`).
- `src/__tests__/customerStatus.test.ts` — Phase 4 protection level reporting: confirmation requires native monitor + fresh backend report; never confirms on native alone or stale report; honest unknown/unsupported/off states.

## Backend tests

### Unit tests (no database)

```bash
cd services/api
npm test
```

Verified 2026-12-02: **112 passed, 30 skipped** (three database suites).
`src/__tests__/auth.test.ts` covers password hashing/verification, JWT
round-trips for user and device tokens, the `authenticate` middleware,
`requireRoles` guards, and HTTP-level role enforcement (unauthenticated `401`,
wrong-role `403`, super-admin `201`, login success/failure, suspended account).

`src/__tests__/registrations.test.ts` covers Phase 2 without a database
(repository + audit service mocked): identifier normalization/hashing/masking,
public-shape leakage checks, unauthenticated `401`, wrong-role `403` (customer
and super admin), attribution from the token (a client-supplied
`salespersonId` is ignored), mandatory consent, missing/malformed IMEI, serial
validation, duplicate device `409` without leaking the other record's
reference, owner-only listing, another salesperson's record hidden behind
`404`, stats, and super-admin read-only access.

`src/__tests__/integration.test.ts` requires a live database and is skipped
unless `RUN_DB_TESTS=1` is set.

`src/__tests__/activation.test.ts` covers Phase 3 without a database (workflow
module and audit service mocked):

- activation-ID generation, normalization, hashing, and malformed-input rejection
- OTP generation and timing-safe verification, including challenge binding
- phone masking, delay/expiry math, bounded retry backoff
- the SMS adapter: explicit `SMS_NOT_CONFIGURED` (no faked send), provider
  acceptance with message id, and provider rejection surfaced as an error
- HTTP: unauthenticated `401`, wrong-role `403`, no customer details before OTP
  verification, `410` for expired IDs, `503` for unconfigured SMS, per-IP rate
  limiting, wrong-OTP `401` with attempts remaining, exhausted attempts `429`,
  concurrent-claim `409`, and a successful claim that returns the linked device
- admin: settings read/validation/update, pause/resume, approve (scheduled and
  immediate), reject/revoke reason requirements, pause enforcement, delivery
  retry, and masked activation detail (no customer name/phone leakage)

`src/__tests__/customer.test.ts` covers Phase 4 without a database (repository +
audit service mocked):

- HTTP: unauthenticated `401`, wrong-role `403` (salesperson/super admin),
- overview returns only the signed-in customer's data with masked fields
  (`+•••••3210` phone, `•••• •••• •••• 3809` identifier)
- never exposes raw identifiers, hashes, activation secrets, or passwords
- 404 for another customer's registration/device (no existence leak)
- profile update only for the active signed-in account; suspended accounts get
  `403` `ACCOUNT_SUSPENDED`
- support request logging redacts activation IDs, OTP codes, and long numbers
- protection reports scoped to the caller's own device; suspended accounts blocked

`src/__tests__/admin.test.ts` covers Phase 5 without a database (repository +
audit + reports mocked):

- HTTP: unauthenticated `401`, wrong-role `403` (salesperson/customer) on all
  admin endpoints
- paginated user list with role/status/search filters; never exposes password
  hashes
- user detail view (read-only, no password hash)
- admin credential reset with required reason; audited; blocks self-reset and
  weak passwords
- platform report derived from live database queries; handles empty data
- audit logs paginated with filtering; sensitive metadata fields redacted
  (activation IDs, OTPs, phone numbers, password hashes)

### Integration tests

#### Prerequisites

A live PostgreSQL test database is required. Set `DATABASE_URL` to a test database before running. **NEVER use production credentials in tests.**

```bash
cd services/api
RUN_DB_TESTS=1 npm run test:integration
```

`src/__tests__/activation.integration.test.ts` exercises the activation flow
against a real database with a capturing SMS provider: hash-only storage,
single-use claim with device linking, second-claim rejection, expiry, OTP
attempt lockout, two concurrent claims (exactly one wins), honest SMS failure
(never activates), and the paused pipeline.

`src/__tests__/customer.integration.test.ts` exercises Phase 4 against a real
database: customer-only listing, another customer's registration/device returns
`404`, protection reports are scoped to the owner's own device, and customer
views contain only masked identifiers (never raw hashes/IMEI/serial).

Safety guard: the activation integration suite refuses to run when
`DATABASE_URL` contains `neon.tech` unless `ALLOW_NEON_TEST_DB=1` is also set.
That prevents a production Neon connection string from being used as a test
database by accident. Use a disposable local database instead.

### Current status

**Backend integration tests cannot be executed in this environment.** The
`DATABASE_URL` in `services/api/.env` points at a Neon host
(`ep-old-dream-…neon.tech`) that is currently unreachable (`P1001`), and there is
no local PostgreSQL service, `psql`, or `pg_isready`. The schema has no migration
history (`prisma/migrations` does not exist), so `prisma migrate deploy` is not
usable until an initial migration is created against a safe local/test database.
No migration or `db push` was run against the configured remote database. The
test file exists at `services/api/src/__tests__/integration.test.ts` and covers:

- Device registration + JWT issuance
- Authentication (protected routes, missing/invalid token)
- Email verification flow (verify + confirm)
- Test email delivery
- Security event CRUD (create, list, filter, get, delete)
- Evidence upload endpoint
- Rate limiting
- Health check

### Environment limitation

PostgreSQL data directory exists at `C:\Program Files\PostgreSQL\17\data` but server binaries are missing. To run backend integration tests, install PostgreSQL server binaries and start the server, or use a Docker container.

## Mobile UI tests

Full Expo Router navigation and screen-level tests should be added against:

- Login (role-agnostic sign-in, error display)
- Admin home (account stats, create salesperson, audit list)
- Salesperson home (own account only)
- Customer home (links to existing anti-theft screens)
- Onboarding (all 7 steps)
- Email setup (validation, verification flow)
- Dashboard (protection toggle, event list)
- Event history (filtering, delete all)
- Event details (photo, location, retry email)
- Settings (all toggles, danger zone)

## Physical-device test matrix

The following must be verified on physical Android devices and are NOT verified
by unit tests:

| Scenario | What to verify | Status |
|---|---|---|
| Failed unlock detection | Trigger a supported failed unlock; confirm event + photo captured | Requires physical device |
| Device reboot | Confirm monitoring resumes (device-admin) where supported | Requires physical device |
| Camera unavailable | Confirm graceful error, no secret capture | Requires physical device |
| Location unavailable | Confirm stale location is not reported | Requires physical device |
| Permission denial | Confirm feature is disabled and reported honestly | Requires physical device |
| Permission revocation | Confirm feature stops working after revocation | Requires physical device |
| Email provider failure | Confirm event is still recorded; email marked failed; retry works | Requires live backend + Resend |
| Storage exhaustion | Confirm evidence save failure is handled gracefully | Requires physical device |
| Background delivery | Confirm alert is sent after app is backgrounded | Requires physical device |

## Do not claim verification without testing

Physical-device-only functionality (failed-unlock detection, background camera,
device-admin, reboot handling) must not be marked as verified unless tested on
a physical Android device. Unsupported devices must be reported honestly.

## Typecheck status

| Package | Command | Status |
|---|---|---|
| Mobile | `cd apps/mobile && npx tsc --noEmit` | PASS |
| Backend | `cd services/api && npx tsc --noEmit` | PASS |

## Build status

Verified 2026-12-02.

| Step | Command | Status | Notes |
|---|---|---|---|
| Mobile typecheck | `cd apps/mobile && npx tsc --noEmit` | PASS | Exit 0 (includes `app/**` screens) |
| Mobile unit tests | `cd apps/mobile && npm test` | PASS | 49/49 tests, 7 suites |
| Backend typecheck | `cd services/api && npm run typecheck` | PASS | Exit 0 |
| Backend unit tests | `cd services/api && npm test` | PASS | 112 passed, 30 DB tests skipped |
| Prisma schema | `cd services/api && npx prisma validate` | PASS | Schema valid (client generation PASS) |
| Android JS bundle | `cd apps/mobile && npx expo export --platform android` | PASS | `entry-*.hbc` (3.82 MB) |
| Expo prebuild (clean) | `cd apps/mobile && npx expo prebuild --platform android --clean --no-install` | PASS | Config plugin re-applies sourceSets + resolution strategy + DeviceAdminReceiver |
| Android debug APK | `cd apps/mobile/android && gradle assembleDebug` | PASS | `app-debug.apk` (155 MB) produced from a clean prebuild |
| Database migration | `cd services/api && npx prisma migrate dev --name init` | BLOCKED | `DATABASE_URL` points at a Neon host that is unreachable (`P1001`); no local PostgreSQL. Do not run against production without confirmation. |
| Install/launch on device | `adb -s <serial> install -r app-debug.apk` | BLOCKED | `adb devices -l` is empty — no Android device/emulator attached |

### Bundle / runtime wiring fixes applied

- Added the missing Expo Router entry point (`"main": "expo-router/entry"` in
  `apps/mobile/package.json`). Without it, Expo bundled `expo/AppEntry.js`, which
  imports a non-existent `App.tsx`.
- Replaced the bare React Native Metro config with `expo/metro-config` and an
  explicit `@/` → `apps/mobile/src` resolver, matching TypeScript and Jest.
- Installed Expo Router's required peers that were missing:
  `react-native-safe-area-context`, `react-native-screens`, `expo-linking`, plus
  `query-string` (required by expo-router's compiled path helpers).
- `apps/mobile/tsconfig.json` now includes `app/**/*.ts(x)`, so screens are
  actually typechecked. This surfaced and fixed:
  - untyped `styles` objects in `dashboard`, `events`, `events/[id]`,
    `onboarding`, `settings`, `_layout` → wrapped in `StyleSheet.create`.
  - the onboarding email field was a `<Text editable={false}>` (impossible to
    type into) → now a real `TextInput`.
  - `settings.tsx` imported `DEFAULT_SETTINGS` from the database service →
    now from `@/types`.

### Android build fixes applied

- Removed unused `react-native-reanimated` (3.15.5 is incompatible with RN 0.76
  Java APIs and was never imported by app code). It is an *optional* peer of
  `expo-router` and only referenced in test mocks.
- Corrected the native module Kotlin API usage:
  - `expo.modules.kotlin.Module` → `expo.modules.kotlin.modules.Module`
  - Removed the invalid `Context` constructor argument (Expo `Module` is no-arg)
  - Used `appContext.reactContext` for Android `Context` operations
  - Converted the event payload `Map` to an Android `Bundle` for `sendEvent`
- Config plugin `withSecurityEventDetector.js` (v4.1.0) applies the AndroidX
  resolution strategy, Gradle sourceSets for `android-src/`, and the
  DeviceAdminReceiver manifest entry on every prebuild.
- `expo-modules-core` is already on the app compile classpath transitively; no
  extra Gradle dependency is required.

## Known issues

1. **No PostgreSQL server** — Backend integration tests require a live PostgreSQL instance.
2. **No Resend API key** — Email delivery cannot be end-to-end tested without a valid Resend API key and sender domain verification.
3. **No SMS credentials** — `SMS_PROVIDER` defaults to `none`. Activation ID
   delivery and OTP verification report `SMS_NOT_CONFIGURED` and are **not**
   claimed as end-to-end verified. Configure `SMS_PROVIDER=twilio` plus
   `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` / `TWILIO_FROM_NUMBER` and run a
   real send to verify.
4. **Physical device disconnected** — APK builds, but install/launch and all
   native security behavior (failed-unlock, device-admin, camera, reboot) still
   require a connected, authorized Android device.
5. **Expo Go limitation** — Native Android security modules do not work in Expo Go. Use `npx expo run:android` or EAS Build.
