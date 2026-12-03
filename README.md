# NOX Guard

Android anti-theft and device security application.

NOX Guard helps you protect your own Android device by detecting supported
failed unlock attempts, capturing photo and location evidence, recording
security events, and delivering alerts to an email address you control.

## Tech stack

- Mobile: React Native, Expo (SDK 52), TypeScript, Expo Router, Zustand
- Native: Kotlin (Android device-admin for failed-unlock detection)
- Backend: Node.js, TypeScript, Fastify, PostgreSQL, Prisma ORM
- Email: Resend (transactional), S3-compatible private storage for evidence
- Testing: Jest, React Native Testing Library

## Repository layout (monorepo)

```
nox-guard/
  apps/mobile/          # Expo React Native application
  services/api/         # Fastify backend API
  packages/shared/      # Shared TypeScript types/constants
  docs/                 # Architecture, compatibility, privacy, setup, testing
  AGENTS.md
  SPEC.md
  README.md
```

## Prerequisites

- Node.js >= 20
- npm
- Java JDK 17 or 21
- Android SDK (ANDROID_HOME set) — required for native builds
- PostgreSQL — required for the backend
- An EAS/Expo account — for development builds

## Roles

One Android app (`com.noxguard.app`) serves three roles, enforced by the backend:

| Role | Access |
|---|---|
| Super Administrator | Account management, suspension, audit trail, read-only view of all registrations |
| Salesperson | Own account, customer/device registration, search and status of own registrations |
| Customer | Own device protection, events, evidence, and settings |

The app only chooses which screen to show; every protected API route re-checks
the role from a signed JWT.

## Environment variables

Copy `services/api/.env.example` to `services/api/.env` and fill in your values:

```
DATABASE_URL=postgresql://...
RESEND_API_KEY=re_...
EMAIL_FROM=NOX Guard <alerts@yourdomain.com>
APP_BASE_URL=http://localhost:3333
JWT_SECRET=<long random secret>
# Optional but recommended for IMEI/serial hashing (falls back to JWT_SECRET)
IDENTIFIER_HASH_SECRET=<another long random secret>
SUPER_ADMIN_EMAIL=admin@example.com
SUPER_ADMIN_PASSWORD=<strong password, min 12 chars>
EVIDENCE_STORAGE_BUCKET=...
EVIDENCE_STORAGE_REGION=...
EVIDENCE_STORAGE_ACCESS_KEY=...
EVIDENCE_STORAGE_SECRET_KEY=...
```

Never commit actual secrets.

## Install dependencies

From the repository root:

```bash
npm install
```

This installs the mobile app, backend, and shared package.

## Backend setup

```bash
cd services/api
cp .env.example .env   # edit with your values
npx prisma generate
npx prisma migrate dev --name init   # or: npx prisma db push
npm run seed:admin        # creates the first SUPER_ADMIN from env vars
npm run dev               # starts Fastify on :3333
```

No Prisma migration history exists yet. On a new database run
`npx prisma migrate dev --name init` (or `npx prisma db push`); on an existing
development database, `npx prisma db push` applies the role/audit schema change.

## Mobile setup

```bash
cd apps/mobile
npm start               # Expo dev server
```

For native Android security features (device-admin, background monitoring),
Expo Go is NOT sufficient. Build a development build:

```bash
npx expo prebuild --platform android   # generates android/ and applies the config plugin
npx expo run:android                   # builds and installs a debug APK
```

The config plugin `plugins/withSecurityEventDetector.js` copies the Kotlin
module, resources, and manifest entries automatically — no manual file copying.

## Testing

Mobile unit tests:

```bash
cd apps/mobile
npm test                  # 24/24 PASS
```

Mobile typecheck:

```bash
cd apps/mobile && npx tsc --noEmit   # PASS
```

Backend unit tests (no database required):

```bash
cd services/api && npm test          # 25 PASS, 17 DB tests skipped
```

Backend typecheck:

```bash
cd services/api && npm run typecheck   # PASS
```

Backend integration tests require a live PostgreSQL instance and
`RUN_DB_TESTS=1` (see docs/TESTING.md).

## Security & privacy

- NOX Guard never collects your PIN, password, or pattern.
- It does not access contacts, messages, call logs, or Gmail contents.
- It does not implement a fake lock screen and does not secretly record audio/video.
- Evidence is stored in protected app storage; optional cloud backups are encrypted.
- Failed unlock detection is reported honestly — unsupported devices show a clear message.

See `docs/PRIVACY.md` and `docs/ANDROID_COMPATIBILITY.md` for limitations.

## Verification summary

| Component | Status |
|---|---|
| Mobile typecheck | PASS |
| Mobile unit tests | 24/24 PASS |
| Backend typecheck | PASS |
| Backend unit tests | 25 PASS, 17 DB tests skipped |
| Backend integration tests | Requires PostgreSQL (not available) |
| Expo prebuild | PASS |
| Android JS bundle | PASS (`expo export --platform android`) |
| Android debug build | PASS (APK built); install/launch requires a device |
| Email delivery (Resend) | Requires API key (not tested) |
| Native Android security | Requires physical device (not tested) |

## License

MIT
