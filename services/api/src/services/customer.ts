/**
 * Customer-facing domain views (Phase 4).
 *
 * These helpers turn database rows into the small, safe shape the customer app
 * is allowed to see:
 *   - the raw IMEI/serial number, its hash, the salesperson identifier, and any
 *     activation secret are never included;
 *   - phone numbers are always masked;
 *   - protection state is reported as *last reported by the device*, not as
 *     proof that the native monitor is currently running.
 */

import type {
  CustomerAccountView,
  CustomerDeviceView,
  CustomerNextStep,
  CustomerRegistrationView,
  DeviceIdentifierType,
  RegistrationStatus,
  SmsDeliveryStatus,
  ActivationStatus,
} from "@nox-guard/shared";
import { maskPhone } from "@/services/activation";
import { formatMaskedIdentifier } from "@/services/registration";

export interface CustomerAccountRow {
  id: string;
  email: string;
  name: string | null;
  status: "ACTIVE" | "SUSPENDED";
  phone: string | null;
  createdAt: Date;
  lastLoginAt: Date | null;
}

export interface CustomerRegistrationRow {
  id: string;
  reference: string;
  status: RegistrationStatus;
  customerPhone: string;
  deviceManufacturer: string;
  deviceModel: string;
  deviceOsVersion: string | null;
  identifierType: DeviceIdentifierType;
  imeiLast4: string | null;
  serialLast4: string | null;
  consentAccepted: boolean;
  consentVersion: string;
  consentAcceptedAt: Date;
  activationScheduledAt: Date | null;
  activatedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  activation: {
    status: ActivationStatus;
    activationIdLast4: string;
    expiresAt: Date;
    deliveries?: Array<{ status: SmsDeliveryStatus }>;
  } | null;
  deviceRegistration: { deviceId: string } | null;
}

export interface CustomerDeviceRow {
  deviceId: string;
  deviceManufacturer: string;
  deviceModel: string;
  osVersion: string;
  protectionEnabled: boolean;
  updatedAt: Date;
  customerRegistration: {
    reference: string;
    activatedAt: Date | null;
  } | null;
}

/**
 * Truthful next step for a registration. No message claims that protection is
 * running or that an SMS was delivered — only that the provider accepted it.
 */
export function describeCustomerNextStep(input: {
  status: RegistrationStatus;
  activationScheduledAt: Date | null;
  activatedAt: Date | null;
  updatedAt: Date;
}): CustomerNextStep {
  switch (input.status) {
    case "DRAFT":
      return {
        code: "WAIT_FOR_APPROVAL",
        title: "Not submitted yet",
        detail:
          "Your salesperson has not submitted this registration. Contact them to continue.",
        at: null,
      };
    case "SUBMITTED":
    case "UNDER_REVIEW":
      return {
        code: "WAIT_FOR_APPROVAL",
        title: "Waiting for approval",
        detail:
          "NOX Guard is reviewing this registration. No action is needed from you yet.",
        at: null,
      };
    case "WAITING_FOR_ACTIVATION":
      return {
        code: "ACTIVATION_SCHEDULED",
        title: "Activation scheduled",
        detail:
          "An activation SMS will be sent after the configured delay. Keep the registered phone reachable.",
        at: input.activationScheduledAt?.toISOString() ?? null,
      };
    case "SMS_SENT":
      return {
        code: "CHECK_SMS",
        title: "Check your SMS",
        detail:
          "The SMS provider accepted an activation message. Enter the activation ID and code in “Activate a device”. If it does not arrive, ask support for a resend.",
        at: null,
      };
    case "ACTIVATED":
      return {
        code: "PROTECTION_READY",
        title: "Device linked",
        detail:
          "This device is linked to your account. Check protection status below before relying on monitoring.",
        at: input.activatedAt?.toISOString() ?? null,
      };
    case "REJECTED":
      return {
        code: "CONTACT_SUPPORT",
        title: "Registration rejected",
        detail:
          "This registration was rejected. Contact NOX Guard support or your salesperson for help.",
        at: input.updatedAt.toISOString(),
      };
    case "EXPIRED":
      return {
        code: "CONTACT_SUPPORT",
        title: "Activation expired",
        detail:
          "The activation ID is no longer valid. Ask NOX Guard support for a new activation SMS.",
        at: input.updatedAt.toISOString(),
      };
    case "REVOKED":
      return {
        code: "CONTACT_SUPPORT",
        title: "Activation revoked",
        detail:
          "This activation was revoked. Contact NOX Guard support before trying again.",
        at: input.updatedAt.toISOString(),
      };
    default:
      return {
        code: "CONTACT_SUPPORT",
        title: "Status unavailable",
        detail:
          "NOX Guard could not determine the next step. Contact support for help.",
        at: null,
      };
  }
}

