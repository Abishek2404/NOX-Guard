/**
 * Activation primitives — pure helpers shared by the activation flow, routes,
 * and tests. No database or network access happens here.
 *
 * Security properties:
 *   - Activation IDs are 80-bit random values rendered in Crockford base32 and
 *     stored only as a keyed HMAC-SHA256 hash.
 *   - OTPs are 6 digits, stored only as a keyed hash bound to the challenge ID,
 *     so a leaked database cannot be brute-forced offline.
 *   - Comparison is timing-safe.
 */

import {
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "crypto";
import { config } from "@/config/env";
import {
  ACTIVATION_ID_PREFIX,
  OTP_LENGTH,
} from "@nox-guard/shared";

/** Crockford base32: no I, L, O, U — avoids visually ambiguous IDs. */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const ACTIVATION_ID_GROUPS = 4;
const ACTIVATION_ID_GROUP_LENGTH = 4;
const ACTIVATION_ID_LENGTH =
  ACTIVATION_ID_GROUPS * ACTIVATION_ID_GROUP_LENGTH;

/** Generate an unformatted activation ID, e.g. `NXACT7F3K9Q2M4T8XW6ZA`. */
export function generateActivationId(): string {
  const bytes = randomBytes(ACTIVATION_ID_LENGTH);
  let random = "";
  for (let index = 0; index < ACTIVATION_ID_LENGTH; index += 1) {
    // 256 is an exact multiple of 32, so `% 32` is unbiased.
    random += ALPHABET[bytes[index] % ALPHABET.length];
  }
  return `${ACTIVATION_ID_PREFIX}${random}`;
}

/** Display form: `NXACT-7F3K-9Q2M-4T8X-W6ZA`. */
export function formatActivationId(raw: string): string {
  const normalized = normalizeActivationId(raw);
  const body = normalized.slice(ACTIVATION_ID_PREFIX.length);
  const groups: string[] = [];
  for (let index = 0; index < body.length; index += ACTIVATION_ID_GROUP_LENGTH) {
    groups.push(body.slice(index, index + ACTIVATION_ID_GROUP_LENGTH));
  }
  return [ACTIVATION_ID_PREFIX, ...groups].join("-");
}

/** Uppercase, strip spaces/hyphens/punctuation. */
export function normalizeActivationId(value: string): string {
  return value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
}

export function isValidActivationIdFormat(value: string): boolean {
  const normalized = normalizeActivationId(value);
  if (
    normalized.length !==
    ACTIVATION_ID_PREFIX.length + ACTIVATION_ID_LENGTH
  ) {
    return false;
  }
  if (!normalized.startsWith(ACTIVATION_ID_PREFIX)) return false;
  const body = normalized.slice(ACTIVATION_ID_PREFIX.length);
  return [...body].every((character) => ALPHABET.includes(character));
}

export function hashActivationId(value: string): string {
  const normalized = normalizeActivationId(value);
  return createHmac("sha256", config.activationHashSecret)
    .update(`activation:${normalized}`)
    .digest("hex");
}

export function activationIdLast4(value: string): string {
  return normalizeActivationId(value).slice(-4);
}

export function generateOtp(): string {
  return randomInt(0, 10 ** OTP_LENGTH)
    .toString()
    .padStart(OTP_LENGTH, "0");
}

export function hashOtp(challengeId: string, otp: string): string {
  return createHmac("sha256", config.activationHashSecret)
    .update(`otp:${challengeId}:${otp.trim()}`)
    .digest("hex");
}

/** Timing-safe comparison of two hex digests. */
export function safeEqualHex(a: string, b: string): boolean {
  const left = Buffer.from(a, "hex");
  const right = Buffer.from(b, "hex");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function verifyOtp(
  challengeId: string,
  otp: string,
  expectedHash: string
): boolean {
  if (!/^\d{6}$/.test(otp.trim())) return false;
  return safeEqualHex(hashOtp(challengeId, otp), expectedHash);
}

/** Show only the trailing digits of the registered phone number. */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  const last4 = digits.slice(-4);
  const countryPrefix = phone.trim().startsWith("+") ? "+" : "";
  return `${countryPrefix}•••••${last4}`;
}

export function addMinutes(now: Date, minutes: number): Date {
  return new Date(now.getTime() + minutes * 60_000);
}

export function isExpired(date: Date, now: Date): boolean {
  return date.getTime() <= now.getTime();
}

/**
 * Exponential backoff after a failed provider attempt, capped at one hour.
 * `attempts` is the number of attempts already made (1 after the first failure).
 */
export function smsRetryDelayMinutes(attempts: number): number {
  return Math.min(60, 2 ** Math.max(0, attempts - 1));
}

export function activationScheduleAt(now: Date, delayMinutes: number): Date {
  return addMinutes(now, Math.max(0, delayMinutes));
}

export function buildActivationSms(input: {
  activationId: string;
  ttlMinutes: number;
}): string {
  return (
    `NOX Guard: your device is ready to activate. ` +
    `Activation ID: ${formatActivationId(input.activationId)}. ` +
    `Open the app, sign in, choose "Activate a device", and enter this ID. ` +
    `It expires in ${input.ttlMinutes} minutes. Never share this code.`
  );
}

export function buildOtpSms(input: { otp: string; ttlMinutes: number }): string {
  return (
    `NOX Guard verification code: ${input.otp}. ` +
    `It expires in ${input.ttlMinutes} minutes. ` +
    `Do not share this code with anyone.`
  );
}
