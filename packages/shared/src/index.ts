/**
 * @fileoverview Shared types and constants for NOX Guard.
 * Used by both the mobile application and the backend API.
 */

/** Event type for a security event. */
export type SecurityEventType =
  | "failed_unlock"
  | "intruder_photo"
  | "location_captured"
  | "alarm_triggered"
  | "video_captured"
  | "device_reboot"
  | "protection_enabled"
  | "protection_disabled";

export interface SecurityEvent {
  id: string;
  type: SecurityEventType;
  timestamp: string; // ISO 8601
  deviceId: string;
  photoCaptured: boolean;
  photoPath?: string;
  locationCaptured: boolean;
  location?: {
    latitude: number;
    longitude: number;
    accuracy: number;
    timestamp: string;
  };
  emailSent: boolean;
  emailDeliveryId?: string;
  backedUp: boolean;
  deleted: boolean;
}

export interface NewSecurityEventInput {
  type: SecurityEventType;
  deviceId: string;
  photoCaptured?: boolean;
  photoPath?: string;
  locationCaptured?: boolean;
  location?: {
    latitude: number;
    longitude: number;
    accuracy: number;
    timestamp: string;
  };
}

/** Email recipient configured by the user. */
export interface EmailRecipient {
  id: string;
  email: string;
  verified: boolean;
  verificationToken?: string;
  verificationExpiresAt?: string;
  alertsEnabled: boolean;
  includePhoto: boolean;
  includeLocation: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Email delivery record. */
export interface EmailDelivery {
  id: string;
  eventId: string;
  recipientEmail: string;
  status: "pending" | "sent" | "delivered" | "failed" | "retrying";
  providerMessageId?: string;
  errorMessage?: string;
  retryCount: number;
  sentAt?: string;
  deliveredAt?: string;
}

/** Evidence asset stored locally or in the cloud. */
export interface EvidenceAsset {
  id: string;
  eventId: string;
  type: "photo" | "video";
  localPath: string;
  cloudKey?: string;
  cloudUrl?: string; // expiring signed URL
  encrypted: boolean;
  size: number;
  mimeType: string;
  createdAt: string;
  deleted: boolean;
}

/** Device registration record. */
export interface DeviceRegistration {
  id: string;
  deviceId: string;
  deviceModel: string;
  deviceManufacturer: string;
  osVersion: string;
  sdkVersion: number;
  protectionEnabled: boolean;
  failedAttemptThreshold: number;
  cameraEvidenceEnabled: boolean;
  locationEvidenceEnabled: boolean;
  cloudBackupEnabled: boolean;
  alarmEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Compatibility result for a security feature on the device. */
export interface FeatureCompatibility {
  feature: string;
  supported: boolean;
  reason?: string;
  details?: Record<string, unknown>;
}

/** App configuration / settings stored locally. */
export interface AppSettings {
  protectionEnabled: boolean;
  failedAttemptThreshold: number;
  cameraEvidenceEnabled: boolean;
  locationEvidenceEnabled: boolean;
  emailAlertsEnabled: boolean;
  recipientEmail?: string;
  emailVerified: boolean;
  evidenceRetentionDays: number;
  cloudBackupEnabled: boolean;
  alarmEnabled: boolean;
  warningMessage?: string;
  notificationPreferences: {
    securityAlerts: boolean;
    lowBattery: boolean;
  };
}

export const DEFAULT_SETTINGS: AppSettings = {
  protectionEnabled: false,
  failedAttemptThreshold: 3,
  cameraEvidenceEnabled: true,
  locationEvidenceEnabled: true,
  emailAlertsEnabled: false,
  recipientEmail: undefined,
  emailVerified: false,
  evidenceRetentionDays: 30,
  cloudBackupEnabled: false,
  alarmEnabled: false,
  warningMessage: undefined,
  notificationPreferences: {
    securityAlerts: true,
    lowBattery: false,
  },
};

/** Email alert content. */
export interface EmailAlertContent {
  to: string;
  subject: string;
  html: string;
  text: string;
  attachments?: Array<{
    filename: string;
    path: string;
    contentType: string;
  }>;
}

/** Pagination. */
export interface PaginationInput {
  page?: number;
  limit?: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export const EVENT_TYPE_LABELS: Record<SecurityEventType, string> = {
  failed_unlock: "Failed unlock attempt",
  intruder_photo: "Intruder photo captured",
  location_captured: "Location captured",
  alarm_triggered: "Alarm triggered",
  video_captured: "Video evidence captured",
  device_reboot: "Device rebooted",
  protection_enabled: "Protection enabled",
  protection_disabled: "Protection disabled",
};

export const EVENT_TYPE_COLORS: Record<SecurityEventType, string> = {
  failed_unlock: "#ff4d4d",
  intruder_photo: "#a855f7",
  location_captured: "#22d3ee",
  alarm_triggered: "#f59e0b",
  video_captured: "#8b5cf6",
  device_reboot: "#64748b",
  protection_enabled: "#22c55e",
  protection_disabled: "#ef4444",
};

export const API_BASE_URL = process.env.API_BASE_URL || "http://localhost:3333";

/* ------------------------------------------------------------------ */
/* Phase 2 — salesperson customer/device registration                 */
/* ------------------------------------------------------------------ */

/** Lifecycle of a customer/device registration (mirrors the backend enum). */
export type RegistrationStatus =
  | "DRAFT"
  | "SUBMITTED"
  | "UNDER_REVIEW"
  | "WAITING_FOR_ACTIVATION"
  | "SMS_SENT"
  | "ACTIVATED"
  | "REJECTED"
  | "EXPIRED"
  | "REVOKED";

export type DeviceIdentifierType = "IMEI" | "SERIAL";

/** Consent text version captured with every registration. */
export const REGISTRATION_CONSENT_VERSION = "2026-12-02";

export const REGISTRATION_CONSENT_TEXT =
  "I confirm that the customer is present, has been informed that NOX Guard " +
  "will register this device for anti-theft protection, and consents to the " +
  "device details (manufacturer, model, and IMEI or serial number) being " +
  "recorded for that purpose. I understand the IMEI/serial number is stored " +
  "only as a non-reversible hash.";

export const REGISTRATION_STATUS_LABELS: Record<RegistrationStatus, string> = {
  DRAFT: "Draft",
  SUBMITTED: "Submitted",
  UNDER_REVIEW: "Under review",
  WAITING_FOR_ACTIVATION: "Waiting for activation",
  SMS_SENT: "SMS sent",
  ACTIVATED: "Activated",
  REJECTED: "Rejected",
  EXPIRED: "Expired",
  REVOKED: "Revoked",
};

/** Public (safe) view of a registration. Never contains the raw identifier. */
export interface CustomerRegistration {
  id: string;
  reference: string;
  status: RegistrationStatus;
  salespersonId: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string | null;
  customerAddress?: string | null;
  deviceManufacturer: string;
  deviceModel: string;
  deviceOsVersion?: string | null;
  identifierType: DeviceIdentifierType;
  identifierLast4: string;
  consentAccepted: boolean;
  consentVersion: string;
  consentAcceptedAt: string;
  /** Phase 3 activation summary (safe to show; never the raw activation ID). */
  activationStatus?: ActivationStatus | null;
  activationIdLast4?: string | null;
  activationScheduledAt?: string | null;
  activationExpiresAt?: string | null;
  smsDeliveryStatus?: SmsDeliveryStatus | null;
  activatedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateRegistrationInput {
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  customerAddress?: string;
  deviceManufacturer: string;
  deviceModel: string;
  deviceOsVersion?: string;
  imei?: string;
  serialNumber?: string;
  consentAccepted: boolean;
  consentVersion: string;
}

/* ------------------------------------------------------------------ */
/* Phase 3 — activation, SMS delivery, OTP claim                      */
/* ------------------------------------------------------------------ */

/** Mirrors the backend ActivationStatus enum. */
export type ActivationStatus =
  | "PENDING"
  | "READY"
  | "CONSUMED"
  | "EXPIRED"
  | "REVOKED";

/** Mirrors the backend SmsDeliveryStatus enum. */
export type SmsDeliveryStatus =
  | "QUEUED"
  | "SUBMITTED"
  | "ACCEPTED"
  | "SENT"
  | "DELIVERED"
  | "FAILED"
  | "RETRYING"
  | "EXPIRED"
  | "REVOKED";

/** Stable machine-readable error codes returned by activation endpoints. */
export type ActivationErrorCode =
  | "ACTIVATION_INVALID"
  | "ACTIVATION_NOT_READY"
  | "ACTIVATION_EXPIRED"
  | "ACTIVATION_REVOKED"
  | "ACTIVATION_REJECTED"
  | "ACTIVATION_CONSUMED"
  | "ACTIVATION_PAUSED"
  | "OTP_INVALID"
  | "OTP_EXPIRED"
  | "OTP_ATTEMPTS_EXCEEDED"
  | "SMS_NOT_CONFIGURED"
  | "SMS_DELIVERY_FAILED"
  | "REGISTRATION_NOT_FOUND"
  | "INVALID_STATE"
  | "RATE_LIMITED";

export const ACTIVATION_ID_PREFIX = "NXACT";
export const OTP_LENGTH = 6;

export const ACTIVATION_STATUS_LABELS: Record<ActivationStatus, string> = {
  PENDING: "Scheduled",
  READY: "Ready to claim",
  CONSUMED: "Claimed",
  EXPIRED: "Expired",
  REVOKED: "Revoked",
};

export const SMS_DELIVERY_STATUS_LABELS: Record<SmsDeliveryStatus, string> = {
  QUEUED: "Queued",
  SUBMITTED: "Submitted to provider",
  ACCEPTED: "Accepted by provider",
  SENT: "Sent to carrier",
  DELIVERED: "Delivered to handset",
  FAILED: "Failed",
  RETRYING: "Retrying",
  EXPIRED: "Expired",
  REVOKED: "Revoked",
};

/** Admin-configurable activation workflow settings. */
export interface ActivationSettings {
  delayMinutes: number;
  activationTtlMinutes: number;
  otpTtlMinutes: number;
  maxOtpAttempts: number;
  maxSmsAttempts: number;
  paused: boolean;
  updatedAt: string;
}

export interface UpdateActivationSettingsInput {
  delayMinutes?: number;
  activationTtlMinutes?: number;
  otpTtlMinutes?: number;
  maxOtpAttempts?: number;
  maxSmsAttempts?: number;
  paused?: boolean;
}

/**
 * Response to a successful activation-ID validation. Deliberately contains no
 * customer name, email, address, or full phone number.
 */
export interface StartActivationResponse {
  challengeId: string;
  phoneMasked: string;
  activationExpiresAt: string;
  otpExpiresAt: string;
  attemptsRemaining: number;
}

export interface VerifyActivationInput {
  challengeId: string;
  otp: string;
  /** Optional password the customer creates during self-activation.
   * Never logged or stored in plaintext. */
  password?: string;
}

export interface VerifyActivationResponse {
  /** When true, OTP was verified but activation is not yet completed.
   * The customer must create a password to complete activation. */
  requiresPassword?: boolean;
  /** Present only when requiresPassword is false (or absent). */
  registration?: CustomerRegistration;
  /** Present only when requiresPassword is false (or absent). */
  deviceId?: string;
}

export interface ActivationDeliverySummary {
  id: string;
  status: SmsDeliveryStatus;
  provider: string | null;
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  nextAttemptAt: string | null;
  acceptedAt: string | null;
  sentAt: string | null;
  deliveredAt: string | null;
  createdAt: string;
}

/** Super-admin view of activation state. Never includes the raw activation ID. */
export interface ActivationAdminDetail {
  registrationId: string;
  reference: string;
  registrationStatus: RegistrationStatus;
  customerPhoneMasked: string;
  scheduledAt: string | null;
  activation: {
    status: ActivationStatus;
    activationIdLast4: string;
    expiresAt: string;
    consumedAt: string | null;
    revokedAt: string | null;
    revokedReason: string | null;
    createdAt: string;
  } | null;
  deliveries: ActivationDeliverySummary[];
}

/* ------------------------------------------------------------------ */
/* Phase 4 — customer account, dashboard, and support                 */
/* ------------------------------------------------------------------ */

/** Supported reasons a customer can raise a support request for. */
export type CustomerSupportCategory =
  | "activation_help"
  | "account_access"
  | "device_issue"
  | "account_deletion"
  | "other";

export const CUSTOMER_SUPPORT_CATEGORY_LABELS: Record<
  CustomerSupportCategory,
  string
> = {
  activation_help: "Activation help",
  account_access: "Account access",
  device_issue: "Device or protection issue",
  account_deletion: "Request account deletion",
  other: "Something else",
};

/** Truthful "what happens next" state derived from the registration status. */
export type CustomerNextStepCode =
  | "WAIT_FOR_APPROVAL"
  | "ACTIVATION_SCHEDULED"
  | "CHECK_SMS"
  | "CLAIM_DEVICE"
  | "PROTECTION_READY"
  | "CONTACT_SUPPORT";

export interface CustomerNextStep {
  code: CustomerNextStepCode;
  title: string;
  detail: string;
  /** ISO timestamp the step refers to (scheduled/activated), or null. */
  at: string | null;
}

/** The customer's own account, with the phone number masked. */
export interface CustomerAccountView {
  id: string;
  email: string;
  name: string | null;
  status: "ACTIVE" | "SUSPENDED";
  phoneMasked: string | null;
  memberSince: string;
  lastLoginAt: string | null;
}

/**
 * Customer-facing registration view. Deliberately excludes the raw IMEI/serial,
 * the identifier hash, the salesperson identifier, and any activation secret.
 */
export interface CustomerRegistrationView {
  id: string;
  reference: string;
  status: RegistrationStatus;
  deviceManufacturer: string;
  deviceModel: string;
  deviceOsVersion: string | null;
  identifierType: DeviceIdentifierType;
  /** e.g. "•••• •••• •••• 3809" — never the full number. */
  identifierMasked: string;
  customerPhoneMasked: string;
  consent: {
    accepted: boolean;
    version: string;
    acceptedAt: string;
  };
  activation: {
    status: ActivationStatus;
    last4: string;
    scheduledAt: string | null;
    expiresAt: string | null;
    smsDeliveryStatus: SmsDeliveryStatus | null;
    activatedAt: string | null;
  } | null;
  linkedDeviceId: string | null;
  nextStep: CustomerNextStep;
  createdAt: string;
  updatedAt: string;
}

/**
 * A device linked to the signed-in customer. `protectionReportedEnabled` is the
 * last state the device reported to the backend; it is not proof that the
 * native monitor is currently running on the handset.
 */
export interface CustomerDeviceView {
  deviceId: string;
  deviceManufacturer: string;
  deviceModel: string;
  osVersion: string;
  protectionReportedEnabled: boolean;
  protectionReportedAt: string | null;
  linkedReference: string | null;
  linkedAt: string | null;
}

export interface CustomerOverview {
  account: CustomerAccountView;
  registrations: CustomerRegistrationView[];
  devices: CustomerDeviceView[];
  serverTime: string;
}

export interface CustomerProfileUpdateInput {
  name: string;
}

export interface CustomerSupportRequestInput {
  category: CustomerSupportCategory;
  message: string;
}

export interface CustomerSupportRequestResult {
  ok: true;
  /** Human-readable reference for the logged request. */
  reference: string;
  message: string;
}

export interface CustomerProtectionReportInput {
  /** True only when the native monitor reported itself active on the device. */
  active: boolean;
}

/* ------------------------------------------------------------------ */
/* Phase 5 — super-admin management, reports, and audit               */
/* ------------------------------------------------------------------ */

/** Platform-wide report derived from live database queries. */
export interface PlatformReport {
  generatedAt: string;
  dateRange: { from: string | null; to: string | null };
  accounts: PlatformAccountSummary;
  registrations: PlatformRegistrationSummary;
  activations: PlatformActivationSummary;
  smsDeliveries: PlatformSmsDeliverySummary;
  audit: PlatformAuditSummary;
}

export interface PlatformAccountSummary {
  total: number;
  byRole: Record<string, number>;
  byStatus: Record<string, number>;
  createdInRange: number;
}

export interface PlatformRegistrationSummary {
  total: number;
  byStatus: Record<string, number>;
  createdInRange: number;
  activatedInRange: number;
}

export interface PlatformActivationSummary {
  total: number;
  byStatus: Record<string, number>;
  consumedInRange: number;
  revokedInRange: number;
  expiredInRange: number;
}

export interface PlatformSmsDeliverySummary {
  total: number;
  byStatus: Record<string, number>;
  acceptedInRange: number;
  failedInRange: number;
}

export interface PlatformAuditSummary {
  total: number;
  byAction: Record<string, number>;
  byResult: Record<string, number>;
  inRange: number;
}

/** Filterable audit log entry as returned to the super-admin UI. */
export interface AuditLogEntry {
  id: string;
  actorId?: string | null;
  actorRole?: string | null;
  actorEmail?: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  result: string;
  metadata?: unknown;
  ipAddress?: string | null;
  createdAt: string;
}

/** Paginated audit log list. */
export interface AuditLogListResponse {
  logs: AuditLogEntry[];
  total: number;
  page: number;
  limit: number;
}