export function toCustomerRegistrationView(
  row: CustomerRegistrationRow
): CustomerRegistrationView {
  const last4 =
    row.identifierType === "IMEI"
      ? row.imeiLast4 ?? ""
      : row.serialLast4 ?? "";

  return {
    id: row.id,
    reference: row.reference,
    status: row.status,
    deviceManufacturer: row.deviceManufacturer,
    deviceModel: row.deviceModel,
    deviceOsVersion: row.deviceOsVersion,
    identifierType: row.identifierType,
    identifierMasked: formatMaskedIdentifier(row.identifierType, last4),
    customerPhoneMasked: maskPhone(row.customerPhone),
    consent: {
      accepted: row.consentAccepted,
      version: row.consentVersion,
      acceptedAt: row.consentAcceptedAt.toISOString(),
    },
    activation: row.activation
      ? {
          status: row.activation.status,
          last4: row.activation.activationIdLast4,
          scheduledAt: row.activationScheduledAt?.toISOString() ?? null,
          expiresAt: row.activation.expiresAt.toISOString(),
          smsDeliveryStatus: row.activation.deliveries?.[0]?.status ?? null,
          activatedAt: row.activatedAt?.toISOString() ?? null,
        }
      : null,
    linkedDeviceId: row.deviceRegistration?.deviceId ?? null,
    nextStep: describeCustomerNextStep({
      status: row.status,
      activationScheduledAt: row.activationScheduledAt,
      activatedAt: row.activatedAt,
      updatedAt: row.updatedAt,
    }),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * `protectionReportedAt` is intentionally null until the device has reported
 * protection as enabled at least once, so the UI cannot imply an unreported
 * device is protected.
 */
export function toCustomerDeviceView(row: CustomerDeviceRow): CustomerDeviceView {
  return {
    deviceId: row.deviceId,
    deviceManufacturer: row.deviceManufacturer,
    deviceModel: row.deviceModel,
    osVersion: row.osVersion,
    protectionReportedEnabled: row.protectionEnabled,
    protectionReportedAt: row.protectionEnabled
      ? row.updatedAt.toISOString()
      : null,
    linkedReference: row.customerRegistration?.reference ?? null,
    linkedAt: row.customerRegistration?.activatedAt?.toISOString() ?? null,
  };
}

export function toCustomerAccountView(
  row: CustomerAccountRow,
  fallbackPhone?: string | null
): CustomerAccountView {
  const phone = row.phone ?? fallbackPhone ?? null;
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    status: row.status,
    phoneMasked: phone ? maskPhone(phone) : null,
    memberSince: row.createdAt.toISOString(),
    lastLoginAt: row.lastLoginAt?.toISOString() ?? null,
  };
}

/**
 * Remove obvious activation IDs, one-time codes, and long device identifiers
 * from free-text support messages before they are persisted in the audit trail.
 * This is defence in depth; customers are also told not to include them.
 */
export function redactSensitiveText(value: string): string {
  return value
    .replace(
      /NXACT[-\s]?[0-9A-HJKMNP-TV-Z]{4}(?:[-\s]?[0-9A-HJKMNP-TV-Z]{4}){3}/gi,
      "[redacted activation id]"
    )
    .replace(/\b\d{12,19}\b/g, "[redacted number]")
    .replace(/\b\d{6}\b/g, "[redacted code]");
}
