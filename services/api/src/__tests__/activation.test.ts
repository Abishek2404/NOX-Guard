/**
 * Phase 3 unit/HTTP tests.
 *
 * No database is used: the activation workflow module is mocked for route
 * tests, and the pure activation/SMS helpers are tested directly.
 */

jest.mock("@/services/activationFlow", () => {
  const actual = jest.requireActual("@/services/activationFlow");
  return {
    ...actual,
    startClaim: jest.fn(),
    verifyClaim: jest.fn(),
    approveRegistration: jest.fn(),
    rejectRegistration: jest.fn(),
    issueActivationForRegistration: jest.fn(),
    revokeRegistrationActivation: jest.fn(),
    expireRegistrationActivation: jest.fn(),
    retrySmsDelivery: jest.fn(),
    getActivationAdminDetail: jest.fn(),
    getActivationSettings: jest.fn(),
    updateActivationSettings: jest.fn(),
    setActivationPaused: jest.fn(),
  };
});

jest.mock("@/services/audit", () => ({
  recordAudit: jest.fn(async () => undefined),
}));

import { buildApp } from "@/index";
import * as flowModule from "@/services/activationFlow";
import { ActivationFlowError } from "@/services/activationFlow";
import { signUserToken } from "@/auth/tokens";
import {
  activationIdLast4,
  activationScheduleAt,
  addMinutes,
  buildActivationSms,
  formatActivationId,
  generateActivationId,
  generateOtp,
  hashActivationId,
  hashOtp,
  isValidActivationIdFormat,
  maskPhone,
  normalizeActivationId,
  smsRetryDelayMinutes,
  verifyOtp,
} from "@/services/activation";
import {
  SmsNotConfiguredError,
  SmsProviderError,
  TwilioSmsProvider,
  UnconfiguredSmsProvider,
} from "@/services/sms";
import type { CustomerRegistration } from "@nox-guard/shared";

const flow = flowModule as jest.Mocked<typeof flowModule>;

function tokenFor(
  role: "SUPER_ADMIN" | "SALESPERSON" | "CUSTOMER",
  sub = "user-1"
) {
  return signUserToken({
    sub,
    role,
    email: `${role.toLowerCase()}@example.com`,
    salespersonId: role === "SALESPERSON" ? "SP-TEST01" : null,
  });
}

