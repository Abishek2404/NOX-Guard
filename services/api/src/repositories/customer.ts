/**
 * Customer-scoped repository (Phase 4).
 *
 * Every read and write includes the authenticated customer's user id in the
 * WHERE clause. A record owned by somebody else is indistinguishable from a
 * missing record, so routes can answer 404 without confirming that another
 * customer's data exists.
 */

import { db } from "@/services/db";
import { publicUserSelect } from "@/repositories/user";
import type {
  CustomerAccountRow,
  CustomerDeviceRow,
  CustomerRegistrationRow,
} from "@/services/customer";

const customerRegistrationInclude = {
  activation: {
    include: {
      deliveries: { orderBy: { createdAt: "desc" as const }, take: 1 },
    },
  },
  deviceRegistration: { select: { deviceId: true } },
} as const;

const customerDeviceInclude = {
  customerRegistration: {
    select: { reference: true, activatedAt: true },
  },
} as const;

export async function getCustomerAccount(
  userId: string
): Promise<CustomerAccountRow | null> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: publicUserSelect,
  });
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    status: user.status as "ACTIVE" | "SUSPENDED",
    phone: user.phone,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt,
  };
}

/**
 * Registrations are linked to a customer only by `claimedByUserId`. A
 * registration that merely shares a phone number or email is not exposed until
 * the customer completes activation, so a guessed phone number cannot reveal
 * somebody else's data.
 */
export async function listCustomerRegistrations(
  userId: string
): Promise<CustomerRegistrationRow[]> {
  const rows = await db.customerRegistration.findMany({
    where: { claimedByUserId: userId },
    include: customerRegistrationInclude,
    orderBy: [{ activatedAt: "desc" }, { createdAt: "desc" }],
  });
  return rows as unknown as CustomerRegistrationRow[];
}

export async function listCustomerDevices(
  userId: string
): Promise<CustomerDeviceRow[]> {
  const rows = await db.deviceRegistration.findMany({
    where: { customerId: userId },
    include: customerDeviceInclude,
    orderBy: { createdAt: "desc" },
  });
  return rows as unknown as CustomerDeviceRow[];
}

export async function findCustomerRegistration(
  userId: string,
  registrationId: string
): Promise<CustomerRegistrationRow | null> {
  const row = await db.customerRegistration.findFirst({
    where: { id: registrationId, claimedByUserId: userId },
    include: customerRegistrationInclude,
  });
  return (row as unknown as CustomerRegistrationRow) ?? null;
}

export async function findCustomerDevice(
  userId: string,
  deviceId: string
): Promise<CustomerDeviceRow | null> {
  const row = await db.deviceRegistration.findFirst({
    where: { deviceId, customerId: userId },
    include: customerDeviceInclude,
  });
  return (row as unknown as CustomerDeviceRow) ?? null;
}

export async function updateCustomerName(
  userId: string,
  name: string
): Promise<CustomerAccountRow | null> {
  const updated = await db.user.updateMany({
    where: { id: userId },
    data: { name },
  });
  if (updated.count !== 1) return null;
  return getCustomerAccount(userId);
}

/**
 * Persist the protection state reported by a linked device. Returns null when
 * the device is not owned by this customer.
 */
export async function reportCustomerDeviceProtection(input: {
  userId: string;
  deviceId: string;
  active: boolean;
}): Promise<CustomerDeviceRow | null> {
  const updated = await db.deviceRegistration.updateMany({
    where: { deviceId: input.deviceId, customerId: input.userId },
    data: { protectionEnabled: input.active },
  });
  if (updated.count !== 1) return null;
  return findCustomerDevice(input.userId, input.deviceId);
}
