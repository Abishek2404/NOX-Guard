# NOX Guard — Specification

## Product
Application name: NOX Guard
Platform: Android
Framework: React Native with Expo
Language: TypeScript

Primary purpose: Protect the user's own Android device by detecting supported
failed unlock attempts, capturing evidence, recording event details, and
delivering security alerts to a user-configured email address.

## Core screens / features
1. Onboarding (7 steps): welcome, features, privacy, email setup, permissions,
   device compatibility, finish setup.
2. Dashboard: protection status, compatibility, last event, recent history,
   start/stop protection.
3. Failed unlock detection (native Android, where supported).
4. Intruder photo capture (event-triggered, where supported).
5. Location evidence (optional, Expo Location).
6. Email alert system (via backend + Resend; recipient email only).
7. Security event history with filtering and retry/delete.
8. Settings: protection, threshold, camera, location, email, retention,
   cloud backup, alarm, delete all evidence, about.

## What NOX Guard does NOT do
- Never collects the device owner's PIN, password, or pattern.
- Does not implement a fake Android lock screen.
- Does not secretly record audio or video.
- Does not access contacts, messages, call logs, or Gmail contents.
- Cannot prevent factory reset or shutdown.
- Does not claim universal failed-unlock support; unsupported devices are
  reported honestly.

## Backend endpoints
- POST /api/auth/register — device registration, returns JWT
- POST /api/email/verify — request email verification
- GET /api/email/confirm — confirm verification (click-through)
- POST /api/email/test — send test security alert
- POST /api/security-events — create a security event
- GET /api/security-events — list security events
- DELETE /api/security-events/:id — delete a security event
- POST /api/evidence/upload — upload evidence to private storage

## Security requirements
- HTTPS for all production API communication
- Authentication and authorization (JWT)
- Request validation (Zod)
- Rate limiting
- Secure token storage (mobile: Expo SecureStore)
- Server-side secrets (never in mobile bundle)
- Private evidence storage; expiring signed URLs
- Evidence retention and deletion
- Email verification
