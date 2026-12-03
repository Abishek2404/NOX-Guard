/**
 * Registration domain helpers.
 *
 * Sensitive device identifiers (IMEI / serial number) are NEVER stored raw.
 * We keep:
 *   - a keyed HMAC-SHA256 hash, used for duplicate detection (unique index)
 *   - the last four characters, used only for masked display
 *
 * Hashing with a secret (not plain SHA-256) prevents offline enumeration of
 * IMEI space if the database is ever exposed.
 */

import { createHmac, randomBytes } from "crypto";
import { config } from "@/config/env";
import type {
  ActivationStatus,
  CustomerRegistration,
  DeviceIdentifierType,
  RegistrationStatus,
  SmsDeliveryStatus,
} from "@nox-guard/shared";

export interface RegistrationRecord {
  id: string;
  reference: string;
  status: RegistrationStatus;
  salespersonId: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string | null;
  customerAddress: string | null;
  deviceManufacturer: string;
  deviceModel: string;
  deviceOsVersion: string | null;
  identifierType: DeviceIdentifierType;
  imeiHash: string | null;
  imeiLast4: string | null;
  serialHash: string | null;
  serialLast4: string | null;
  consentAccepted: boolean;
  consentVersion: string;
  consentAcceptedAt: Date;
  consentTextSnapshot: string | null;
  activationScheduledAt?: Date | null;
  activatedAt?: Date | null;
  activation?: {
    status: ActivationStatus;
    activationIdLast4: string;
    expiresAt: Date;
    deliveries?: Array<{ status: SmsDeliveryStatus }>;
  } | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Uppercase, strip spaces/hyphens. IMEI digits and serials survive unchanged. */
export function normalizeIdentifier(value: string): string {
  return value.replace(/[\s-]/g, "").toUpperCase();
}

export function isValidImei(value: string): boolean {
  // Standard IMEI is 15 digits. Deliberately no Luhn check here: some devices
  // expose 14-digit IMEIs and rejecting them would block legitimate devices.
  return /^\d{15}$/.test(normalizeIdentifier(value));
}

export function isValidSerial(value: string): boolean {
  return /^[A-Z0-9]{6,32}$/.test(normalizeIdentifier(value));
}

export function hashIdentifier(
  type: DeviceIdentifierType,
  value: string
): string {
  const normalized = normalizeIdentifier(value);
  return createHmac("sha256", config.identifierHashSecret)
    .update(`${type}:${normalized}`)
    .digest("hex");
}

export function identifierLast4(value: string): string {
  return normalizeIdentifier(value).slice(-4);
}

export function generateReference(): string {
  return `NX-${randomBytes(3).toString("hex").toUpperCase()}`;
}

/**
 * Convert a database record into the public shape. The hash columns stay on the
 * server; the client only ever receives the last four digits.
 */
export function toPublicRegistration(
  record: RegistrationRecord
): CustomerRegistration {
  const last4 =
    record.identifierType === "IMEI"
      ? record.imeiLast4 ?? ""
      : record.serialLast4 ?? "";

  return {
    id: record.id,
    reference: record.reference,
    status: record.status,
    salespersonId: record.salespersonId,
    customerName: record.customerName,
    customerPhone: record.customerPhone,
    customerEmail: record.customerEmail,
    customerAddress: record.customerAddress,
    deviceManufacturer: record.deviceManufacturer,
    deviceModel: record.deviceModel,
    deviceOsVersion: record.deviceOsVersion,
    identifierType: record.identifierType,
    identifierLast4: last4,
    consentAccepted: record.consentAccepted,
    consentVersion: record.consentVersion,
    consentAcceptedAt: record.consentAcceptedAt.toISOString(),
    activationStatus: record.activation?.status ?? null,
    activationIdLast4: record.activation?.activationIdLast4 ?? null,
    activationScheduledAt:
      record.activationScheduledAt?.toISOString() ?? null,
    activationExpiresAt: record.activation?.expiresAt?.toISOString() ?? null,
    smsDeliveryStatus: record.activation?.deliveries?.[0]?.status ?? null,
    activatedAt: record.activatedAt?.toISOString() ?? null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

/** Masked display value, e.g. "•••• •••• •••• 1234". */
export function formatMaskedIdentifier(
  type: DeviceIdentifierType,
  last4: string
): string {
  if (!last4) return type === "IMEI" ? "IMEI not recorded" : "Serial not recorded";
  return type === "IMEI" ? `•••• •••• •••• ${last4}` : `••••${last4}`;
}
