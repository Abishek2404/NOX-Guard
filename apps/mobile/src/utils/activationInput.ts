/**
 * Activation input helpers (Phase 3).
 *
 * The activation ID is generated and validated by the backend; these helpers
 * only make typing it pleasant and reject obviously malformed input before a
 * request is made. They are never a security control.
 */

import { ACTIVATION_ID_PREFIX } from "@nox-guard/shared";

/** Crockford base32 — no I, L, O, U. Mirrors the backend alphabet. */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const BODY_LENGTH = 16;
const TOTAL_LENGTH = ACTIVATION_ID_PREFIX.length + BODY_LENGTH;

/** Uppercase and strip spaces, hyphens, and punctuation. */
export function normalizeActivationIdInput(value: string): string {
  return value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
}

/** Display form `NXACT-XXXX-XXXX-XXXX-XXXX`, typed progressively. */
export function formatActivationIdInput(value: string): string {
  const normalized = normalizeActivationIdInput(value).slice(0, TOTAL_LENGTH);
  const body = normalized.slice(ACTIVATION_ID_PREFIX.length);
  const groups: string[] = [];
  for (let index = 0; index < body.length; index += 4) {
    groups.push(body.slice(index, index + 4));
  }
  return [ACTIVATION_ID_PREFIX, ...groups].join("-");
}

/** True when the value has the right shape to be worth submitting. */
export function isPlausibleActivationId(value: string): boolean {
  const normalized = normalizeActivationIdInput(value);
  if (normalized.length !== TOTAL_LENGTH) return false;
  if (!normalized.startsWith(ACTIVATION_ID_PREFIX)) return false;
  return [...normalized.slice(ACTIVATION_ID_PREFIX.length)].every((character) =>
    ALPHABET.includes(character)
  );
}

/** OTP entry: digits only, never longer than six characters. */
export function sanitizeOtpInput(value: string): string {
  return value.replace(/\D/g, "").slice(0, 6);
}
