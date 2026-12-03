# NOX Guard — Architecture

## Overview
NOX Guard is a monorepo with three parts:

1. **Mobile app** (`apps/mobile`): Expo (SDK 52), React Native, TypeScript,
   Expo Router, Zustand, TanStack Query, expo-sqlite,
   expo-secure-store, expo-camera, expo-location, expo-notifications.
2. **Backend API** (`services/api`): Node.js, TypeScript, Fastify, Prisma ORM,
   PostgreSQL, Resend, S3-compatible storage, jsonwebtoken.
3. **Shared package** (`packages/shared`): TypeScript types/constants used by
   both mobile and backend.

## Data flow

### Authentication and roles (Phase 1)
1. The app posts credentials to `POST /api/auth/login` (email or salesperson ID).
2. The backend verifies the scrypt password hash, account status, and lockout
   state, then returns a signed JWT containing the user's role.
3. The app stores the token/profile in SecureStore and opens the role's home
   screen (`/admin`, `/salesperson`, or `/customer`).
4. On launch the app restores the cached session and re-validates it with
   `GET /api/auth/me`; a `401`/`403` clears the local session, while an offline
   failure keeps it so local screens still work.
5. Every protected request is re-authorized by the backend; local role checks
   only decide navigation.

### Security event (local-first)
1. Native Android detects a supported failed unlock (or the app triggers a
   manual/test event).
2. The app captures photo (expo-camera) and/or location (expo-location) — only
   after the event, never continuously.
3. Event metadata is written to local SQLite (expo-sqlite).
4. If email alerts are enabled and the recipient is verified, the app calls
   `POST /api/security-events` on the backend.
5. The backend sends the alert via Resend to the recipient and records the
   delivery in `EmailDelivery`.
6. Optionally, evidence is uploaded via `POST /api/evidence/upload` to private
   S3-compatible storage and accessed via expiring signed URLs.

### Salesperson registration (Phase 2)
1. A salesperson signs in and opens `/salesperson`. The screen loads counters
   from `GET /api/salesperson/registrations/stats`.
2. The registration form (`/salesperson/register`) collects customer details,
   device details, an IMEI **or** serial number, and explicit consent.
3. The app posts to `POST /api/salesperson/registrations`. The backend:
   - requires a user token with role `SALESPERSON` (`authenticate` +
     `requireRoles`),
   - takes ownership from the token (`request.user.sub`) and ignores any
     client-supplied `salespersonId`,
   - validates every field with Zod (name, phone, email, device, identifier,
     consent),
   - hashes the IMEI/serial with a keyed HMAC-SHA256 and rejects a device that
     is already registered (`409 DUPLICATE_DEVICE`),
   - stores the registration with status `SUBMITTED` and an audit entry.
4. The list (`GET /api/salesperson/registrations`) and detail
   (`GET /api/salesperson/registrations/:id`) are scoped by `salespersonId` in
   the repository query. A record owned by another salesperson returns `404`,
   not `403`, so IDs cannot be probed.
5. Super administrators can read every registration through
   `GET /api/admin/registrations`; salespersons cannot call that route.

### Device activation (Phase 3)

```
Salesperson registers device (SUBMITTED)
        │
        ▼
Super admin approves ──► WAITING_FOR_ACTIVATION (activationScheduledAt = now + delay)
        │
        ▼  (background worker when delay elapses, or admin "issue now")
Generate activation ID ──► store HMAC-SHA256 + last4; SMS via provider adapter
        │
        ▼
SMS provider accepted ──► SMS_SENT   (never ACTIVATED)
        │
        ▼
Customer enters activation ID ──► OTP sent to the registered phone
        │
        ▼
OTP verified ──► single atomic UPDATE consumes the activation,
                 links/creates DeviceRegistration, sets ACTIVATED
```

