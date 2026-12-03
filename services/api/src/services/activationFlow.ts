/**
 * Activation workflow (Phase 3).
 *
 * Responsibilities:
 *   - admin approval / rejection / scheduling
 *   - activation-ID issuance (hash-only storage, one-time reveal to the actor)
 *   - SMS delivery with provider-boundary state tracking
 *   - OTP challenge creation and verification
 *   - atomic, single-use customer claim
 *
 * The mobile app never decides any of this; it only submits an activation ID
 * and an OTP.
 */

import { randomUUID } from "crypto";
import {
  ActivationStatus,
  RegistrationStatus,
  SmsDeliveryStatus,
} from "@prisma/client";
import type {
  ActivationAdminDetail,
  ActivationErrorCode,
  ActivationSettings,
  CustomerRegistration,
} from "@nox-guard/shared";
import { recordAudit } from "@/services/audit";
import { hashPassword } from "@/auth/password";
import {
  activationIdLast4,
  activationScheduleAt,
  addMinutes,
  buildActivationSms,
  buildOtpSms,
  formatActivationId,
  generateActivationId,
  generateOtp,
  hashActivationId,
  hashOtp,
  isExpired,
  maskPhone,
  normalizeActivationId,
  smsRetryDelayMinutes,
  verifyOtp,
} from "@/services/activation";
import {
  SmsNotConfiguredError,
  SmsProviderError,
  getSmsProvider,
} from "@/services/sms";
import * as repo from "@/repositories/activation";
import { db } from "@/services/db";

export interface Actor {
  id: string | null;
  role: string | null;
  ip?: string | null;
}

export class ActivationFlowError extends Error {
  constructor(
    readonly code: ActivationErrorCode,
    message: string,
    readonly statusCode: number,
    readonly meta?: Record<string, unknown>
  ) {
    super(message);
    this.name = "ActivationFlowError";
  }
}

function invalid(message = "Activation ID is invalid, expired, or already used.") {
  return new ActivationFlowError("ACTIVATION_INVALID", message, 404);
}

function conflict(code: ActivationErrorCode, message: string) {
  return new ActivationFlowError(code, message, 409);
}

function gone(code: ActivationErrorCode, message: string) {
  return new ActivationFlowError(code, message, 410);
}

function audit(
  actor: Actor | null,
  action: string,
  input: {
    result?: "success" | "failure";
    targetType?: string;
    targetId?: string | null;
    metadata?: Record<string, unknown>;
    ip?: string | null;
  } = {}
) {
  return recordAudit({
    actorId: actor?.id ?? null,
    actorRole: actor?.role ?? "SYSTEM",
    action,
    targetType: input.targetType ?? "registration",
    targetId: input.targetId ?? null,
    result: input.result ?? "success",
    metadata: (input.metadata ?? null) as never,
    ipAddress: input.ip ?? actor?.ip ?? null,
  });
}

export function toPublicSettings(settings: {
  delayMinutes: number;
  activationTtlMinutes: number;
  otpTtlMinutes: number;
  maxOtpAttempts: number;
  maxSmsAttempts: number;
  paused: boolean;
  updatedAt: Date;
}): ActivationSettings {
  return {
    delayMinutes: settings.delayMinutes,
    activationTtlMinutes: settings.activationTtlMinutes,
    otpTtlMinutes: settings.otpTtlMinutes,
    maxOtpAttempts: settings.maxOtpAttempts,
    maxSmsAttempts: settings.maxSmsAttempts,
    paused: settings.paused,
    updatedAt: settings.updatedAt.toISOString(),
  };
}

/* ------------------------------------------------------------------ */
/* Admin configuration                                                 */
/* ------------------------------------------------------------------ */

export async function getActivationSettings(): Promise<ActivationSettings> {
  return toPublicSettings(await repo.getOrCreateSettings());
}

