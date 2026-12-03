/**
 * Phase 3 integration tests — activation, SMS delivery, OTP claim.
 *
 * These require a REAL, ISOLATED PostgreSQL test database. They are skipped by
 * default. Enable explicitly:
 *
 *   RUN_DB_TESTS=1 \
 *   DATABASE_URL="postgresql://test:test@localhost:5432/nox_guard_test" \
 *   npm test -- activation.integration
 *
 * Safety: Neon URLs are refused unless ALLOW_NEON_TEST_DB=1 is also set, so a
 * production connection string copied into the environment cannot be wiped by
 * accident.
 */

import { ActivationStatus, RegistrationStatus, SmsDeliveryStatus } from "@prisma/client";
import { db } from "@/services/db";
import {
  setSmsProviderForTesting,
  type SmsProvider,
  type SmsSendInput,
  type SmsSendResult,
} from "@/services/sms";
import {
  ActivationFlowError,
  issueActivationForRegistration,
  processDueActivations,
  setActivationPaused,
  startClaim,
  updateActivationSettings,
  verifyClaim,
} from "@/services/activationFlow";

const databaseUrl = process.env.DATABASE_URL ?? "";
const neonBlocked =
  databaseUrl.includes("neon.tech") && process.env.ALLOW_NEON_TEST_DB !== "1";

const runDbTests =
  process.env.RUN_DB_TESTS === "1" &&
  Boolean(databaseUrl) &&
  !neonBlocked;

const describeDb = runDbTests ? describe : describe.skip;

if (process.env.RUN_DB_TESTS === "1" && neonBlocked) {
  // eslint-disable-next-line no-console
  console.warn(
    "Activation integration tests skipped: DATABASE_URL points at Neon. " +
      "Use a disposable local test database, or set ALLOW_NEON_TEST_DB=1 only " +
      "if you are certain this is NOT production."
  );
}

const RUN_TAG = `act-${Date.now().toString(36)}`;

/** Records every outbound SMS so tests can read the OTP sent. */
class CapturingSmsProvider implements SmsProvider {
  readonly name = "test-capture";
  readonly sent: SmsSendInput[] = [];
  failNext = false;

  isConfigured(): boolean {
    return true;
  }

  async send(input: SmsSendInput): Promise<SmsSendResult> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error("simulated provider failure");
    }
    this.sent.push(input);
    return { provider: this.name, providerMessageId: `test-${this.sent.length}`, deliveryState: "SUBMITTED" };
  }

  lastOtp(): string {
    const body = [...this.sent].reverse().find((item) => item.body.includes("verification code"));
    const match = body?.body.match(/(\d{6})/);
    if (!match) throw new Error("No OTP SMS captured");
    return match[1];
  }
}

const provider = new CapturingSmsProvider();

let salespersonId: string;
let customerId: string;
const createdRegistrationIds: string[] = [];
const createdUserIds: string[] = [];

async function createRegistration(suffix: string) {
  const registration = await db.customerRegistration.create({
    data: {
      reference: `${RUN_TAG}-${suffix}`,
      status: RegistrationStatus.SUBMITTED,
      salespersonId,
      customerName: `Test Customer ${suffix}`,
      customerPhone: "+919876543210",
      deviceManufacturer: "TestCorp",
      deviceModel: "Model T",
      deviceOsVersion: "14",
      identifierType: "SERIAL",
      serialHash: `hash-${RUN_TAG}-${suffix}`,
      serialLast4: "1234",
      consentAccepted: true,
      consentVersion: "test",
      consentAcceptedAt: new Date(),
    },
  });
  createdRegistrationIds.push(registration.id);
  return registration;
}

