/**
 * Phase 4 customer isolation tests against a real database.
 *
 * Skipped by default. Enable only with a disposable test database:
 *
 *   RUN_DB_TESTS=1 \
 *   DATABASE_URL="postgresql://test:test@localhost:5432/nox_guard_test" \
 *   npm test -- customer.integration
 *
 * Safety: a Neon URL is refused unless ALLOW_NEON_TEST_DB=1 is also set, so a
 * production connection string cannot be used as a test database by accident.
 */

import { RegistrationStatus } from "@prisma/client";
import type { FastifyInstance } from "fastify";
import { buildApp } from "@/index";
import { db } from "@/services/db";
import { signUserToken } from "@/auth/tokens";
import {
  findCustomerDevice,
  findCustomerRegistration,
  listCustomerDevices,
  listCustomerRegistrations,
  reportCustomerDeviceProtection,
} from "@/repositories/customer";
import {
  toCustomerDeviceView,
  toCustomerRegistrationView,
} from "@/services/customer";

const databaseUrl = process.env.DATABASE_URL ?? "";
const neonBlocked =
  databaseUrl.includes("neon.tech") && process.env.ALLOW_NEON_TEST_DB !== "1";
const runDbTests =
  process.env.RUN_DB_TESTS === "1" && Boolean(databaseUrl) && !neonBlocked;
const describeDb = runDbTests ? describe : describe.skip;

if (process.env.RUN_DB_TESTS === "1" && neonBlocked) {
  // eslint-disable-next-line no-console
  console.warn(
    "Customer integration tests skipped: DATABASE_URL points at Neon. " +
      "Use a disposable local test database, or set ALLOW_NEON_TEST_DB=1 only " +
      "if you are certain this is NOT production."
  );
}

const RUN_TAG = `cust-${Date.now().toString(36)}`;
const userIds: string[] = [];
const registrationIds: string[] = [];
const deviceIds: string[] = [];

let app: FastifyInstance;
let customerAId: string;
let customerBId: string;
let registrationAId: string;
let registrationBId: string;
let deviceAId: string;
let deviceBId: string;
let deviceBDeviceId: string;

async function createCustomer(label: string) {
  const user = await db.user.create({
    data: {
      email: `${RUN_TAG}-${label}@example.com`,
      passwordHash: "scrypt$test$test",
      name: `Customer ${label.toUpperCase()}`,
      role: "CUSTOMER",
      phone: "+919876543210",
    },
  });
  userIds.push(user.id);
  return user;
}

async function createClaimedDevice(input: {
  label: string;
  customerId: string;
}) {
  const registration = await db.customerRegistration.create({
    data: {
      reference: `${RUN_TAG}-${input.label}`,
      status: RegistrationStatus.ACTIVATED,
      salespersonId: userIds[0],
      customerName: `Customer ${input.label.toUpperCase()}`,
      customerPhone: "+919876543210",
      deviceManufacturer: "TestCorp",
      deviceModel: `Model ${input.label.toUpperCase()}`,
      deviceOsVersion: "14",
      identifierType: "SERIAL",
      serialHash: `hash-${RUN_TAG}-${input.label}`,
      serialLast4: input.label === "a" ? "1111" : "2222",
      consentAccepted: true,
      consentVersion: "test-consent",
      consentAcceptedAt: new Date(),
      activationScheduledAt: new Date(),
      activatedAt: new Date(),
      claimedByUserId: input.customerId,
    },
  });
  registrationIds.push(registration.id);

  const device = await db.deviceRegistration.create({
    data: {
      deviceId: `nx-${RUN_TAG}-${input.label}`,
      deviceModel: `Model ${input.label.toUpperCase()}`,
      deviceManufacturer: "TestCorp",
      osVersion: "14",
      sdkVersion: 34,
      customerId: input.customerId,
    },
  });
  deviceIds.push(device.id);

  await db.customerRegistration.update({
    where: { id: registration.id },
    data: { deviceRegistrationId: device.id },
  });

  return { registration, device };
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
  userIds.push(salesperson.id);

  const customerA = await createCustomer("a");
  const customerB = await createCustomer("b");
  customerAId = customerA.id;
  customerBId = customerB.id;

  const a = await createClaimedDevice({ label: "a", customerId: customerA.id });
  const b = await createClaimedDevice({ label: "b", customerId: customerB.id });
  registrationAId = a.registration.id;
  registrationBId = b.registration.id;
  deviceAId = a.device.id;
  deviceBId = b.device.id;
  deviceBDeviceId = b.device.deviceId;

  app = await buildApp();
});