export async function updateActivationSettings(input: {
  patch: Partial<{
    delayMinutes: number;
    activationTtlMinutes: number;
    otpTtlMinutes: number;
    maxOtpAttempts: number;
    maxSmsAttempts: number;
    paused: boolean;
  }>;
  actor: Actor;
}): Promise<ActivationSettings> {
  const updated = await repo.updateSettings({
    ...input.patch,
    ...(input.actor.id ? { updatedBy: { connect: { id: input.actor.id } } } : {}),
  });
  await audit(input.actor, "activation.settings.update", {
    metadata: { ...input.patch },
  });
  return toPublicSettings(updated);
}

export async function setActivationPaused(input: {
  paused: boolean;
  actor: Actor;
}): Promise<ActivationSettings> {
  const updated = await repo.updateSettings({ paused: input.paused });
  await audit(
    input.actor,
    input.paused ? "activation.pause" : "activation.resume",
    { metadata: { paused: input.paused } }
  );
  return toPublicSettings(updated);
}

/* ------------------------------------------------------------------ */
/* Approval / rejection                                                */
/* ------------------------------------------------------------------ */

const BLOCKED_FOR_APPROVAL = new Set<RegistrationStatus>([
  RegistrationStatus.ACTIVATED,
  RegistrationStatus.REJECTED,
  RegistrationStatus.REVOKED,
]);

/** Only these states can never be reissued; EXPIRED may be re-opened. */
const BLOCKED_FOR_ISSUANCE = new Set<RegistrationStatus>([
  RegistrationStatus.ACTIVATED,
  RegistrationStatus.REJECTED,
  RegistrationStatus.REVOKED,
]);

/** A finalised registration can never be rejected again. */
const BLOCKED_FOR_REJECTION = new Set<RegistrationStatus>([
  RegistrationStatus.ACTIVATED,
  RegistrationStatus.REJECTED,
  RegistrationStatus.REVOKED,
  RegistrationStatus.EXPIRED,
]);

export async function approveRegistration(input: {
  registrationId: string;
  actor: Actor;
  immediate?: boolean;
}): Promise<{
  scheduledAt: string;
  activationId: string | null;
  expiresAt: string | null;
}> {
  const registration = await repo.getRegistrationRecord(input.registrationId);
  if (!registration) {
    throw new ActivationFlowError(
      "REGISTRATION_NOT_FOUND",
      "Registration not found",
      404
    );
  }
  if (BLOCKED_FOR_APPROVAL.has(registration.status)) {
    throw conflict(
      "INVALID_STATE",
      `A registration in status ${registration.status} cannot be approved.`
    );
  }
  const settings = await repo.getOrCreateSettings();
  if (input.immediate && settings.paused) {
    throw new ActivationFlowError(
      "ACTIVATION_PAUSED",
      "Activation processing is paused.",
      503
    );
  }

  const now = new Date();
  const scheduledAt = input.immediate
    ? now
    : activationScheduleAt(now, settings.delayMinutes);

  const scheduled = await repo.scheduleRegistration({
    id: registration.id,
    approvedById: input.actor.id,
    now,
    scheduledAt,
    allowExpired: registration.status === RegistrationStatus.EXPIRED,
  });
  if (!scheduled) {
    throw conflict("INVALID_STATE", "Registration could not be approved.");
  }

  await audit(input.actor, "activation.approve", {
    targetId: registration.id,
    metadata: {
      immediate: Boolean(input.immediate),
      scheduledAt: scheduledAt.toISOString(),
      delayMinutes: settings.delayMinutes,
    },
  });

  if (!input.immediate) {
    return { scheduledAt: scheduledAt.toISOString(), activationId: null, expiresAt: null };
  }

  const issued = await issueActivationForRegistration({
    registrationId: registration.id,
    actor: input.actor,
    reason: "immediate_approval",
  });

  return {
    scheduledAt: scheduledAt.toISOString(),
    activationId: issued.activationId,
    expiresAt: issued.expiresAt,
  };
}