beforeAll(async () => {
  if (!runDbTests) return;

  const salesperson = await db.user.create({
    data: {
      email: `${RUN_TAG}-sp@example.com`,
      passwordHash: "scrypt$test$test",
      role: "SALESPERSON",
      salespersonId: `${RUN_TAG}-SP`,
    },
  });
  salespersonId = salesperson.id;
  createdUserIds.push(salesperson.id);

  const customer = await db.user.create({
    data: {
      email: `${RUN_TAG}-cust@example.com`,
      passwordHash: "scrypt$test$test",
      role: "CUSTOMER",
      phone: "+919876543210",
    },
  });
  customerId = customer.id;
  createdUserIds.push(customer.id);

  setSmsProviderForTesting(provider);
  await updateActivationSettings({
    patch: {
      delayMinutes: 0,
      activationTtlMinutes: 1440,
      otpTtlMinutes: 10,
      maxOtpAttempts: 3,
      maxSmsAttempts: 3,
      paused: false,
    },
    actor: { id: null, role: "SYSTEM" },
  });
});

afterAll(async () => {
  if (!runDbTests) return;
  setSmsProviderForTesting(null);
  try {
    await db.customerRegistration.deleteMany({
      where: { id: { in: createdRegistrationIds } },
    });
    await db.user.deleteMany({ where: { id: { in: createdUserIds } } });
  } catch {
    // Best-effort cleanup; the test DB is disposable.
  }
  await db.$disconnect();
});

