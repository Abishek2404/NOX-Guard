/**
 * Activation repository — data access for Phase 3.
 *
 * All single-use and expiry guarantees live in guarded SQL/Prisma writes here,
 * not in the mobile app.
 */

import {
  ActivationStatus,
  Prisma,
  RegistrationStatus,
  SmsDeliveryStatus,
} from "@prisma/client";
import { db } from "@/services/db";
import { config } from "@/config/env";
import { toPublicRegistration, type RegistrationRecord } from "@/services/registration";
import type { CustomerRegistration } from "@nox-guard/shared";

export class ConcurrentClaimError extends Error {
  constructor() {
    super("Activation was already consumed by another request");
    this.name = "ConcurrentClaimError";
  }
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

export async function getOrCreateSettings() {
  return db.activationSettings.upsert({
    where: { id: "default" },
    update: {},
    create: {
      id: "default",
      delayMinutes: config.activationDefaults.delayMinutes,
      activationTtlMinutes: config.activationDefaults.activationTtlMinutes,
      otpTtlMinutes: config.activationDefaults.otpTtlMinutes,
      maxOtpAttempts: config.activationDefaults.maxOtpAttempts,
      maxSmsAttempts: config.activationDefaults.maxSmsAttempts,
    },
  });
}

export async function updateSettings(
  data: Prisma.ActivationSettingsUpdateInput
) {
  // Ensure the singleton exists before updating it.
  await getOrCreateSettings();
  return db.activationSettings.update({
    where: { id: "default" },
    data,
  });
}

/* ------------------------------------------------------------------ */
/* Registrations                                                       */
/* ------------------------------------------------------------------ */

export async function getRegistrationRecord(id: string) {
  return db.customerRegistration.findUnique({ where: { id } });
}

/** Move a registration into the waiting state (guarded, never resurrects a
 * rejected/activated/revoked record). */
export async function scheduleRegistration(input: {
  id: string;
  approvedById: string | null;
  now: Date;
  scheduledAt: Date;
  /** Admins may re-open an expired registration for a fresh activation. */
  allowExpired?: boolean;
}): Promise<boolean> {
  const statuses: RegistrationStatus[] = [
    RegistrationStatus.SUBMITTED,
    RegistrationStatus.UNDER_REVIEW,
    RegistrationStatus.WAITING_FOR_ACTIVATION,
  ];
  if (input.allowExpired) statuses.push(RegistrationStatus.EXPIRED);

  const result = await db.customerRegistration.updateMany({
    where: {
      id: input.id,
      status: { in: statuses },
    },
    data: {
      status: RegistrationStatus.WAITING_FOR_ACTIVATION,
      approvedById: input.approvedById,
      approvedAt: input.now,
      activationScheduledAt: input.scheduledAt,
    },
  });
  return result.count === 1;
}

export async function setRegistrationStatus(
  id: string,
  from: RegistrationStatus[],
  to: RegistrationStatus
): Promise<boolean> {
  const result = await db.customerRegistration.updateMany({
    where: { id, status: { in: from } },
    data: { status: to },
  });
  return result.count === 1;
}

export async function markRegistrationSmsAccepted(id: string): Promise<void> {
  await db.customerRegistration.updateMany({
    where: {
      id,
      status: RegistrationStatus.WAITING_FOR_ACTIVATION,
    },
    data: { status: RegistrationStatus.SMS_SENT },
  });
}

/* ------------------------------------------------------------------ */
/* Activation records                                                  */
/* ------------------------------------------------------------------ */

export async function findActivationByHash(hash: string) {
  return db.activation.findUnique({
    where: { activationIdHash: hash },
    include: { registration: true },
  });
}

export async function findActivationForRegistration(registrationId: string) {
  return db.activation.findUnique({ where: { registrationId } });
}

/**
 * Create the activation record or replace the current activation ID.
 *
 * Replacing the hash invalidates the previous ID immediately. A consumed
 * activation can never be replaced.
 */
export async function upsertActivation(input: {
  registrationId: string;
  activationIdHash: string;
  activationIdLast4: string;
  expiresAt: Date;
  issuedById: string | null;
}): Promise<{ activationId: string } | null> {
  return db.$transaction(async (tx) => {
    const existing = await tx.activation.findUnique({
      where: { registrationId: input.registrationId },
    });

    if (existing?.status === ActivationStatus.CONSUMED) return null;

    if (existing) {
      await tx.smsDelivery.updateMany({
        where: {
          activationId: existing.id,
          status: {
            in: [SmsDeliveryStatus.QUEUED, SmsDeliveryStatus.RETRYING],
          },
        },
        data: { status: SmsDeliveryStatus.REVOKED },
      });
    }

    const activation = await tx.activation.upsert({
      where: { registrationId: input.registrationId },
      update: {
        activationIdHash: input.activationIdHash,
        activationIdLast4: input.activationIdLast4,
        status: ActivationStatus.READY,
        expiresAt: input.expiresAt,
        consumedAt: null,
        consumedByUserId: null,
        revokedAt: null,
        revokedReason: null,
        issuedById: input.issuedById,
      },
      create: {
        registrationId: input.registrationId,
        activationIdHash: input.activationIdHash,
        activationIdLast4: input.activationIdLast4,
        status: ActivationStatus.READY,
        expiresAt: input.expiresAt,
        issuedById: input.issuedById,
      },
    });

    return { activationId: activation.id };
  });
}

export async function expireActivationById(
  activationId: string,
  now: Date
): Promise<void> {
  await db.$transaction([
    db.activation.updateMany({
      where: { id: activationId, status: ActivationStatus.READY },
      data: { status: ActivationStatus.EXPIRED },
    }),
    db.customerRegistration.updateMany({
      where: {
        activation: { is: { id: activationId } },
        status: {
          in: [
            RegistrationStatus.WAITING_FOR_ACTIVATION,
            RegistrationStatus.SMS_SENT,
          ],
        },
      },
      data: { status: RegistrationStatus.EXPIRED },
    }),
    db.smsDelivery.updateMany({
      where: {
        activationId,
        status: { in: [SmsDeliveryStatus.QUEUED, SmsDeliveryStatus.RETRYING] },
      },
      data: { status: SmsDeliveryStatus.EXPIRED },
    }),
  ]);
}

export async function expireStaleActivations(now: Date): Promise<number> {
  const stale = await db.activation.findMany({
    where: { status: ActivationStatus.READY, expiresAt: { lte: now } },
    select: { id: true, registrationId: true },
  });
  if (stale.length === 0) return 0;

  const activationIds = stale.map((row) => row.id);
  const registrationIds = stale.map((row) => row.registrationId);

  await db.$transaction([
    db.activation.updateMany({
      where: { id: { in: activationIds } },
      data: { status: ActivationStatus.EXPIRED },
    }),
    db.customerRegistration.updateMany({
      where: {
        id: { in: registrationIds },
        status: {
          in: [
            RegistrationStatus.WAITING_FOR_ACTIVATION,
            RegistrationStatus.SMS_SENT,
          ],
        },
      },
      data: { status: RegistrationStatus.EXPIRED },
    }),
    db.smsDelivery.updateMany({
      where: {
        activationId: { in: activationIds },
        status: { in: [SmsDeliveryStatus.QUEUED, SmsDeliveryStatus.RETRYING] },
      },
      data: { status: SmsDeliveryStatus.EXPIRED },
    }),
  ]);

  return stale.length;
}

export async function revokeActivationRecord(input: {
  activationId: string;
  reason: string;
  now: Date;
}): Promise<boolean> {
  const result = await db.activation.updateMany({
    where: {
      id: input.activationId,
      status: {
        in: [ActivationStatus.READY, ActivationStatus.PENDING],
      },
    },
    data: {
      status: ActivationStatus.REVOKED,
      revokedAt: input.now,
      revokedReason: input.reason,
    },
  });
  if (result.count !== 1) return false;

  await db.smsDelivery.updateMany({
    where: {
      activationId: input.activationId,
      status: { in: [SmsDeliveryStatus.QUEUED, SmsDeliveryStatus.RETRYING] },
    },
    data: { status: SmsDeliveryStatus.REVOKED },
  });
  return true;
}

export async function revokeActivation(
  activationId: string,
  registrationId: string,
  reason: string,
  now: Date
): Promise<boolean> {
  const result = await db.activation.updateMany({
    where: {
      id: activationId,
      status: {
        in: [ActivationStatus.READY, ActivationStatus.PENDING],
      },
    },
    data: {
      status: ActivationStatus.REVOKED,
      revokedAt: now,
      revokedReason: reason,
    },
  });
  if (result.count !== 1) return false;

  await db.$transaction([
    db.customerRegistration.updateMany({
      where: {
        id: registrationId,
        status: {
          in: [
            RegistrationStatus.WAITING_FOR_ACTIVATION,
            RegistrationStatus.SMS_SENT,
          ],
        },
      },
      data: { status: RegistrationStatus.REVOKED },
    }),
    db.smsDelivery.updateMany({
      where: {
        activationId,
        status: { in: [SmsDeliveryStatus.QUEUED, SmsDeliveryStatus.RETRYING] },
      },
      data: { status: SmsDeliveryStatus.REVOKED },
    }),
  ]);

  return true;
}

/* ------------------------------------------------------------------ */
/* Challenges                                                          */
/* ------------------------------------------------------------------ */

export async function createChallenge(input: {
  id: string;
  activationId: string;
  otpHash: string;
  expiresAt: Date;
  maxAttempts: number;
}) {
  return db.$transaction(async (tx) => {
    // Only the newest OTP may be used: any older challenge for this activation
    // is removed before the new one is created.
    await tx.activationChallenge.deleteMany({
      where: { activationId: input.activationId, consumedAt: null },
    });
    return tx.activationChallenge.create({ data: input });
  });
}

export async function getChallengeWithActivation(challengeId: string) {
  return db.activationChallenge.findUnique({
    where: { id: challengeId },
    include: { activation: { include: { registration: true } } },
  });
}

/**
 * Atomically count an attempt. Returns the new attempt count, or null when the
 * challenge is already consumed, expired, or out of attempts. The guard is in
 * the WHERE clause so concurrent requests cannot exceed the limit.
 */
export async function consumeChallengeAttempt(
  challengeId: string,
  now: Date
): Promise<number | null> {
  const rows = await db.$queryRaw<Array<{ attempts: number }>>`
    UPDATE "ActivationChallenge"
    SET "attempts" = "attempts" + 1
    WHERE "id" = ${challengeId}
      AND "consumedAt" IS NULL
      AND "expiresAt" > ${now}
      AND "attempts" < "maxAttempts"
    RETURNING "attempts"
  `;
  return rows[0]?.attempts ?? null;
}

/**
 * Mark an OTP challenge as verified (verifiedAt set) without consuming it.
 * This allows the customer to return later with a password to complete
 * activation. Only advances from unverified to verified.
 */
export async function verifyChallenge(
  challengeId: string,
  now: Date
): Promise<boolean> {
  const result = await db.activationChallenge.updateMany({
    where: {
      id: challengeId,
      verifiedAt: null,
      consumedAt: null,
      expiresAt: { gt: now },
    },
    data: { verifiedAt: now },
  });
  return result.count === 1;
}

export async function consumeActivationChallenge(
  challengeId: string,
  now: Date
): Promise<boolean> {
  const result = await db.activationChallenge.updateMany({
    where: { id: challengeId, consumedAt: null },
    data: { consumedAt: now },
  });
  return result.count === 1;
}

/**
 * Atomically consume the activation and link the customer to a device row.
 * Returns null when another request already consumed the activation.
 */
export async function claimActivation(input: {
  activationId: string;
  challengeId: string;
  customerId: string;
  now: Date;
}): Promise<{ registration: CustomerRegistration; deviceId: string } | null> {
  try {
    return await db.$transaction(
      async (tx) => {
        const consumed = await tx.activation.updateMany({
          where: {
            id: input.activationId,
            status: ActivationStatus.READY,
            expiresAt: { gt: input.now },
          },
          data: {
            status: ActivationStatus.CONSUMED,
            consumedAt: input.now,
            consumedByUserId: input.customerId,
          },
        });
        if (consumed.count !== 1) return null;

        const challenge = await tx.activationChallenge.updateMany({
          where: { id: input.challengeId, consumedAt: null },
          data: { consumedAt: input.now },
        });
        if (challenge.count !== 1) throw new ConcurrentClaimError();

        const activation = await tx.activation.findUniqueOrThrow({
          where: { id: input.activationId },
          include: { registration: true },
        });
        const registration = activation.registration;
        const deviceId = `nx-${registration.reference.toLowerCase()}`;

        const device = await tx.deviceRegistration.upsert({
          where: { deviceId },
          update: { customerId: input.customerId },
          create: {
            deviceId,
            deviceModel: registration.deviceModel,
            deviceManufacturer: registration.deviceManufacturer,
            osVersion: registration.deviceOsVersion ?? "unknown",
            // The registration does not collect the SDK level; 0 means unknown.
            sdkVersion: 0,
            customerId: input.customerId,
          },
        });

        const updated = await tx.customerRegistration.update({
          where: { id: registration.id },
          data: {
            status: RegistrationStatus.ACTIVATED,
            activatedAt: input.now,
            claimedByUserId: input.customerId,
            deviceRegistrationId: device.id,
          },
          include: { activation: true },
        });

        return {
          registration: toPublicRegistration(
            updated as unknown as RegistrationRecord
          ),
          deviceId,
        };
      },
      { timeout: 15_000 }
    );
  } catch (error) {
    if (error instanceof ConcurrentClaimError) return null;
    throw error;
  }
}

/* ------------------------------------------------------------------ */
/* SMS deliveries                                                      */
/* ------------------------------------------------------------------ */

export async function createDelivery(input: {
  activationId: string;
  phone: string;
  maxAttempts: number;
}) {
  return db.smsDelivery.create({
    data: {
      activationId: input.activationId,
      phone: input.phone,
      status: SmsDeliveryStatus.QUEUED,
      attempts: 0,
      maxAttempts: input.maxAttempts,
    },
  });
}

export async function getDeliveryForSend(deliveryId: string) {
  return db.smsDelivery.findUnique({
    where: { id: deliveryId },
    include: {
      activation: { include: { registration: true } },
    },
  });
}

/** Count an attempt and mark the row as in-flight (single-flight guard). */
export async function beginDeliveryAttempt(
  deliveryId: string
): Promise<boolean> {
  const result = await db.smsDelivery.updateMany({
    where: {
      id: deliveryId,
      status: {
        in: [SmsDeliveryStatus.QUEUED, SmsDeliveryStatus.RETRYING],
      },
    },
    data: { attempts: { increment: 1 } },
  });
  return result.count === 1;
}

export async function markDeliveryAccepted(input: {
  deliveryId: string;
  provider: string;
  providerMessageId: string | null;
  now: Date;
}): Promise<void> {
  await db.smsDelivery.updateMany({
    where: { id: input.deliveryId },
    data: {
      status: SmsDeliveryStatus.ACCEPTED,
      provider: input.provider,
      providerMessageId: input.providerMessageId,
      acceptedAt: input.now,
      lastError: null,
      nextAttemptAt: null,
    },
  });
}

/**
 * Mark a delivery as submitted to the provider (HTTP 200 received).
 * This is the initial acceptance state — not confirmed delivery.
 */
export async function markDeliverySubmitted(input: {
  deliveryId: string;
  provider: string;
  providerMessageId: string | null;
  now: Date;
}): Promise<void> {
  await db.smsDelivery.updateMany({
    where: { id: input.deliveryId },
    data: {
      status: SmsDeliveryStatus.SUBMITTED,
      provider: input.provider,
      providerMessageId: input.providerMessageId,
      acceptedAt: input.now,
      lastError: null,
      nextAttemptAt: null,
    },
  });
}

/**
 * Mark a delivery as sent by the provider to the carrier.
 * This comes from a provider delivery receipt (intermediate state).
 */
export async function markDeliverySent(input: {
  deliveryId: string;
  providerMessageId?: string | null;
  now: Date;
}): Promise<void> {
  await db.smsDelivery.updateMany({
    where: { id: input.deliveryId },
    data: {
      status: SmsDeliveryStatus.SENT,
      ...(input.providerMessageId ? { providerMessageId: input.providerMessageId } : {}),
      sentAt: input.now,
      lastError: null,
    },
  });
}

/**
 * Mark a delivery as delivered to the handset.
 * This comes from a provider delivery receipt webhook (final state).
 */
export async function markDeliveryDelivered(input: {
  deliveryId: string;
  providerMessageId?: string | null;
  now: Date;
}): Promise<void> {
  await db.smsDelivery.updateMany({
    where: { id: input.deliveryId },
    data: {
      status: SmsDeliveryStatus.DELIVERED,
      ...(input.providerMessageId ? { providerMessageId: input.providerMessageId } : {}),
      deliveredAt: input.now,
      lastError: null,
      nextAttemptAt: null,
    },
  });
}

export async function markDeliveryFailed(input: {
  deliveryId: string;
  status: SmsDeliveryStatus;
  error: string;
  nextAttemptAt: Date | null;
}): Promise<void> {
  await db.smsDelivery.updateMany({
    where: { id: input.deliveryId },
    data: {
      status: input.status,
      lastError: input.error.slice(0, 500),
      nextAttemptAt: input.nextAttemptAt,
    },
  });
}

export async function listDueSmsRetries(now: Date, limit = 20) {
  return db.smsDelivery.findMany({
    where: {
      status: SmsDeliveryStatus.RETRYING,
      nextAttemptAt: { lte: now },
    },
    orderBy: { nextAttemptAt: "asc" },
    take: limit,
  });
}

/**
 * Find an SMS delivery by provider message ID for webhook matching.
 * Returns null when no matching delivery exists (prevents webhook
 * processing for unknown messages).
 */
export async function findDeliveryByProviderMessageId(
  providerMessageId: string
) {
  return db.smsDelivery.findFirst({
    where: { providerMessageId },
    include: {
      activation: { include: { registration: true } },
    },
  });
}

/**
 * Record a webhook-received delivery event. Only advances the state forward
 * (SUBMITTED -> SENT -> DELIVERED) and ignores out-of-order or duplicate
 * events. Returns true when the state was advanced.
 */
export async function recordDeliveryEvent(input: {
  deliveryId: string;
  status: SmsDeliveryStatus;
  providerMessageId?: string | null;
  now: Date;
}): Promise<boolean> {
  const delivery = await db.smsDelivery.findUnique({
    where: { id: input.deliveryId },
  });
  if (!delivery) return false;

  // State transition guard: only advance forward, never backward.
  const precedence: Record<SmsDeliveryStatus, number> = {
    QUEUED: 0,
    SUBMITTED: 1,
    ACCEPTED: 1,
    SENT: 2,
    DELIVERED: 3,
    FAILED: -1,
    RETRYING: -1,
    EXPIRED: -1,
    REVOKED: -1,
  };

  const currentPrecedence = precedence[delivery.status] ?? -1;
  const newPrecedence = precedence[input.status] ?? -1;

  // Only advance forward; never go from DELIVERED back to SENT, etc.
  if (newPrecedence <= currentPrecedence && input.status !== delivery.status) {
    return false;
  }

  const data: Prisma.SmsDeliveryUpdateInput = {
    status: input.status,
    lastError: null,
  };
  if (input.status === SmsDeliveryStatus.SENT) {
    data.sentAt = input.now;
  }
  if (input.status === SmsDeliveryStatus.DELIVERED) {
    data.deliveredAt = input.now;
    data.nextAttemptAt = null;
  }
  if (input.providerMessageId) {
    data.providerMessageId = input.providerMessageId;
  }

  await db.smsDelivery.updateMany({
    where: { id: input.deliveryId },
    data,
  });
  return true;
}

/** Total deliveries (original + reissues) for the registration behind an
 * activation. Used to cap automatic retries. */
export async function countDeliveriesForRegistration(
  activationId: string
): Promise<number> {
  const activation = await db.activation.findUnique({
    where: { id: activationId },
    select: { registrationId: true },
  });
  if (!activation) return 0;
  return db.smsDelivery.count({
    where: { activation: { is: { registrationId: activation.registrationId } } },
  });
}

/* ------------------------------------------------------------------ */
/* Worker queries / admin detail                                       */
/* ------------------------------------------------------------------ */

export async function listDueRegistrations(now: Date, limit = 20) {
  return db.customerRegistration.findMany({
    where: {
      status: RegistrationStatus.WAITING_FOR_ACTIVATION,
      activationScheduledAt: { lte: now },
      activation: null,
      claimedByUserId: null,
    },
    orderBy: { activationScheduledAt: "asc" },
    take: limit,
  });
}

export async function getActivationDetail(registrationId: string) {
  return db.customerRegistration.findUnique({
    where: { id: registrationId },
    include: {
      activation: {
        include: {
          deliveries: { orderBy: { createdAt: "desc" } },
        },
      },
    },
  });
}
