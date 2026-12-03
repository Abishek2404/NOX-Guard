# AGENTS.md

This file gives AI agents guidance for working on the NOX Guard repository.

## Repository purpose
NOX Guard is an Android anti-theft / device security app (React Native + Expo + a
Fastify/PostgreSQL backend). It is ORIGINAL work — do not copy CrookCatcher
source, graphics, icons, or screen designs.

## Key rules
- Never collect the device owner's PIN/password/pattern.
- Never implement a fake lock screen.
- Never secretly record audio/video.
- Never access contacts, messages, call logs, or Gmail.
- Never hardcode secrets (Resend key, JWT secret, DB URL). Use env vars.
- Unsupported Android behavior must be documented honestly, not faked.
- Expo Go is not the final runtime for native security features; use dev builds
  / `expo run:android` / EAS Build.

## Monorepo layout
- `apps/mobile` — Expo app (Expo Router, TypeScript, Zustand, TanStack Query)
- `services/api` — Fastify backend (TypeScript, Prisma, PostgreSQL, Resend)
- `packages/shared` — shared types/constants
- `docs/` — architecture, compatibility, privacy, setup, testing

## Commands (from repo root)
- `npm install` — install all workspaces
- `cd apps/mobile && npm test` — mobile unit tests (Jest)
- `cd apps/mobile && npx tsc --noEmit` — mobile typecheck
- `cd services/api && npm run typecheck` — backend typecheck
- `cd services/api && npx prisma generate` — generate Prisma client
- `cd services/api && npm run dev` — run Fastify backend

## Mobile source notes
- Path alias `@/` maps to `apps/mobile/src/` (Jest + tsconfig).
- `@nox-guard/shared` resolves to `packages/shared/src/index.ts`.
- Components with JSX live in `.tsx` files.
- SQLite (expo-sqlite) stores event metadata locally; SecureStore holds sensitive
  values (recipient email, verification tokens).
- Native Android security integration lives under `apps/mobile/android/` and is
  wired via Expo prebuild / config plugins.

## Backend source notes
- `@/` maps to `services/api/src/` (tsconfig paths).
- Prisma schema: `services/api/prisma/schema.prisma`.
- Required env: `services/api/.env.example`.

## Testing
- Mobile tests: `src/__tests__/**/*.test.ts|tsx`.
- Backend integration tests require a live PostgreSQL instance (not available in
  this environment; see docs/TESTING.md).
- Do not claim physical-device-only functionality is verified without physical
  device testing.

## Documentation to keep current
- `docs/ARCHITECTURE.md`, `docs/ANDROID_COMPATIBILITY.md`, `docs/PRIVACY.md`,
  `docs/SETUP.md`, `docs/TESTING.md`.