- `ActivationStatus`: `PENDING`, `READY`, `CONSUMED`, `EXPIRED`, `REVOKED`.
- `SmsDeliveryStatus`: `QUEUED`, `ACCEPTED`, `FAILED`, `RETRYING`, `EXPIRED`,
  `REVOKED`. `ACCEPTED` means the provider accepted the message — it is not a
  verification and never activates a device.
- `ActivationSettings` is a singleton admin configuration: approval delay,
  activation-ID lifetime, OTP lifetime/attempts, SMS attempt cap, and a global
  pause switch.
- Single use is enforced by a guarded conditional update
  (`WHERE status = READY AND expiresAt > now`); exactly one concurrent claimant
  can succeed. OTP attempts are counted by a guarded SQL update so the cap
  cannot be exceeded.
- Only a keyed hash of the activation ID and of each OTP is stored. Older OTP
  challenges are deleted when a new code is requested, so only the newest code
  works.
- The SMS adapter is selected by `SMS_PROVIDER` (default `none`). With no
  credentials the adapter reports `SMS_NOT_CONFIGURED`; sends are never faked.
- Background workers (issue due activations, retry scheduled SMS, expire stale
  IDs) start only in the real server entry point, never in tests.

`CustomerRegistration` is separate from the legacy `DeviceRegistration` model
used by the device-token capture flow. A successful claim creates/links a
`DeviceRegistration` row (`nx-<reference>`) and records `deviceRegistrationId`
on the registration.

### Customer experience (Phase 4)

The customer app has two primary screens:

- **Customer home** (`apps/mobile/app/customer.tsx`) loads
  `GET /api/customer/overview`. It shows account status, linked devices, masked
  identifiers, registration/activation timestamps, consent records, and the
  backend-provided next step for each registration.
- **Account settings** (`apps/mobile/app/customer-profile.tsx`) shows the
  account, lets the customer change only their display name, logs support
  requests, and signs out.

Backend scoping:

- Every `/api/customer/*` route requires the `CUSTOMER` role.
- Ownership always comes from the JWT (`request.user.sub`), never from a request
  body or query parameter.
- Registrations are visible only when `claimedByUserId` matches the caller.
  Devices are visible only when `DeviceRegistration.customerId` matches. Another
  customer's record returns `404`, so its existence is not confirmed.
- Customer responses omit the salesperson identifier, identifier hashes, raw
  IMEI/serial, activation-ID hashes, OTPs, and passwords. Phone numbers are
  masked (`+•••••3210`); identifiers are masked (`•••• •••• •••• 3809`).
- Support messages are redacted (activation IDs, 6-digit codes, long numbers)
  before they are written to the audit trail.

Protection reporting:

- `POST /api/customer/devices/:deviceId/protection-report` stores only the state
  the app read from the native module.
- The dashboard shows **confirmed** only when the native monitor reports active
  AND the backend has a report younger than 15 minutes. Otherwise it shows
  unconfirmed, not monitoring, unsupported, or off.
- Nothing in the app claims remote capture, remote lock, or remote protection.

### Super-admin management, reports, and audit (Phase 5)

The super-admin app has three additional screens:

- **User management** (`apps/mobile/app/admin-users.tsx`) — list/search/paginate
  accounts, create new accounts, view account status and salesperson ID, and
  reset credentials with a reason. Password hashes are never exposed.
- **Platform reports** (`apps/mobile/app/admin-reports.tsx`) — live backend
  figures for accounts, registrations, activations, SMS deliveries, and audit
  events over an optional date range. Nothing is estimated or faked.
- **Audit log** (`apps/mobile/app/admin-audit.tsx`) — paginated, append-only
  accountability trail. Sensitive fields in log metadata are redacted by the
  backend before the response is sent. No edit or delete endpoints exist.

Backend routes (all `SUPER_ADMIN`-only):

- `GET /api/admin/users` — paginated user list with role/status/search filters.
- `GET /api/admin/users/:id` — view one account (no password hash).
- `POST /api/admin/users/:id/reset-password` — admin credential reset with a
  required reason; audited.
- `GET /api/admin/reports/platform` — platform-wide report over an optional
  date range; all figures from live database queries.