export async function rejectRegistration(input: {
  registrationId: string;
  actor: Actor;
  reason: string;
}): Promise<void> {
  const registration = await repo.getRegistrationRecord(input.registrationId);
  if (!registration) {
    throw new ActivationFlowError(
      "REGISTRATION_NOT_FOUND",
      "Registration not found",
      404
    );
  }
  if (BLOCKED_FOR_REJECTION.has(registration.status)) {
    throw conflict("INVALID_STATE", "Registration is already finalised.");
  }

  const updated = await repo.setRegistrationStatus(
    registration.id,
    [
      RegistrationStatus.SUBMITTED,
      RegistrationStatus.UNDER_REVIEW,
      RegistrationStatus.WAITING_FOR_ACTIVATION,
      RegistrationStatus.SMS_SENT,
    ],
    RegistrationStatus.REJECTED
  );
  if (!updated) {
    throw conflict("INVALID_STATE", "Registration could not be rejected.");
  }

  // Revoke the activation record after the rejection so the registration keeps
  // its REJECTED status (revoking first would move it to REVOKED).
  const activation = await repo.findActivationForRegistration(registration.id);
  if (
    activation &&
    (activation.status === ActivationStatus.READY ||
      activation.status === ActivationStatus.PENDING)
  ) {
    await repo.revokeActivationRecord({
      activationId: activation.id,
      reason: `registration rejected: ${input.reason}`,
      now: new Date(),
    });
  }

  await audit(input.actor, "activation.reject", {
    targetId: registration.id,
    metadata: { reason: input.reason },
  });
}

/* ------------------------------------------------------------------ */
/* Issuance + SMS delivery                                             */
/* ------------------------------------------------------------------ */

export interface IssuedActivation {
  activationId: string;
  expiresAt: string;
  deliveryStatus: SmsDeliveryStatus;
}

export async function issueActivationForRegistration(input: {
  registrationId: string;
  actor: Actor;
  reason: string;
}): Promise<IssuedActivation> {
  const settings = await repo.getOrCreateSettings();
  if (settings.paused) {
    throw new ActivationFlowError(
      "ACTIVATION_PAUSED",
      "Activation processing is paused.",
      503
    );
  }

  const registration = await repo.getRegistrationRecord(input.registrationId);
  if (!registration) {
    throw new ActivationFlowError(
      "REGISTRATION_NOT_FOUND",
      "Registration not found",
      404
    );
  }
  if (BLOCKED_FOR_ISSUANCE.has(registration.status)) {
    throw conflict(
      "INVALID_STATE",
      `A registration in status ${registration.status} cannot be activated.`
    );
  }

  const now = new Date();

  // An admin issuing directly from SUBMITTED/UNDER_REVIEW/EXPIRED implicitly
  // approves (or re-opens) the registration.
  if (
    registration.status === RegistrationStatus.SUBMITTED ||
    registration.status === RegistrationStatus.UNDER_REVIEW ||
    registration.status === RegistrationStatus.EXPIRED
  ) {
    const scheduled = await repo.scheduleRegistration({
      id: registration.id,
      approvedById: input.actor.id,
      now,
      scheduledAt: now,
      allowExpired: registration.status === RegistrationStatus.EXPIRED,
    });
    if (!scheduled) {
      throw conflict("INVALID_STATE", "Registration could not be approved.");
    }
  }

  const rawActivationId = generateActivationId();
  const expiresAt = addMinutes(now, settings.activationTtlMinutes);

  const activation = await repo.upsertActivation({
    registrationId: registration.id,
    activationIdHash: hashActivationId(rawActivationId),
    activationIdLast4: activationIdLast4(rawActivationId),
    expiresAt,
    issuedById: input.actor.id,
  });
  if (!activation) {
    throw conflict(
      "ACTIVATION_CONSUMED",
      "This registration has already been activated."
    );
  }

  const delivery = await repo.createDelivery({
    activationId: activation.activationId,
    phone: registration.customerPhone,
    maxAttempts: settings.maxSmsAttempts,
  });

  const deliveryResult = await attemptDelivery({
    deliveryId: delivery.id,
    rawActivationId,
    settings,
  });

  await audit(input.actor, "activation.issue", {
    targetId: registration.id,
    result: deliveryResult.status === SmsDeliveryStatus.ACCEPTED ? "success" : "failure",
    metadata: {
      reason: input.reason,
      activationIdLast4: activationIdLast4(rawActivationId),
      expiresAt: expiresAt.toISOString(),
      deliveryStatus: deliveryResult.status,
    },
  });

  return {
    activationId: formatActivationId(rawActivationId),
    expiresAt: expiresAt.toISOString(),
    deliveryStatus: deliveryResult.status,
  };
}

