/**
 * Customer activation API client (Phase 3).
 *
 * Only the activation ID and the OTP are ever sent. The backend validates the
 * ID, sends the SMS, and performs the atomic claim; this client cannot grant
 * activation on its own.
 *
 * Unlike the generic API client, activation responses carry a stable machine
 * error code (expired, revoked, too many attempts, SMS not configured, …), so
 * the UI can show an accurate state instead of a generic failure.
 */

import { API_BASE_URL } from "@nox-guard/shared";
import type {
  ActivationErrorCode,
  StartActivationResponse,
  VerifyActivationResponse,
} from "@nox-guard/shared";

export type ActivationFailureCode = ActivationErrorCode | "UNKNOWN";

export class ActivationApiError extends Error {
  readonly status: number;
  readonly code: ActivationFailureCode;
  readonly attemptsRemaining?: number;

  constructor(
    message: string,
    status: number,
    code: ActivationFailureCode,
    attemptsRemaining?: number
  ) {
    super(message);
    this.name = "ActivationApiError";
    this.status = status;
    this.code = code;
    this.attemptsRemaining = attemptsRemaining;
  }
}

interface ErrorBody {
  error?: string;
  code?: string;
  details?: { attemptsRemaining?: number } | null;
}

async function post<T>(path: string, body: unknown, token: string): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    let parsed: ErrorBody = {};
    try {
      parsed = (await response.json()) as ErrorBody;
    } catch {
      // Non-JSON error response; use the status.
    }
    throw new ActivationApiError(
      parsed.error || `Request failed with status ${response.status}`,
      response.status,
      (parsed.code as ActivationFailureCode) || "UNKNOWN",
      parsed.details?.attemptsRemaining
    );
  }

  return (await response.json()) as T;
}

export const activationApi = {
  /** Validate the activation ID and ask the backend to send an OTP. */
  start(
    token: string,
    activationId: string
  ): Promise<StartActivationResponse> {
    return post<StartActivationResponse>(
      "/api/activation/start",
      { activationId },
      token
    );
  },

  /** Submit the OTP; the backend consumes the activation atomically.
   * Optionally includes a password the customer creates during self-activation. */
  verify(
    token: string,
    challengeId: string,
    otp: string,
    password?: string
  ): Promise<VerifyActivationResponse> {
    return post<VerifyActivationResponse>(
      "/api/activation/verify",
      { challengeId, otp, ...(password ? { password } : {}) },
      token
    );
  },
};

/** Human-readable copy for each failure code. */
export function activationErrorMessage(
  code: ActivationFailureCode,
  fallback?: string
): string {
  switch (code) {
    case "ACTIVATION_INVALID":
      return "That activation ID was not recognised. Check the code and try again.";
    case "ACTIVATION_NOT_READY":
      return "This activation is still being processed. Try again later.";
    case "ACTIVATION_EXPIRED":
      return "This activation ID has expired. Ask NOX Guard support for a new one.";
    case "ACTIVATION_REVOKED":
      return "This activation ID was revoked. Ask NOX Guard support for a new one.";
    case "ACTIVATION_REJECTED":
      return "This registration was rejected. Contact NOX Guard support.";
    case "ACTIVATION_CONSUMED":
      return "This activation has already been used. If that was not you, contact NOX Guard support.";
    case "ACTIVATION_PAUSED":
      return "Activation is temporarily paused. Please try again later.";
    case "OTP_INVALID":
      return "That verification code is incorrect. Check the SMS and try again.";
    case "OTP_EXPIRED":
      return "That verification code has expired. Request a new code.";
    case "OTP_ATTEMPTS_EXCEEDED":
      return "Too many incorrect codes. Start again with your activation ID to get a new code.";
    case "SMS_NOT_CONFIGURED":
      return "SMS verification is not configured on this server, so no code can be sent. Contact NOX Guard support.";
    case "SMS_DELIVERY_FAILED":
      return "The verification SMS could not be sent. Please try again.";
    case "REGISTRATION_NOT_FOUND":
      return "The registration linked to this code no longer exists.";
    case "RATE_LIMITED":
      return "Too many attempts. Wait a minute and try again.";
    case "INVALID_STATE":
      return "This activation cannot be completed in its current state.";
    default:
      return fallback || "Something went wrong. Please try again.";
  }
}
