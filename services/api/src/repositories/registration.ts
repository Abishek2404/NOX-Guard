/**
 * CustomerRegistration repository.
 *
 * Every salesperson-facing read includes `salespersonId` in the WHERE clause so
 * ownership is enforced in the data layer, not in the app.
 */

import {
  Prisma,
  RegistrationStatus,
  type DeviceIdentifierType,
} from "@prisma/client";
import { db } from "@/services/db";
import type { CustomerRegistration } from "@nox-guard/shared";
import {
  toPublicRegistration,
  type RegistrationRecord,
} from "@/services/registration";

export interface RegistrationFilters {
  page?: number;
  limit?: number;
  search?: string;
  status?: RegistrationStatus;
}

/// Activation summary is included for every registration read so the client can
/// show pending/ready/expired states without a second request.
const registrationInclude = {
  activation: {
    include: {
      deliveries: { orderBy: { createdAt: "desc" as const }, take: 1 },
    },
  },
};

function buildWhere(filters: RegistrationFilters): Prisma.CustomerRegistrationWhereInput {
  const where: Prisma.CustomerRegistrationWhereInput = {};
  if (filters.status) where.status = filters.status;
  if (filters.search) {
    const search = filters.search.trim();
    if (search) {
      where.OR = [
        { reference: { contains: search, mode: "insensitive" } },
        { customerName: { contains: search, mode: "insensitive" } },
        { customerPhone: { contains: search } },
        { customerEmail: { contains: search, mode: "insensitive" } },
        { deviceModel: { contains: search, mode: "insensitive" } },
        { deviceManufacturer: { contains: search, mode: "insensitive" } },
      ];
    }
  }
  return where;
}

export async function referenceExists(reference: string): Promise<boolean> {
  const found = await db.customerRegistration.findUnique({
    where: { reference },
    select: { id: true },
  });
  return Boolean(found);
}

export async function findDuplicateDevice(hashes: {
  imeiHash?: string | null;
  serialHash?: string | null;
}) {
  const or: Prisma.CustomerRegistrationWhereInput[] = [];
  if (hashes.imeiHash) or.push({ imeiHash: hashes.imeiHash });
  if (hashes.serialHash) or.push({ serialHash: hashes.serialHash });
  if (or.length === 0) return null;

  return db.customerRegistration.findFirst({
    where: { OR: or },
    select: {
      id: true,
      reference: true,
      status: true,
      salespersonId: true,
      createdAt: true,
    },
  });
}

export async function createRegistration(data: {
  reference: string;
  salespersonId: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string | null;
  customerAddress?: string | null;
  deviceManufacturer: string;
  deviceModel: string;
  deviceOsVersion?: string | null;
  identifierType: DeviceIdentifierType;
  imeiHash?: string | null;
  imeiLast4?: string | null;
  serialHash?: string | null;
  serialLast4?: string | null;
  consentVersion: string;
  consentAcceptedAt: Date;
  consentTextSnapshot?: string | null;
}): Promise<CustomerRegistration> {
  const record = await db.customerRegistration.create({
    data: {
      ...data,
      consentAccepted: true,
      status: RegistrationStatus.SUBMITTED,
    },
  });
  return toPublicRegistration(record as unknown as RegistrationRecord);
}

export async function listRegistrationsForSalesperson(
  salespersonId: string,
  filters: RegistrationFilters
): Promise<{ items: CustomerRegistration[]; total: number }> {
  const page = Math.max(1, filters.page ?? 1);
  const limit = Math.min(100, Math.max(1, filters.limit ?? 20));
  const where: Prisma.CustomerRegistrationWhereInput = {
    salespersonId,
    ...buildWhere(filters),
  };

  const [records, total] = await Promise.all([
    db.customerRegistration.findMany({
      where,
      include: registrationInclude,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    db.customerRegistration.count({ where }),
  ]);

  return {
    items: records.map((record) =>
      toPublicRegistration(record as unknown as RegistrationRecord)
    ),
    total,
  };
}

export async function listAllRegistrations(
  filters: RegistrationFilters
): Promise<{ items: CustomerRegistration[]; total: number }> {
  const page = Math.max(1, filters.page ?? 1);
  const limit = Math.min(100, Math.max(1, filters.limit ?? 20));
  const where = buildWhere(filters);

  const [records, total] = await Promise.all([
    db.customerRegistration.findMany({
      where,
      include: registrationInclude,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    db.customerRegistration.count({ where }),
  ]);

  return {
    items: records.map((record) =>
      toPublicRegistration(record as unknown as RegistrationRecord)
    ),
    total,
  };
}

/**
 * Fetch one registration owned by a salesperson. Returns null when the record
 * does not exist OR belongs to someone else, so callers can answer 404 without
 * revealing that another salesperson's record exists.
 */
export async function findRegistrationForSalesperson(
  id: string,
  salespersonId: string
): Promise<CustomerRegistration | null> {
  const record = await db.customerRegistration.findFirst({
    where: { id, salespersonId },
    include: registrationInclude,
  });
  return record
    ? toPublicRegistration(record as unknown as RegistrationRecord)
    : null;
}

export async function findRegistrationById(
  id: string
): Promise<CustomerRegistration | null> {
  const record = await db.customerRegistration.findUnique({
    where: { id },
    include: registrationInclude,
  });
  return record
    ? toPublicRegistration(record as unknown as RegistrationRecord)
    : null;
}

export interface SalespersonRegistrationStats {
  total: number;
  submitted: number;
  waitingForActivation: number;
  activated: number;
  rejected: number;
}

export async function statsForSalesperson(
  salespersonId: string
): Promise<SalespersonRegistrationStats> {
  const [total, submitted, waitingForActivation, activated, rejected] =
    await Promise.all([
      db.customerRegistration.count({ where: { salespersonId } }),
      db.customerRegistration.count({
        where: { salespersonId, status: RegistrationStatus.SUBMITTED },
      }),
      db.customerRegistration.count({
        where: {
          salespersonId,
          status: RegistrationStatus.WAITING_FOR_ACTIVATION,
        },
      }),
      db.customerRegistration.count({
        where: { salespersonId, status: RegistrationStatus.ACTIVATED },
      }),
      db.customerRegistration.count({
        where: { salespersonId, status: RegistrationStatus.REJECTED },
      }),
    ]);

  return { total, submitted, waitingForActivation, activated, rejected };
}