/**
 * Send one already-created delivery. `rawActivationId` is held only in memory
 * for this call and is never persisted.
 */
async function attemptDelivery(input: {
  deliveryId: string;
  rawActivationId: string;
  settings: Awaited<ReturnType<typeof repo.getOrCreateSettings>>;
}): Promise<{ status: SmsDeliveryStatus }> {
  const delivery = await repo.getDeliveryForSend(input.deliveryId);
  if (!delivery) {
    throw new ActivationFlowError(
      "INVALID_STATE",
      "SMS delivery record not found",
      404
    );
  }

  const activation = delivery.activation;
  if (activation.status !== ActivationStatus.READY) {
    const status =
      activation.status === ActivationStatus.REVOKED
        ? SmsDeliveryStatus.REVOKED
        : SmsDeliveryStatus.EXPIRED;
    await repo.markDeliveryFailed({
      deliveryId: delivery.id,
      status,
      error: `Activation is ${activation.status}`,
      nextAttemptAt: null,
    });
    return { status };
  }

  if (delivery.attempts >= delivery.maxAttempts) {
    await repo.markDeliveryFailed({
      deliveryId: delivery.id,
      status: SmsDeliveryStatus.FAILED,
      error: "Retry limit reached",
      nextAttemptAt: null,
    });
    return { status: SmsDeliveryStatus.FAILED };
  }

  const began = await repo.beginDeliveryAttempt(delivery.id);
  if (!began) {
    return { status: delivery.status };
  }

  const provider = getSmsProvider();
  if (!provider.isConfigured()) {
    await repo.markDeliveryFailed({
      deliveryId: delivery.id,
      status: SmsDeliveryStatus.FAILED,
      error: new SmsNotConfiguredError().message,
      nextAttemptAt: null,
    });
    return { status: SmsDeliveryStatus.FAILED };
  }

  const body = buildActivationSms({
    activationId: input.rawActivationId,
    ttlMinutes: input.settings.activationTtlMinutes,
  });

  try {
    const result = await provider.send({
      to: delivery.phone,
      body,
    });
    await repo.markDeliverySubmitted({
      deliveryId: delivery.id,
      provider: result.provider,
      providerMessageId: result.providerMessageId,
      now: new Date(),
    });
    // Provider acceptance only moves the registration to SMS_SENT. It never
    // marks the device activated. SUBMITTED means the provider accepted the
    // API request — not that the handset received the message.
    await repo.markRegistrationSmsAccepted(activation.registrationId);
    return { status: result.deliveryState };
  } catch (error) {
    if (error instanceof SmsNotConfiguredError) {
      await repo.markDeliveryFailed({
        deliveryId: delivery.id,
        status: SmsDeliveryStatus.FAILED,
        error: error.message,
        nextAttemptAt: null,
      });
      return { status: SmsDeliveryStatus.FAILED };
    }

    const message =
      error instanceof SmsProviderError
        ? error.message
        : "SMS provider request failed";

    // A timeout is ambiguous: the provider may have accepted the message. Do
    // not automatically reissue (which would invalidate a delivered ID).
    const ambiguous = message.toLowerCase().includes("timed out");
    const nextAttemptAt = ambiguous
      ? null
      : addMinutes(new Date(), smsRetryDelayMinutes(delivery.attempts + 1));
    const status =
      ambiguous || delivery.attempts + 1 >= delivery.maxAttempts
        ? SmsDeliveryStatus.FAILED
        : SmsDeliveryStatus.RETRYING;

    await repo.markDeliveryFailed({
      deliveryId: delivery.id,
      status,
      error: message,
      nextAttemptAt,
    });
    return { status };
  }
}