afterAll(async () => {
  if (!runDbTests) return;
  try {
    await db.customerRegistration.deleteMany({
      where: { id: { in: registrationIds } },
    });
    await db.deviceRegistration.deleteMany({ where: { id: { in: deviceIds } } });
    await db.user.deleteMany({ where: { id: { in: userIds } } });
  } catch {
    // Best-effort cleanup; the test database is disposable.
  }
  await app?.close();
  await db.$disconnect();
});

describeDb("customer data isolation (database)", () => {
  it("lists only the customer's own registrations and devices", async () => {
    const registrations = await listCustomerRegistrations(customerAId);
    expect(registrations.map((row) => row.id)).toEqual([registrationAId]);

    const devices = await listCustomerDevices(customerAId);
    expect(devices.map((row) => row.deviceId)).toEqual([`nx-${RUN_TAG}-a`]);
  });

  it("returns null for another customer's registration and device", async () => {
    expect(await findCustomerRegistration(customerAId, registrationBId)).toBeNull();
    expect(await findCustomerDevice(customerAId, deviceBDeviceId)).toBeNull();
  });

  it("does not let one customer report protection for another's device", async () => {
    const before = await db.deviceRegistration.findUniqueOrThrow({
      where: { id: deviceBId },
    });

    const updated = await reportCustomerDeviceProtection({
      userId: customerAId,
      deviceId: deviceBDeviceId,
      active: true,
    });
    expect(updated).toBeNull();

    const after = await db.deviceRegistration.findUniqueOrThrow({
      where: { id: deviceBId },
    });
    expect(after.protectionEnabled).toBe(before.protectionEnabled);
  });

  it("reports protection only for the owner's own device", async () => {
    const updated = await reportCustomerDeviceProtection({
      userId: customerAId,
      deviceId: `nx-${RUN_TAG}-a`,
      active: true,
    });
    expect(updated?.protectionEnabled).toBe(true);
    expect(updated?.deviceId).toBe(`nx-${RUN_TAG}-a`);
  });

  it("serializes only masked identifiers in customer views", async () => {
    const rows = await listCustomerRegistrations(customerAId);
    const view = toCustomerRegistrationView(rows[0]);
    expect(view.identifierMasked).toBe("••••1111");
    expect(view.customerPhoneMasked).toBe("+•••••3210");
    expect(view).not.toHaveProperty("imeiHash");
    expect(view).not.toHaveProperty("serialHash");
    expect(view).not.toHaveProperty("customerPhone");
    expect(JSON.stringify(view)).not.toContain(`hash-${RUN_TAG}`);

    const devices = await listCustomerDevices(customerAId);
    const deviceView = toCustomerDeviceView(devices[0]);
    expect(deviceView.protectionReportedEnabled).toBe(true);
    expect(deviceView.protectionReportedAt).toBeTruthy();
  });

  it("scopes HTTP reads and writes with the signed-in customer token", async () => {
    const tokenA = signUserToken({
      sub: customerAId,
      role: "CUSTOMER",
      email: `${RUN_TAG}-a@example.com`,
      salespersonId: null,
    });
    const headers = { authorization: `Bearer ${tokenA}` };

    const overview = await app.inject({
      method: "GET",
      url: "/api/customer/overview",
      headers,
    });
    expect(overview.statusCode).toBe(200);
    const body = overview.json().overview;
    expect(body.registrations).toHaveLength(1);
    expect(body.registrations[0].reference).toBe(`${RUN_TAG}-a`);
    expect(body.devices).toHaveLength(1);
    expect(body.devices[0].deviceId).toBe(`nx-${RUN_TAG}-a`);

    const otherRegistration = await app.inject({
      method: "GET",
      url: `/api/customer/registrations/${registrationBId}`,
      headers,
    });
    expect(otherRegistration.statusCode).toBe(404);

    const otherDevice = await app.inject({
      method: "GET",
      url: `/api/customer/devices/${deviceBDeviceId}`,
      headers,
    });
    expect(otherDevice.statusCode).toBe(404);

    const otherReport = await app.inject({
      method: "POST",
      url: `/api/customer/devices/${deviceBDeviceId}/protection-report`,
      headers,
      payload: { active: true },
    });
    expect(otherReport.statusCode).toBe(404);

    const profile = await app.inject({
      method: "PATCH",
      url: "/api/customer/profile",
      headers,
      payload: { name: "Customer A Updated" },
    });
    expect(profile.statusCode).toBe(200);

    const [a, b] = await Promise.all([
      db.user.findUniqueOrThrow({ where: { id: customerAId } }),
      db.user.findUniqueOrThrow({ where: { id: customerBId } }),
    ]);
    expect(a.name).toBe("Customer A Updated");
    expect(b.name).toBe("Customer B");
  });
});