- `GET /api/admin/audit-logs` — paginated audit trail with filtering by action,
  actor, date range, and result. Sensitive metadata fields are redacted.

All existing Phase 1–4 routes remain unchanged. The `PATCH /api/users/:id/status`
endpoint (suspend/reactivate) already exists from Phase 1 and is audited.

### Email architecture
Mobile App → Secure Backend → Resend API → Recipient Email.
The Resend API key never leaves the backend. The mobile app only configures a
recipient email address.

## Local storage
- `expo-sqlite`: security event metadata (type, timestamp, photo/location/email
  status, backup status).
- `expo-secure-store`: recipient email, verification state, encryption keys.
- `expo-file-system`: evidence photos/videos in protected app storage
  (`DocumentDirectory/evidence/`).

## Roles and access control

One Android app and one package ID (`com.noxguard.app`) serve three roles. The
role is stored on the backend and embedded in a signed JWT; the app only uses it
to choose which screen to open. Every protected endpoint re-checks the role.

| Role | Capabilities |
|---|---|
| `SUPER_ADMIN` | Sign in, create salesperson/customer accounts, list accounts, suspend/reactivate accounts, read the audit trail, browse all salesperson registrations, configure the activation workflow (delay, lifetimes, attempt caps, pause), approve/reject registrations, issue/resend/revoke/expire activation IDs, and inspect SMS delivery results. |
| `SALESPERSON` | Sign in, view own account and salesperson ID, register customers/devices, search and view **own** registrations and statuses. No access to device telemetry, events, or other salespersons' records. |
| `CUSTOMER` | Sign in, view their own account, linked devices, registrations, consent records, and masked identifiers; change their display name; log support requests; claim a registered device with an activation ID plus an SMS OTP; use the anti-theft dashboard, events, evidence, and settings for their own device. Cannot read another customer's records. |

- Password hashing: Node `scrypt` (`scrypt$<salt>$<key>`), never plaintext.
- Login accepts an email address or a salesperson ID.
- Repeated failed logins trigger a temporary lockout; suspended accounts are
  rejected with `403`.
- Authorization is enforced by `authenticate` + `requireRoles(...)` middleware.
- Device tokens from the legacy registration flow are still accepted for the
  capture flow but never grant user-role access.
- Sensitive actions (login, logout, account creation, status changes,
  registration creation, approval/rejection, activation issue/resend/revoke/
  expire, settings changes, pause/resume, claim attempts) are written to an
  append-only `AuditLog`.
- Device identifiers (IMEI/serial) are never stored raw: the backend keeps a
  keyed HMAC-SHA256 hash for duplicate detection and only the last four
  characters for display. Clients never receive the hash or the full number.
- Activation IDs and OTPs are never stored raw: only keyed HMAC-SHA256 hashes
  (plus the activation ID's last four characters for support). Customer
  responses contain only a masked phone number until the OTP is verified.

## Security boundaries
- No device credentials (PIN/password/pattern) are ever collected.
- Evidence is not exposed via public URLs; signed URLs expire.
- Sensitive values are encrypted at rest where platform support exists (iOS
  Keychain / Android Keystore via expo-secure-store).
- Backend enforces authentication (JWT), rate limiting, input validation (Zod).

## Native Android integration
Where supported, a Kotlin module integrates with Android device-admin for
failed-unlock detection. The `SecurityEventDetector` abstraction exposes:
`checkCompatibility()`, `requestRequiredPrivileges()`, `startMonitoring()`,
`stopMonitoring()`, `getMonitoringStatus()`.

Unsupported devices are reported honestly:
"Failed unlock detection is not supported on this device."

## Theme / design
Original branding: dark navy background, black surfaces, purple and
electric-blue accents, rounded cards, glowing security elements.

## Limitations (documented)
See `docs/ANDROID_COMPATIBILITY.md`. Background camera capture, device-admin,
and failed-unlock detection are subject to Android restrictions and OEM
behavior.