export async function retrySmsDelivery(input: {
  deliveryId: string;
  actor: Actor;
}): Promise<IssuedActivation> {
  const delivery = await repo.getDeliveryForSend(input.deliveryId);
  if (!delivery) {
    throw new ActivationFlowError(
      "INVALID_STATE",
      "SMS delivery record not found",
      404
    );
  }
  if (
    delivery.status !== SmsDeliveryStatus.FAILED &&
    delivery.status !== SmsDeliveryStatus.RETRYING &&
    delivery.status !== SmsDeliveryStatus.QUEUED
  ) {
    throw conflict(
      "INVALID_STATE",
      "Only failed, queued, or retrying deliveries can be retried."
    );
  }

  // Safe retry generates a fresh activation ID; the previous ID is invalidated
  // so a stale message can never be claimed twice.
  const issued = await issueActivationForRegistration({
    registrationId: delivery.activation.registrationId,
    actor: input.actor,
    reason: "sms_retry",
  });

  await audit(input.actor, "activation.sms.retry", {
    targetId: delivery.activation.registrationId,
    metadata: {
      previousDeliveryId: delivery.id,
      newDeliveryStatus: issued.deliveryStatus,
    },
  });

  return issued;
}

/* ------------------------------------------------------------------ */
/* Revoke / expire                                                     */
/* ------------------------------------------------------------------ */

export async function revokeRegistrationActivation(input: {
  registrationId: string;
  reason: string;
  actor: Actor;
}): Promise<void> {
  const activation = await repo.findActivationForRegistration(
    input.registrationId
  );
  if (!activation) {
    throw new ActivationFlowError(
      "ACTIVATION_INVALID",
      "This registration has no activation to revoke.",
      404
    );
  }
  const revoked = await repo.revokeActivation(
    activation.id,
    input.registrationId,
    input.reason,
    new Date()
  );
  if (!revoked) {
    throw conflict("INVALID_STATE", "Activation is already consumed or finalised.");
  }

  await audit(input.actor, "activation.revoke", {
    targetId: input.registrationId,
    metadata: { reason: input.reason },
  });
}

export async function expireRegistrationActivation(input: {
  registrationId: string;
  actor: Actor;
}): Promise<void> {
  const activation = await repo.findActivationForRegistration(
    input.registrationId
  );
  if (!activation) {
    throw new ActivationFlowError(
      "ACTIVATION_INVALID",
      "This registration has no activation to expire.",
      404
    );
  }
  if (activation.status !== ActivationStatus.READY) {
    throw conflict("INVALID_STATE", "Only a ready activation can be expired.");
  }

  await repo.expireActivationById(activation.id, new Date());
  await audit(input.actor, "activation.expire", {
    targetId: input.registrationId,
  });
}

/* ------------------------------------------------------------------ */
/* Customer claim                                                      */
/* ------------------------------------------------------------------ */

