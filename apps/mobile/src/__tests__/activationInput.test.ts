/**
 * Unit tests: activation input helpers and failure-code copy.
 *
 * These run without a backend. They verify that malformed IDs are rejected
 * before a request and that every backend failure code has honest copy — in
 * particular that "SMS not configured" never claims a code was sent.
 */

import {
  formatActivationIdInput,
  isPlausibleActivationId,
  normalizeActivationIdInput,
  sanitizeOtpInput,
} from "@/utils/activationInput";
import { activationErrorMessage } from "@/services/activationApi";

const VALID = "NXACT7F3K9Q2M4T8XW6ZA";

describe("activation input", () => {
  it("normalizes casing, spaces, and hyphens", () => {
    expect(normalizeActivationIdInput(" nxact-7f3k 9q2m-4t8x-w6za ")).toBe(
      VALID
    );
  });

  it("formats progressively while typing", () => {
    expect(formatActivationIdInput("n")).toBe("NXACT");
    expect(formatActivationIdInput("NXACT7")).toBe("NXACT-7");
    expect(formatActivationIdInput("nxact7f3k9q2m")).toBe("NXACT-7F3K-9Q2M");
    expect(formatActivationIdInput(VALID.toLowerCase())).toBe(
      "NXACT-7F3K-9Q2M-4T8X-W6ZA"
    );
    // Extra input is ignored, never sent.
    expect(formatActivationIdInput(`${VALID}EXTRA`)).toBe(
      "NXACT-7F3K-9Q2M-4T8X-W6ZA"
    );
  });

  it("accepts only the full, frontend-plausible format", () => {
    expect(isPlausibleActivationId(VALID)).toBe(true);
    expect(isPlausibleActivationId("NXACT-7F3K-9Q2M-4T8X-W6ZA")).toBe(true);
    expect(isPlausibleActivationId("NXACT-7F3K")).toBe(false);
    expect(isPlausibleActivationId("XXXXX-7F3K-9Q2M-4T8X-W6ZA")).toBe(false);
    // I, L, O and U are not part of the alphabet.
    expect(isPlausibleActivationId("NXACT-IIII-LLLL-OOOO-UUUU")).toBe(false);
    expect(isPlausibleActivationId("")).toBe(false);
  });

  it("keeps OTP input to six digits", () => {
    expect(sanitizeOtpInput("12 34-56")).toBe("123456");
    expect(sanitizeOtpInput("1234567890")).toBe("123456");
    expect(sanitizeOtpInput("abc")).toBe("");
  });
});

describe("activation error copy", () => {
  it("explains expiry, revocation, reuse, and rate limits", () => {
    expect(activationErrorMessage("ACTIVATION_EXPIRED")).toMatch(/expired/i);
    expect(activationErrorMessage("ACTIVATION_REVOKED")).toMatch(/revoked/i);
    expect(activationErrorMessage("ACTIVATION_CONSUMED")).toMatch(/already been used/i);
    expect(activationErrorMessage("OTP_ATTEMPTS_EXCEEDED")).toMatch(/too many/i);
    expect(activationErrorMessage("OTP_EXPIRED")).toMatch(/expired/i);
  });

  it("states that SMS is unavailable without pretending a code was sent", () => {
    const message = activationErrorMessage("SMS_NOT_CONFIGURED");
    expect(message).toMatch(/not configured/i);
    expect(message).not.toMatch(/we sent|sent a code|check your messages/i);
  });

  it("falls back safely for unknown codes", () => {
    expect(activationErrorMessage("UNKNOWN")).toMatch(/something went wrong/i);
    expect(activationErrorMessage("UNKNOWN", "Custom")).toBe("Custom");
  });
});