describeDb("activation claim (database)", () => {
  it("issues an activation ID without activating the registration", async () => {
    const registration = await createRegistration("issue");
    const issued = await issueActivationForRegistration({
      registrationId: registration.id,
      actor: { id: salespersonId, role: "SALESPERSON" },
      reason: "test_issue",
    });

    expect(issued.activationId).toMatch(/^NXACT-/);
    const stored = await db.customerRegistration.findUniqueOrThrow({
      where: { id: registration.id },
      include: { activation: true },
    });
    expect(stored.status).toBe(RegistrationStatus.SMS_SENT);
    expect(stored.activatedAt).toBeNull();
    expect(stored.activation?.status).toBe(ActivationStatus.READY);
    // Only a hash is stored.
    expect(stored.activation?.activationIdHash).not.toContain("NXACT");
    expect(stored.activation?.activationIdLast4).toBe(
      issued.activationId.slice(-4)
    );
  });

  it("claims once, links a device, and rejects a second claim", async () => {
    const registration = await createRegistration("single-use");
    const issued = await issueActivationForRegistration({
      registrationId: registration.id,
      actor: { id: salespersonId, role: "SALESPERSON" },
      reason: "test_issue",
    });

    const challenge = await startClaim({
      activationId: issued.activationId,
      actor: { id: customerId, role: "CUSTOMER" },
    });
    expect(challenge.phoneMasked).toBe("+•••••3210");

    const claimed = await verifyClaim({
      challengeId: challenge.challengeId,
      otp: provider.lastOtp(),
      password: "TestPass123",
      customerId,
      actor: { id: customerId, role: "CUSTOMER" },
    });
    expect(claimed.registration!.status).toBe("ACTIVATED");
    expect(claimed.deviceId).toBeTruthy();

    const stored = await db.customerRegistration.findUniqueOrThrow({
      where: { id: registration.id },
    });
    expect(stored.status).toBe(RegistrationStatus.ACTIVATED);
    expect(stored.claimedByUserId).toBe(customerId);
    expect(stored.deviceRegistrationId).toBeTruthy();

    await expect(
      verifyClaim({
        challengeId: challenge.challengeId,
        otp: provider.lastOtp(),
        password: "TestPass123",
        customerId,
        actor: { id: customerId, role: "CUSTOMER" },
      })
    ).rejects.toMatchObject({ code: "ACTIVATION_CONSUMED" });
  });

  it("rejects an expired activation ID", async () => {
    const registration = await createRegistration("expired");
    const issued = await issueActivationForRegistration({
      registrationId: registration.id,
      actor: { id: salespersonId, role: "SALESPERSON" },
      reason: "test_issue",
    });

    await db.activation.update({
      where: { registrationId: registration.id },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    await expect(
      startClaim({
        activationId: issued.activationId,
        actor: { id: customerId, role: "CUSTOMER" },
      })
    ).rejects.toMatchObject({ code: "ACTIVATION_EXPIRED" });

    const stored = await db.customerRegistration.findUniqueOrThrow({
      where: { id: registration.id },
    });
    expect(stored.status).toBe(RegistrationStatus.EXPIRED);
  });

  it("locks the challenge after too many wrong codes", async () => {
    const registration = await createRegistration("attempts");
    const issued = await issueActivationForRegistration({
      registrationId: registration.id,
      actor: { id: salespersonId, role: "SALESPERSON" },
      reason: "test_issue",
    });
    const challenge = await startClaim({
      activationId: issued.activationId,
      actor: { id: customerId, role: "CUSTOMER" },
    });

    for (let attempt = 0; attempt < 3; attempt += 1) {
      await expect(
        verifyClaim({
          challengeId: challenge.challengeId,
          otp: "000000",
          customerId,
          actor: { id: customerId, role: "CUSTOMER" },
        })
      ).rejects.toMatchObject({ code: "OTP_INVALID" });
    }

    await expect(
      verifyClaim({
        challengeId: challenge.challengeId,
        otp: provider.lastOtp(),
        password: "TestPass123",
        customerId,
        actor: { id: customerId, role: "CUSTOMER" },
      })
    ).rejects.toMatchObject({ code: "OTP_ATTEMPTS_EXCEEDED" });
  });

  it("allows exactly one of two concurrent claims", async () => {
    const registration = await createRegistration("concurrent");
    const issued = await issueActivationForRegistration({
      registrationId: registration.id,
      actor: { id: salespersonId, role: "SALESPERSON" },
      reason: "test_issue",
    });
    const challenge = await startClaim({
      activationId: issued.activationId,
      actor: { id: customerId, role: "CUSTOMER" },
    });
    const otp = provider.lastOtp();

    const results = await Promise.allSettled([
      verifyClaim({
        challengeId: challenge.challengeId,
        otp,
        password: "TestPass123",
        customerId,
        actor: { id: customerId, role: "CUSTOMER" },
      }),
      verifyClaim({
        challengeId: challenge.challengeId,
        otp,
        password: "TestPass123",
        customerId,
        actor: { id: customerId, role: "CUSTOMER" },
      }),
    ]);

    const fulfilled = results.filter((result) => result.status === "fulfilled");
    expect(fulfilled).toHaveLength(1);
    const rejected = results.find(
      (result): result is PromiseRejectedResult => result.status === "rejected"
    );
    expect((rejected?.reason as ActivationFlowError).code).toMatch(
      /ACTIVATION_CONSUMED|OTP_/
    );
  });

  it("records SMS failure honestly and never activates", async () => {
    const registration = await createRegistration("sms-failure");
    setSmsProviderForTesting({
      name: "failing",
      isConfigured: () => true,
      send: async () => {
        throw new Error("provider down");
      },
    });

    const issued = await issueActivationForRegistration({
      registrationId: registration.id,
      actor: { id: salespersonId, role: "SALESPERSON" },
      reason: "test_issue",
    });
    expect(issued.deliveryStatus).toBe(SmsDeliveryStatus.FAILED);

    const stored = await db.customerRegistration.findUniqueOrThrow({
      where: { id: registration.id },
    });
    expect(stored.status).not.toBe(RegistrationStatus.ACTIVATED);

    setSmsProviderForTesting(provider);
  });

  it("refuses issuance while processing is paused", async () => {
    await setActivationPaused({
      paused: true,
      actor: { id: null, role: "SYSTEM" },
    });
    try {
      const registration = await createRegistration("paused");
      await expect(
        issueActivationForRegistration({
          registrationId: registration.id,
          actor: { id: salespersonId, role: "SALESPERSON" },
          reason: "test_issue",
        })
      ).rejects.toMatchObject({ code: "ACTIVATION_PAUSED" });

      expect(await processDueActivations()).toBe(0);
    } finally {
      await setActivationPaused({
        paused: false,
        actor: { id: null, role: "SYSTEM" },
      });
    }
  });
});