export async function startClaim(input: {
  activationId: string;
  actor: Actor;
}): Promise<{
  challengeId: string;
  phoneMasked: string;
  activationExpiresAt: string;
  otpExpiresAt: string;
  attemptsRemaining: number;
}> {
  const settings = await repo.getOrCreateSettings();
  if (settings.paused) {
    throw new ActivationFlowError(
      "ACTIVATION_PAUSED",
      "Activation processing is paused. Please try again later.",
      503
    );
  }

  const normalized = normalizeActivationId(input.activationId);
  if (!normalized) throw invalid();

  const activation = await repo.findActivationByHash(
    hashActivationId(normalized)
  );
  if (!activation) throw invalid();

  const now = new Date();

  if (activation.status === ActivationStatus.CONSUMED) {
    throw conflict(
      "ACTIVATION_CONSUMED",
      "This activation has already been used."
    );
  }
  if (activation.status === ActivationStatus.REVOKED) {
    throw gone("ACTIVATION_REVOKED", "This activation is no longer valid.");
  }
  if (activation.status === ActivationStatus.EXPIRED) {
    throw gone("ACTIVATION_EXPIRED", "This activation has expired.");
  }
  if (activation.status === ActivationStatus.PENDING) {
    throw conflict(
      "ACTIVATION_NOT_READY",
      "This activation is not ready yet."
    );
  }
  if (isExpired(activation.expiresAt, now)) {
    await repo.expireActivationById(activation.id, now);
    throw gone("ACTIVATION_EXPIRED", "This activation has expired.");
  }

  if (
    activation.registration.status === RegistrationStatus.REJECTED ||
    activation.registration.status === RegistrationStatus.EXPIRED ||
    activation.registration.status === RegistrationStatus.REVOKED ||
    activation.registration.status === RegistrationStatus.ACTIVATED
  ) {
    throw gone("ACTIVATION_REVOKED", "This activation is no longer valid.");
  }

  const provider = getSmsProvider();
  if (!provider.isConfigured()) {
    await audit(input.actor, "activation.claim.start", {
      targetId: activation.registration.id,
      result: "failure",
      metadata: { reason: "sms_not_configured" },
    });
    throw new ActivationFlowError(
      "SMS_NOT_CONFIGURED",
      "SMS delivery is not configured. Contact NOX Guard support.",
      503
    );
  }

  const challengeId = randomUUID();
  const otp = generateOtp();
  const otpExpiresAt = addMinutes(now, settings.otpTtlMinutes);

  // Send before persisting the challenge: if SMS fails, no valid OTP exists.
  try {
    await provider.send({
      to: activation.registration.customerPhone,
      body: buildOtpSms({ otp, ttlMinutes: settings.otpTtlMinutes }),
    });
  } catch (error) {
    const message =
      error instanceof SmsProviderError
        ? error.message
        : "SMS provider request failed";
    await audit(input.actor, "activation.claim.start", {
      targetId: activation.registration.id,
      result: "failure",
      metadata: { reason: "sms_delivery_failed" },
    });
    throw new ActivationFlowError(
      "SMS_DELIVERY_FAILED",
      "The verification code could not be sent. Please try again.",
      502
    );
  }

  await repo.createChallenge({
    id: challengeId,
    activationId: activation.id,
    otpHash: hashOtp(challengeId, otp),
    expiresAt: otpExpiresAt,
    maxAttempts: settings.maxOtpAttempts,
  });

  await audit(input.actor, "activation.claim.start", {
    targetId: activation.registration.id,
    metadata: { challengeId },
  });

  return {
    challengeId,
    phoneMasked: maskPhone(activation.registration.customerPhone),
    activationExpiresAt: activation.expiresAt.toISOString(),
    otpExpiresAt: otpExpiresAt.toISOString(),
    attemptsRemaining: settings.maxOtpAttempts,
  };
}

