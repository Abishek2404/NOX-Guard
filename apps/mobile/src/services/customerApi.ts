/**
 * Customer account/dashboard API client (Phase 4).
 *
 * The backend scopes every response to the signed-in customer's token; this
 * client never sends a customer id. It also never asks for raw identifiers —
 * responses only contain masked values.
 */

import { api, ApiError } from "@/services/api";
import type {
  CustomerDeviceView,
  CustomerOverview,
  CustomerProfileUpdateInput,
  CustomerProtectionReportInput,
  CustomerRegistrationView,
  CustomerSupportRequestInput,
  CustomerSupportRequestResult,
} from "@nox-guard/shared";

function authHeader(token: string) {
  return { Authorization: `Bearer ${token}` };
}

export const customerApi = {
  overview(token: string): Promise<{ overview: CustomerOverview }> {
    return api.get<{ overview: CustomerOverview }>(
      "/api/customer/overview",
      authHeader(token)
    );
  },

  registration(
    token: string,
    registrationId: string
  ): Promise<{ registration: CustomerRegistrationView }> {
    return api.get<{ registration: CustomerRegistrationView }>(
      `/api/customer/registrations/${encodeURIComponent(registrationId)}`,
      authHeader(token)
    );
  },

  device(
    token: string,
    deviceId: string
  ): Promise<{ device: CustomerDeviceView }> {
    return api.get<{ device: CustomerDeviceView }>(
      `/api/customer/devices/${encodeURIComponent(deviceId)}`,
      authHeader(token)
    );
  },

  updateProfile(
    token: string,
    input: CustomerProfileUpdateInput
  ): Promise<{ account: CustomerOverview["account"] }> {
    return api.patch<{ account: CustomerOverview["account"] }>(
      "/api/customer/profile",
      input,
      authHeader(token)
    );
  },

  requestSupport(
    token: string,
    input: CustomerSupportRequestInput
  ): Promise<CustomerSupportRequestResult> {
    return api.post<CustomerSupportRequestResult>(
      "/api/customer/support-requests",
      input,
      authHeader(token)
    );
  },

  reportProtection(
    token: string,
    deviceId: string,
    input: CustomerProtectionReportInput
  ): Promise<{ device: CustomerDeviceView }> {
    return api.post<{ device: CustomerDeviceView }>(
      `/api/customer/devices/${encodeURIComponent(deviceId)}/protection-report`,
      input,
      authHeader(token)
    );
  },
};

/** True when the API rejected the session (expired, revoked, suspended). */
export function isSessionError(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 401 || error.status === 403);
}

/** Human-readable message for a customer API failure. */
export function customerErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401 || error.status === 403) {
      return "Your session is no longer valid. Sign in again.";
    }
    if (error.status === 404) {
      return "That record was not found on your account.";
    }
    if (error.status === 429) {
      return "Too many requests. Wait a minute and try again.";
    }
    return error.message || "NOX Guard could not complete the request.";
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return "Unable to reach NOX Guard. Check your connection and try again.";
}