function sampleRegistration(
  overrides: Partial<CustomerRegistration> = {}
): CustomerRegistration {
  const now = new Date().toISOString();
  return {
    id: "reg-1",
    reference: "NX-ABC123",
    status: "ACTIVATED",
    salespersonId: "sp-1",
    customerName: "Asha Rao",
    customerPhone: "+91 98765 43210",
    customerEmail: null,
    customerAddress: null,
    deviceManufacturer: "Samsung",
    deviceModel: "Galaxy S23",
    deviceOsVersion: "14",
    identifierType: "IMEI",
    identifierLast4: "3809",
    consentAccepted: true,
    consentVersion: "2026-12-02",
    consentAcceptedAt: now,
    activationStatus: "CONSUMED",
    activationIdLast4: "9Q2M",
    activationScheduledAt: now,
    activationExpiresAt: now,
    smsDeliveryStatus: "ACCEPTED",
    activatedAt: now,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe("activation helpers", () => {
  it("generates a formatted, high-entropy activation ID", () => {
    const raw = generateActivationId();
    expect(raw).toMatch(/^NXACT[0-9A-HJKMNP-TV-Z]{16}$/);
    expect(isValidActivationIdFormat(raw)).toBe(true);
    expect(formatActivationId(raw)).toMatch(
      /^NXACT-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/
    );
    expect(new Set(Array.from({ length: 50 }, generateActivationId)).size).toBe(
      50
    );
  });

  it("normalizes user input before hashing", () => {
    const raw = generateActivationId();
    const formatted = formatActivationId(raw);
    expect(normalizeActivationId(formatted.toLowerCase())).toBe(raw);
    expect(hashActivationId(formatted)).toBe(hashActivationId(raw));
    expect(hashActivationId(raw)).toHaveLength(64);
    expect(hashActivationId(raw)).not.toContain(raw);
  });

  it("rejects malformed activation IDs", () => {
    expect(isValidActivationIdFormat("NXACT-1234")).toBe(false);
    expect(isValidActivationIdFormat("NXACT-IIII-IIII-IIII-IIII")).toBe(false);
    expect(isValidActivationIdFormat("")).toBe(false);
  });

  it("generates 6-digit OTPs and verifies them with timing-safe hashing", () => {
    const otp = generateOtp();
    expect(otp).toMatch(/^\d{6}$/);

    const challengeId = "c0ffee00-0000-4000-8000-000000000001";
    const hash = hashOtp(challengeId, otp);
    expect(verifyOtp(challengeId, otp, hash)).toBe(true);
    expect(verifyOtp(challengeId, otp === "000000" ? "111111" : "000000", hash)).toBe(
      false
    );
    // The same OTP for a different challenge must not verify.
    expect(verifyOtp("other-challenge", otp, hash)).toBe(false);
    expect(verifyOtp(challengeId, "12345", hash)).toBe(false);
  });

  it("masks all but the last four phone digits", () => {
    expect(maskPhone("+91 98765 43210")).toBe("+•••••3210");
    expect(maskPhone("9876543210")).toBe("•••••3210");
  });

  it("computes delay, expiry, and bounded retry backoff", () => {
    const now = new Date("2026-12-02T10:00:00Z");
    expect(addMinutes(now, 60).toISOString()).toBe("2026-12-02T11:00:00.000Z");
    expect(activationScheduleAt(now, 240).toISOString()).toBe(
      "2026-12-02T14:00:00.000Z"
    );
    expect(activationScheduleAt(now, -5).toISOString()).toBe(
      "2026-12-02T10:00:00.000Z"
    );
    expect(smsRetryDelayMinutes(1)).toBe(1);
    expect(smsRetryDelayMinutes(2)).toBe(2);
    expect(smsRetryDelayMinutes(10)).toBe(60);
    expect(activationIdLast4("NXACT-7F3K-9Q2M-4T8X-W6ZA")).toBe("W6ZA");
  });

  it("builds an SMS body that never claims the device is activated", () => {
    const body = buildActivationSms({
      activationId: "NXACT7F3K9Q2M4T8XW6ZA",
      ttlMinutes: 1440,
    });
    expect(body).toContain("NXACT-7F3K-9Q2M-4T8X-W6ZA");
    expect(body.toLowerCase()).not.toContain("activated");
  });
});

describe("SMS provider boundary", () => {
  it("reports not configured and refuses to fake delivery", async () => {
    const provider = new UnconfiguredSmsProvider();
    expect(provider.isConfigured()).toBe(false);
    await expect(
      provider.send({ to: "+911234567890", body: "test" })
    ).rejects.toBeInstanceOf(SmsNotConfiguredError);
  });

  it("treats missing Twilio credentials as not configured", async () => {
    const provider = new TwilioSmsProvider({
      accountSid: "",
      authToken: "",
      fromNumber: "",
    });
    expect(provider.isConfigured()).toBe(false);
    await expect(
      provider.send({ to: "+911234567890", body: "test" })
    ).rejects.toBeInstanceOf(SmsNotConfiguredError);
  });

  it("accepts a provider response and returns the message id", async () => {
    const fetchMock = jest.fn(async () => ({
      ok: true,
      status: 201,
      json: async () => ({ sid: "SM123" }),
    })) as unknown as typeof fetch;

    const provider = new TwilioSmsProvider(
      {
        accountSid: "AC123",
        authToken: "token",
        fromNumber: "+15550000000",
      },
      fetchMock
    );

    const result = await provider.send({ to: "+911234567890", body: "hello" });
    expect(result).toEqual({ provider: "twilio", providerMessageId: "SM123", deliveryState: "SUBMITTED" });

    const [url, init] = (fetchMock as jest.Mock).mock.calls[0];
    expect(String(url)).toContain("/Accounts/AC123/Messages.json");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toMatch(/^Basic /);
    expect(String(init.body)).toContain("To=%2B911234567890");
  });

  it("surfaces provider rejection as an error without accepting the message", async () => {
    const fetchMock = jest.fn(async () => ({
      ok: false,
      status: 400,
      json: async () => ({ code: 21211, message: "Invalid To" }),
    })) as unknown as typeof fetch;

    const provider = new TwilioSmsProvider(
      {
        accountSid: "AC123",
        authToken: "token",
        fromNumber: "+15550000000",
      },
      fetchMock
    );

    await expect(
      provider.send({ to: "bad", body: "hello" })
    ).rejects.toBeInstanceOf(SmsProviderError);
  });
});

describe("customer activation routes", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("requires a signed-in customer", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/activation/start",
      payload: { activationId: "NXACT-7F3K-9Q2M-4T8X-W6ZA" },
    });
    expect(res.statusCode).toBe(401);

    for (const role of ["SALESPERSON", "SUPER_ADMIN"] as const) {
      const forbidden = await app.inject({
        method: "POST",
        url: "/api/activation/start",
        headers: { authorization: `Bearer ${tokenFor(role)}` },
        payload: { activationId: "NXACT-7F3K-9Q2M-4T8X-W6ZA" },
      });
      expect(forbidden.statusCode).toBe(403);
    }
  });

  it("starts a claim without revealing customer details", async () => {
    flow.startClaim.mockResolvedValue({
      challengeId: "c0ffee00-0000-4000-8000-000000000001",
      phoneMasked: "+•••••3210",
      activationExpiresAt: "2026-12-03T10:00:00.000Z",
      otpExpiresAt: "2026-12-02T10:10:00.000Z",
      attemptsRemaining: 5,
    });

    const res = await app.inject({
      method: "POST",
      url: "/api/activation/start",
      headers: { authorization: `Bearer ${tokenFor("CUSTOMER", "cust-1")}` },
      payload: { activationId: "NXACT-7F3K-9Q2M-4T8X-W6ZA" },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json() as Record<string, unknown>;
    expect(body.challengeId).toBeDefined();
    expect(body.phoneMasked).toBe("+•••••3210");
    expect(JSON.stringify(body)).not.toContain("Asha");
    expect(JSON.stringify(body)).not.toContain("98765");
    expect(res.headers["cache-control"]).toBe("no-store");
  });

  it("maps expired activations to 410 without customer details", async () => {
    flow.startClaim.mockRejectedValue(
      new ActivationFlowError(
        "ACTIVATION_EXPIRED",
        "This activation has expired.",
        410
      )
    );

    const res = await app.inject({
      method: "POST",
      url: "/api/activation/start",
      headers: { authorization: `Bearer ${tokenFor("CUSTOMER", "cust-1")}` },
      payload: { activationId: "NXACT-7F3K-9Q2M-4T8X-W6ZA" },
    });

    expect(res.statusCode).toBe(410);
    expect((res.json() as any).code).toBe("ACTIVATION_EXPIRED");
  });

  it("reports SMS not configured instead of pretending to send", async () => {
    flow.startClaim.mockRejectedValue(
      new ActivationFlowError(
        "SMS_NOT_CONFIGURED",
        "SMS delivery is not configured. Contact NOX Guard support.",
        503
      )
    );

    const res = await app.inject({
      method: "POST",
      url: "/api/activation/start",
      headers: { authorization: `Bearer ${tokenFor("CUSTOMER", "cust-1")}` },
      payload: { activationId: "NXACT-7F3K-9Q2M-4T8X-W6ZA" },
    });

    expect(res.statusCode).toBe(503);
    expect((res.json() as any).code).toBe("SMS_NOT_CONFIGURED");
  });

  it("rate-limits activation-ID submissions per IP", async () => {
    flow.startClaim.mockResolvedValue({
      challengeId: "c0ffee00-0000-4000-8000-000000000002",
      phoneMasked: "•••••3210",
      activationExpiresAt: "2026-12-03T10:00:00.000Z",
      otpExpiresAt: "2026-12-02T10:10:00.000Z",
      attemptsRemaining: 5,
    });

    const statuses: number[] = [];
    for (let index = 0; index < 7; index += 1) {
      const res = await app.inject({
        method: "POST",
        url: "/api/activation/start",
        remoteAddress: "198.51.100.77",
        headers: { authorization: `Bearer ${tokenFor("CUSTOMER", "cust-1")}` },
        payload: { activationId: "NXACT-7F3K-9Q2M-4T8X-W6ZA" },
      });
      statuses.push(res.statusCode);
    }

    expect(statuses.filter((status) => status === 429).length).toBeGreaterThan(0);
  });

  it("rejects a wrong OTP and reports remaining attempts", async () => {
    flow.verifyClaim.mockRejectedValue(
      new ActivationFlowError(
        "OTP_INVALID",
        "Invalid verification code.",
        401,
        { attemptsRemaining: 3 }
      )
    );

    const res = await app.inject({
      method: "POST",
      url: "/api/activation/verify",
      headers: { authorization: `Bearer ${tokenFor("CUSTOMER", "cust-1")}` },
      payload: {
        challengeId: "c0ffee00-0000-4000-8000-000000000001",
        otp: "000000",
      },
    });

    expect(res.statusCode).toBe(401);
    expect((res.json() as any).details.attemptsRemaining).toBe(3);
  });

  it("blocks excessive OTP attempts", async () => {
    flow.verifyClaim.mockRejectedValue(
      new ActivationFlowError(
        "OTP_ATTEMPTS_EXCEEDED",
        "Too many incorrect attempts.",
        429
      )
    );

    const res = await app.inject({
      method: "POST",
      url: "/api/activation/verify",
      headers: { authorization: `Bearer ${tokenFor("CUSTOMER", "cust-1")}` },
      payload: {
        challengeId: "c0ffee00-0000-4000-8000-000000000001",
        otp: "999999",
      },
    });

    expect(res.statusCode).toBe(429);
    expect((res.json() as any).code).toBe("OTP_ATTEMPTS_EXCEEDED");
  });

  it("returns 409 when a concurrent claim already consumed the activation", async () => {
    flow.verifyClaim.mockRejectedValue(
      new ActivationFlowError(
        "ACTIVATION_CONSUMED",
        "This activation has already been used.",
        409
      )
    );

    const res = await app.inject({
      method: "POST",
      url: "/api/activation/verify",
      headers: { authorization: `Bearer ${tokenFor("CUSTOMER", "cust-1")}` },
      payload: {
        challengeId: "c0ffee00-0000-4000-8000-000000000001",
        otp: "123456",
      },
    });

    expect(res.statusCode).toBe(409);
    expect((res.json() as any).code).toBe("ACTIVATION_CONSUMED");
  });

  it("returns the linked device only after successful verification", async () => {
    flow.verifyClaim.mockResolvedValue({
      registration: sampleRegistration(),
      deviceId: "nx-nx-abc123",
    });

    const res = await app.inject({
      method: "POST",
      url: "/api/activation/verify",
      headers: { authorization: `Bearer ${tokenFor("CUSTOMER", "cust-1")}` },
      payload: {
        challengeId: "c0ffee00-0000-4000-8000-000000000001",
        otp: "123456",
      },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json() as any;
    expect(body.registration.status).toBe("ACTIVATED");
    expect(body.deviceId).toBe("nx-nx-abc123");
    expect(flow.verifyClaim).toHaveBeenCalledWith(
      expect.objectContaining({ customerId: "cust-1" })
    );
    expect(res.headers["cache-control"]).toBe("no-store");
  });
});

describe("admin activation routes", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  const adminToken = tokenFor("SUPER_ADMIN", "admin-1");

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("forbids non-admins from activation settings", async () => {
    for (const role of ["SALESPERSON", "CUSTOMER"] as const) {
      const res = await app.inject({
        method: "GET",
        url: "/api/admin/activation/settings",
        headers: { authorization: `Bearer ${tokenFor(role)}` },
      });
      expect(res.statusCode).toBe(403);
    }
  });

  it("returns activation settings to a super admin", async () => {
    flow.getActivationSettings.mockResolvedValue({
      delayMinutes: 240,
      activationTtlMinutes: 1440,
      otpTtlMinutes: 10,
      maxOtpAttempts: 5,
      maxSmsAttempts: 3,
      paused: false,
      updatedAt: new Date().toISOString(),
    });

    const res = await app.inject({
      method: "GET",
      url: "/api/admin/activation/settings",
      headers: { authorization: `Bearer ${adminToken}` },
    });

    expect(res.statusCode).toBe(200);
    expect((res.json() as any).settings.delayMinutes).toBe(240);
  });

  it("validates activation settings", async () => {
    const res = await app.inject({
      method: "PUT",
      url: "/api/admin/activation/settings",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { delayMinutes: 999999 },
    });
    expect(res.statusCode).toBe(400);
    expect(flow.updateActivationSettings).not.toHaveBeenCalled();
  });

  it("updates activation settings with the admin as actor", async () => {
    flow.updateActivationSettings.mockResolvedValue({
      delayMinutes: 180,
      activationTtlMinutes: 1440,
      otpTtlMinutes: 10,
      maxOtpAttempts: 5,
      maxSmsAttempts: 3,
      paused: false,
      updatedAt: new Date().toISOString(),
    });

    const res = await app.inject({
      method: "PUT",
      url: "/api/admin/activation/settings",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { delayMinutes: 180 },
    });

    expect(res.statusCode).toBe(200);
    expect(flow.updateActivationSettings).toHaveBeenCalledWith({
      patch: { delayMinutes: 180 },
      actor: expect.objectContaining({ id: "admin-1", role: "SUPER_ADMIN" }),
    });
  });

  it("pauses and resumes processing", async () => {
    flow.setActivationPaused.mockResolvedValue({
      delayMinutes: 240,
      activationTtlMinutes: 1440,
      otpTtlMinutes: 10,
      maxOtpAttempts: 5,
      maxSmsAttempts: 3,
      paused: true,
      updatedAt: new Date().toISOString(),
    });

    const paused = await app.inject({
      method: "POST",
      url: "/api/admin/activation/pause",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(paused.statusCode).toBe(200);
    expect(flow.setActivationPaused).toHaveBeenCalledWith(
      expect.objectContaining({ paused: true })
    );

    await app.inject({
      method: "POST",
      url: "/api/admin/activation/resume",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(flow.setActivationPaused).toHaveBeenCalledWith(
      expect.objectContaining({ paused: false })
    );
  });

  it("approves a registration and can issue immediately", async () => {
    flow.approveRegistration.mockResolvedValue({
      scheduledAt: "2026-12-02T14:00:00.000Z",
      activationId: "NXACT-7F3K-9Q2M-4T8X-W6ZA",
      expiresAt: "2026-12-03T10:00:00.000Z",
    });

    const res = await app.inject({
      method: "POST",
      url: "/api/admin/registrations/reg-1/approve",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { immediate: true },
    });

    expect(res.statusCode).toBe(200);
    expect(flow.approveRegistration).toHaveBeenCalledWith({
      registrationId: "reg-1",
      actor: expect.objectContaining({ id: "admin-1" }),
      immediate: true,
    });
    expect((res.json() as any).activationId).toContain("NXACT-");
    expect(res.headers["cache-control"]).toBe("no-store");
  });

  it("requires a reason to reject or revoke", async () => {
    for (const action of ["reject", "revoke-activation"] as const) {
      const res = await app.inject({
        method: "POST",
        url: `/api/admin/registrations/reg-1/${action}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {},
      });
      expect(res.statusCode).toBe(400);
    }
    expect(flow.rejectRegistration).not.toHaveBeenCalled();
    expect(flow.revokeRegistrationActivation).not.toHaveBeenCalled();
  });

  it("rejects a registration with a reason", async () => {
    flow.rejectRegistration.mockResolvedValue(undefined);

    const res = await app.inject({
      method: "POST",
      url: "/api/admin/registrations/reg-1/reject",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { reason: "Device details do not match" },
    });

    expect(res.statusCode).toBe(200);
    expect(flow.rejectRegistration).toHaveBeenCalledWith(
      expect.objectContaining({ reason: "Device details do not match" })
    );
  });

  it("enforces the pause rule surfaced by the flow", async () => {
    flow.issueActivationForRegistration.mockRejectedValue(
      new ActivationFlowError(
        "ACTIVATION_PAUSED",
        "Activation processing is paused.",
        503
      )
    );

    const res = await app.inject({
      method: "POST",
      url: "/api/admin/registrations/reg-1/issue-activation",
      headers: { authorization: `Bearer ${adminToken}` },
    });

    expect(res.statusCode).toBe(503);
    expect((res.json() as any).code).toBe("ACTIVATION_PAUSED");
  });

  it("retries a delivery and returns the fresh activation ID once", async () => {
    flow.retrySmsDelivery.mockResolvedValue({
      activationId: "NXACT-AAAABBBBCCCCDDDDEEEE",
      expiresAt: "2026-12-03T10:00:00.000Z",
      deliveryStatus: "ACCEPTED",
    });

    const res = await app.inject({
      method: "POST",
      url: "/api/admin/sms-deliveries/del-1/retry",
      headers: { authorization: `Bearer ${adminToken}` },
    });

    expect(res.statusCode).toBe(200);
    expect(flow.retrySmsDelivery).toHaveBeenCalledWith({
      deliveryId: "del-1",
      actor: expect.objectContaining({ id: "admin-1" }),
    });
    expect(res.headers["cache-control"]).toBe("no-store");
  });

  it("returns masked activation detail", async () => {
    flow.getActivationAdminDetail.mockResolvedValue({
      registrationId: "reg-1",
      reference: "NX-ABC123",
      registrationStatus: "SMS_SENT",
      customerPhoneMasked: "+•••••3210",
      scheduledAt: "2026-12-02T14:00:00.000Z",
      activation: {
        status: "READY",
        activationIdLast4: "W6ZA",
        expiresAt: "2026-12-03T10:00:00.000Z",
        consumedAt: null,
        revokedAt: null,
        revokedReason: null,
        createdAt: "2026-12-02T10:00:00.000Z",
      },
      deliveries: [
        {
          id: "del-1",
          status: "ACCEPTED",
          provider: "twilio",
          attempts: 1,
          maxAttempts: 3,
          lastError: null,
          nextAttemptAt: null,
          acceptedAt: "2026-12-02T10:00:05.000Z",
          sentAt: null,
          deliveredAt: null,
          createdAt: "2026-12-02T10:00:00.000Z",
        },
      ],
    });

    const res = await app.inject({
      method: "GET",
      url: "/api/admin/registrations/reg-1/activation",
      headers: { authorization: `Bearer ${adminToken}` },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json() as any;
    expect(body.activation.customerPhoneMasked).toBe("+•••••3210");
    expect(JSON.stringify(body)).not.toContain("Asha");
  });
});