export async function verifyClaim(input: {
  challengeId: string;
  otp: string;
  customerId: string;
  /** Optional password the customer creates during self-activation.
   * When provided, activation is completed immediately. When omitted,
   * the challenge is marked as verified and the customer must return
   * with a password to complete activation. */
  password?: string;
  actor: Actor;
}): Promise<{
  requiresPassword?: boolean;
  challengeId?: string;
  registration?: CustomerRegistration;
  deviceId?: string;
}> {
  const now = new Date();
  const challenge = await repo.getChallengeWithActivation(input.challengeId);
  if (!challenge) {
    // The challenge ID is an unguessable UUID; a generic message avoids
    // confirming whether a particular activation exists.
    throw new ActivationFlowError("OTP_INVALID", "Invalid verification code.", 401);
  }

  if (challenge.consumedAt) {
    throw conflict(
      "ACTIVATION_CONSUMED",
      "This activation has already been used."
    );
  }
  if (isExpired(challenge.expiresAt, now)) {
    throw gone("OTP_EXPIRED", "This verification code has expired.");
  }

  const activation = challenge.activation;
  if (activation.status === ActivationStatus.CONSUMED) {
    throw conflict(
      "ACTIVATION_CONSUMED",
      "This activation has already been used."
    );
  }
  if (activation.status === ActivationStatus.REVOKED) {
    throw gone("ACTIVATION_REVOKED", "This activation is no longer valid.");
  }
  if (activation.status === ActivationStatus.EXPIRED) {
    throw gone("ACTIVATION_EXPIRED", "This activation has expired.");
  }
  if (isExpired(activation.expiresAt, now)) {
    await repo.expireActivationById(activation.id, now);
    throw gone("ACTIVATION_EXPIRED", "This activation has expired.");
  }

  if (
    activation.registration.status === RegistrationStatus.REJECTED ||
    activation.registration.status === RegistrationStatus.EXPIRED ||
    activation.registration.status === RegistrationStatus.REVOKED ||
    activation.registration.status === RegistrationStatus.ACTIVATED
  ) {
    throw gone("ACTIVATION_REVOKED", "This activation is no longer valid.");
  }

  const attempts = await repo.consumeChallengeAttempt(challenge.id, now);
  if (attempts === null) {
    await audit(input.actor, "activation.claim.verify", {
      targetId: activation.registrationId,
      result: "failure",
      metadata: { reason: "attempts_exceeded" },
    });
    throw new ActivationFlowError(
      "OTP_ATTEMPTS_EXCEEDED",
      "Too many incorrect attempts. Enter the activation ID again to request a new code.",
      429
    );
  }

  if (!verifyOtp(challenge.id, input.otp, challenge.otpHash)) {
    const remaining = Math.max(0, challenge.maxAttempts - attempts);
    await audit(input.actor, "activation.claim.verify", {
      targetId: activation.registrationId,
      result: "failure",
      metadata: { reason: "otp_mismatch", attempts },
    });
    throw new ActivationFlowError(
      "OTP_INVALID",
      "Invalid verification code.",
      401,
      { attemptsRemaining: remaining }
    );
  }

  // Mark the OTP challenge as verified. This allows the customer to return
  // later with a password to complete activation.
  await repo.verifyChallenge(challenge.id, now);

  // If the customer provided a password, complete activation immediately.
  if (input.password) {
    const passwordHash = await hashPassword(input.password);
    await db.user.update({
      where: { id: input.customerId },
      data: { passwordHash },
    });
    await audit(input.actor, "activation.claim.password_set", {
      targetId: input.customerId,
      result: "success",
      ip: input.actor.ip,
    });

    const claimed = await repo.claimActivation({
      activationId: activation.id,
      challengeId: challenge.id,
      customerId: input.customerId,
      now,
    });

    if (!claimed) {
      await audit(input.actor, "activation.claim.verify", {
        targetId: activation.registrationId,
        result: "failure",
        metadata: { reason: "concurrent_claim" },
      });
      throw conflict(
        "ACTIVATION_CONSUMED",
        "This activation has already been used."
      );
    }

    await audit(input.actor, "activation.claim.verify", {
      targetId: activation.registrationId,
      metadata: {
        registrationId: claimed.registration.id,
        deviceId: claimed.deviceId,
      },
    });

    return {
      registration: claimed.registration,
      deviceId: claimed.deviceId,
    };
  }

  // OTP verified but activation not yet completed. The customer must return
  // with a password to complete activation.
  await audit(input.actor, "activation.claim.verify", {
    targetId: activation.registrationId,
    metadata: { challengeId: challenge.id, requiresPassword: true },
  });

  return {
    requiresPassword: true,
    challengeId: challenge.id,
  };
}

