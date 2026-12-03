/**
 * Customer dashboard status helpers (Phase 4).
 *
 * Protection is only described as confirmed when BOTH conditions hold:
 *   1. the native monitor on this handset reports itself active, and
 *   2. the backend has a recent "enabled" report for the linked device.
 *
 * Anything else is described honestly as local-only, not reporting, unsupported,
 * or unknown. This module never claims remote capture or remote protection.
 */

import type { RegistrationStatus } from "@nox-guard/shared";

export type ProtectionLevel =
  | "confirmed"
  | "local_only"
  | "not_reporting"
  | "off"
  | "unsupported"
  | "unknown";

export interface ProtectionDescriptionInput {
  hasLinkedDevice: boolean;
  backendReportedEnabled: boolean | null;
  backendReportedAt: string | null;
  nativeSupported: boolean | null;
  nativeActive: boolean | null;
  /** Injectable for deterministic tests. */
  now?: number;
  freshnessMinutes?: number;
}

export interface ProtectionDescription {
  level: ProtectionLevel;
  title: string;
  detail: string;
  /** Strictly true only for "confirmed". */
  confirmed: boolean;
}

export const PROTECTION_REPORT_FRESHNESS_MINUTES = 15;

/** A server report is only useful if it is recent. */
export function isReportFresh(
  reportedAt: string | null,
  now: number = Date.now(),
  freshnessMinutes: number = PROTECTION_REPORT_FRESHNESS_MINUTES
): boolean {
  if (!reportedAt) return false;
  const timestamp = new Date(reportedAt).getTime();
  if (Number.isNaN(timestamp)) return false;
  return now - timestamp <= freshnessMinutes * 60_000;
}

export function describeProtection(
  input: ProtectionDescriptionInput
): ProtectionDescription {
  const now = input.now ?? Date.now();
  const freshness = input.freshnessMinutes ?? PROTECTION_REPORT_FRESHNESS_MINUTES;
  const fresh = isReportFresh(input.backendReportedAt, now, freshness);

  if (input.nativeSupported === false) {
    return {
      level: "unsupported",
      title: "Monitoring unsupported",
      detail:
        "This build cannot run NOX Guard's native failed-unlock monitor, so protection cannot be confirmed here.",
      confirmed: false,
    };
  }

  if (!input.hasLinkedDevice) {
    if (input.nativeActive === true) {
      return {
        level: "local_only",
        title: "Monitoring this device only",
        detail:
          "NOX Guard is monitoring this handset, but no device is linked to your account yet. Activate a device to see it here.",
        confirmed: false,
      };
    }
    return {
      level: "unknown",
      title: "No linked device",
      detail:
        "Activate the device registered by your salesperson to connect it to your account.",
      confirmed: false,
    };
  }

  if (input.nativeActive === null || input.nativeSupported === null) {
    return {
      level: "unknown",
      title: "Device state unavailable",
      detail:
        "NOX Guard could not read the native monitor state on this device. Do not assume protection is active.",
      confirmed: false,
    };
  }

  if (input.nativeActive && input.backendReportedEnabled === true && fresh) {
    return {
      level: "confirmed",
      title: "Protection confirmed",
      detail:
        "This device's native monitor is active and NOX Guard has a recent report from it.",
      confirmed: true,
    };
  }

  if (input.nativeActive) {
    return {
      level: "local_only",
      title: "Monitoring on this device",
      detail:
        input.backendReportedEnabled === true
          ? "Monitoring is active here, but the server report is stale. Keep the app open to sync."
          : "Monitoring is active here, but NOX Guard has not confirmed it from the server yet.",
      confirmed: false,
    };
  }

  if (input.backendReportedEnabled === true) {
    return {
      level: "not_reporting",
      title: "Not monitoring right now",
      detail: fresh
        ? "The server has a recent enabled report, but this device is not monitoring now. Start protection again."
        : "The last server report is stale and this device is not monitoring now. Start protection again.",
      confirmed: false,
    };
  }

  return {
    level: "off",
    title: "Protection is off",
    detail: "Monitoring is not running on this device.",
    confirmed: false,
  };
}

export type StatusTone = "ok" | "pending" | "warning" | "danger" | "neutral";

export function registrationStatusTone(status: RegistrationStatus): StatusTone {
  switch (status) {
    case "ACTIVATED":
      return "ok";
    case "SUBMITTED":
    case "UNDER_REVIEW":
    case "WAITING_FOR_ACTIVATION":
    case "SMS_SENT":
      return "pending";
    case "EXPIRED":
    case "REVOKED":
    case "REJECTED":
      return "danger";
    case "DRAFT":
    default:
      return "neutral";
  }
}

export function accountStatusLabel(status: "ACTIVE" | "SUSPENDED"): string {
  return status === "ACTIVE" ? "Active" : "Suspended";
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString();
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString();
}