/* ------------------------------------------------------------------ */
/* Admin detail                                                        */
/* ------------------------------------------------------------------ */

export async function getActivationAdminDetail(
  registrationId: string
): Promise<ActivationAdminDetail> {
  const record = await repo.getActivationDetail(registrationId);
  if (!record) {
    throw new ActivationFlowError(
      "REGISTRATION_NOT_FOUND",
      "Registration not found",
      404
    );
  }

  return {
    registrationId: record.id,
    reference: record.reference,
    registrationStatus: record.status,
    customerPhoneMasked: maskPhone(record.customerPhone),
    scheduledAt: record.activationScheduledAt?.toISOString() ?? null,
    activation: record.activation
      ? {
          status: record.activation.status,
          activationIdLast4: record.activation.activationIdLast4,
          expiresAt: record.activation.expiresAt.toISOString(),
          consumedAt: record.activation.consumedAt?.toISOString() ?? null,
          revokedAt: record.activation.revokedAt?.toISOString() ?? null,
          revokedReason: record.activation.revokedReason,
          createdAt: record.activation.createdAt.toISOString(),
        }
      : null,
    deliveries: record.activation?.deliveries.map((delivery) => ({
      id: delivery.id,
      status: delivery.status,
      provider: delivery.provider,
      attempts: delivery.attempts,
      maxAttempts: delivery.maxAttempts,
      lastError: delivery.lastError,
      nextAttemptAt: delivery.nextAttemptAt?.toISOString() ?? null,
      acceptedAt: delivery.acceptedAt?.toISOString() ?? null,
      sentAt: delivery.sentAt?.toISOString() ?? null,
      deliveredAt: delivery.deliveredAt?.toISOString() ?? null,
      createdAt: delivery.createdAt.toISOString(),
    })) ?? [],
  };
}

/* ------------------------------------------------------------------ */
/* Workers (called by a timer in non-test environments)                */
/* ------------------------------------------------------------------ */

/**
 * Issue activation IDs for registrations whose delay has elapsed.
 * Returns the number of registrations processed.
 */
export async function processDueActivations(
  now: Date = new Date()
): Promise<number> {
  const settings = await repo.getOrCreateSettings();
  await repo.expireStaleActivations(now);
  if (settings.paused) return 0;

  const due = await repo.listDueRegistrations(now, 20);
  let processed = 0;

  for (const registration of due) {
    try {
      await issueActivationForRegistration({
        registrationId: registration.id,
        actor: { id: null, role: "SYSTEM" },
        reason: "scheduled",
      });
      processed += 1;
    } catch (error) {
      // One bad registration must not block the rest of the queue.
      // eslint-disable-next-line no-console
      console.error(
        `Failed to issue activation for registration ${registration.id}`,
        error
      );
    }
  }

  return processed;
}

/**
 * Retry scheduled SMS failures. Each retry reissues a fresh activation ID and
 * supersedes the old one, so a stale message cannot be claimed twice.
 */
export async function processSmsRetries(
  now: Date = new Date()
): Promise<number> {
  const settings = await repo.getOrCreateSettings();
  if (settings.paused) return 0;

  const due = await repo.listDueSmsRetries(now, 20);
  let processed = 0;

  for (const delivery of due) {
    try {
      const count = await repo.countDeliveriesForRegistration(
        delivery.activationId
      );
      if (count >= settings.maxSmsAttempts) {
        await repo.markDeliveryFailed({
          deliveryId: delivery.id,
          status: SmsDeliveryStatus.FAILED,
          error: "Retry limit reached",
          nextAttemptAt: null,
        });
        continue;
      }
      await retrySmsDelivery({
        deliveryId: delivery.id,
        actor: { id: null, role: "SYSTEM" },
      });
      processed += 1;
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error(`Failed to retry SMS delivery ${delivery.id}`, error);
    }
  }

  return processed;
}
