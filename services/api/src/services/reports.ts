/**
 * Reports (Phase 5).
 *
 * All figures are derived from live database queries — never hardcoded, never
 * faked. Date ranges are inclusive of `from` and exclusive of `to`.
 */

import {
  AccountStatus,
  ActivationStatus,
  Prisma,
  RegistrationStatus,
  Role,
  SmsDeliveryStatus,
} from "@prisma/client";
import { db } from "@/services/db";

export interface DateRange {
  from?: Date;
  to?: Date;
}

export function buildDateRange(range: DateRange): Prisma.DateTimeFilter | {} {
  const filters: Prisma.DateTimeFilter = {};
  if (range.from) filters.gte = range.from;
  if (range.to) filters.lt = range.to;
  return Object.keys(filters).length > 0 ? filters : {};
}

/** Counts of user accounts grouped by role and status. */
export interface AccountSummary {
  total: number;
  byRole: Record<Role, number>;
  byStatus: Record<AccountStatus, number>;
  createdInRange: number;
}

/** Counts of customer registrations grouped by status. */
export interface RegistrationSummary {
  total: number;
  byStatus: Record<RegistrationStatus, number>;
  createdInRange: number;
  activatedInRange: number;
}

/** Counts of activation records grouped by status. */
export interface ActivationSummary {
  total: number;
  byStatus: Record<ActivationStatus, number>;
  consumedInRange: number;
  revokedInRange: number;
  expiredInRange: number;
}

/** Counts of SMS deliveries grouped by provider status. */
export interface SmsDeliverySummary {
  total: number;
  byStatus: Record<SmsDeliveryStatus, number>;
  acceptedInRange: number;
  failedInRange: number;
}

/** Counts of audit log entries grouped by action and result. */
export interface AuditSummary {
  total: number;
  byAction: Record<string, number>;
  byResult: Record<string, number>;
  inRange: number;
}

/** A single report period combining all summaries. */
export interface PlatformReport {
  generatedAt: string;
  dateRange: { from: string | null; to: string | null };
  accounts: AccountSummary;
  registrations: RegistrationSummary;
  activations: ActivationSummary;
  smsDeliveries: SmsDeliverySummary;
  audit: AuditSummary;
}

function countBy<T extends { status: string }>(
  rows: T[]
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const row of rows) {
    counts[row.status] = (counts[row.status] ?? 0) + 1;
  }
  return counts;
}

export async function getAccountSummary(
  range: DateRange
): Promise<AccountSummary> {
  const dateFilter = buildDateRange(range);
  const [total, byRoleRows, byStatusRows, createdInRange] = await Promise.all([
    db.user.count(),
    db.user.groupBy({
      by: ["role"],
      _count: { id: true },
    }),
    db.user.groupBy({
      by: ["status"],
      _count: { id: true },
    }),
    db.user.count({
      where: Object.keys(dateFilter).length > 0 ? { createdAt: dateFilter } : {},
    }),
  ]);

  const byRole: Record<Role, number> = {
    SUPER_ADMIN: 0,
    SALESPERSON: 0,
    CUSTOMER: 0,
  };
  for (const row of byRoleRows) {
    byRole[row.role as Role] = row._count.id;
  }

  const byStatus: Record<AccountStatus, number> = {
    ACTIVE: 0,
    SUSPENDED: 0,
  };
  for (const row of byStatusRows) {
    byStatus[row.status as AccountStatus] = row._count.id;
  }

  return { total, byRole, byStatus, createdInRange };
}

export async function getRegistrationSummary(
  range: DateRange
): Promise<RegistrationSummary> {
  const dateFilter = buildDateRange(range);
  const [total, byStatusRows, createdInRange, activatedInRange] =
    await Promise.all([
      db.customerRegistration.count(),
      db.customerRegistration.groupBy({
        by: ["status"],
        _count: { id: true },
      }),
      db.customerRegistration.count({
        where: Object.keys(dateFilter).length > 0
          ? { createdAt: dateFilter }
          : {},
      }),
      db.customerRegistration.count({
        where: {
          ...(Object.keys(dateFilter).length > 0
            ? { activatedAt: dateFilter }
            : {}),
          status: RegistrationStatus.ACTIVATED,
        },
      }),
    ]);

  const byStatus: Record<RegistrationStatus, number> = {
    DRAFT: 0,
    SUBMITTED: 0,
    UNDER_REVIEW: 0,
    WAITING_FOR_ACTIVATION: 0,
    SMS_SENT: 0,
    ACTIVATED: 0,
    REJECTED: 0,
    EXPIRED: 0,
    REVOKED: 0,
  };
  for (const row of byStatusRows) {
    byStatus[row.status as RegistrationStatus] = row._count.id;
  }

  return { total, byStatus, createdInRange, activatedInRange };
}

export async function getActivationSummary(
  range: DateRange
): Promise<ActivationSummary> {
  const dateFilter = buildDateRange(range);
  const [total, byStatusRows, consumedInRange, revokedInRange, expiredInRange] =
    await Promise.all([
      db.activation.count(),
      db.activation.groupBy({
        by: ["status"],
        _count: { id: true },
      }),
      db.activation.count({
        where: {
          status: ActivationStatus.CONSUMED,
          ...(Object.keys(dateFilter).length > 0
            ? { consumedAt: dateFilter }
            : {}),
        },
      }),
      db.activation.count({
        where: {
          status: ActivationStatus.REVOKED,
          ...(Object.keys(dateFilter).length > 0
            ? { revokedAt: dateFilter }
            : {}),
        },
      }),
      db.activation.count({
        where: {
          status: ActivationStatus.EXPIRED,
          ...(Object.keys(dateFilter).length > 0
            ? { expiresAt: dateFilter }
            : {}),
        },
      }),
    ]);

  const byStatus: Record<ActivationStatus, number> = {
    PENDING: 0,
    READY: 0,
    CONSUMED: 0,
    EXPIRED: 0,
    REVOKED: 0,
  };
  for (const row of byStatusRows) {
    byStatus[row.status as ActivationStatus] = row._count.id;
  }

  return { total, byStatus, consumedInRange, revokedInRange, expiredInRange };
}

export async function getSmsDeliverySummary(
  range: DateRange
): Promise<SmsDeliverySummary> {
  const dateFilter = buildDateRange(range);
  const [total, byStatusRows, acceptedInRange, failedInRange] =
    await Promise.all([
      db.smsDelivery.count(),
      db.smsDelivery.groupBy({
        by: ["status"],
        _count: { id: true },
      }),
      db.smsDelivery.count({
        where: {
          status: SmsDeliveryStatus.ACCEPTED,
          ...(Object.keys(dateFilter).length > 0
            ? { acceptedAt: dateFilter }
            : {}),
        },
      }),
      db.smsDelivery.count({
        where: {
          status: SmsDeliveryStatus.FAILED,
          ...(Object.keys(dateFilter).length > 0
            ? { createdAt: dateFilter }
            : {}),
        },
      }),
    ]);

  const byStatus: Record<SmsDeliveryStatus, number> = {
    QUEUED: 0,
    SUBMITTED: 0,
    ACCEPTED: 0,
    SENT: 0,
    DELIVERED: 0,
    FAILED: 0,
    RETRYING: 0,
    EXPIRED: 0,
    REVOKED: 0,
  };
  for (const row of byStatusRows) {
    byStatus[row.status as SmsDeliveryStatus] = row._count.id;
  }

  return { total, byStatus, acceptedInRange, failedInRange };
}

export async function getAuditSummary(
  range: DateRange
): Promise<AuditSummary> {
  const dateFilter = buildDateRange(range);
  const [total, byActionRows, byResultRows, inRange] = await Promise.all([
    db.auditLog.count(),
    db.auditLog.groupBy({
      by: ["action"],
      _count: { id: true },
    }),
    db.auditLog.groupBy({
      by: ["result"],
      _count: { id: true },
    }),
    db.auditLog.count({
      where: Object.keys(dateFilter).length > 0 ? { createdAt: dateFilter } : {},
    }),
  ]);

  const byAction: Record<string, number> = {};
  for (const row of byActionRows) {
    byAction[row.action] = row._count.id;
  }

  const byResult: Record<string, number> = {};
  for (const row of byResultRows) {
    byResult[row.result] = row._count.id;
  }

  return { total, byAction, byResult, inRange };
}

/**
 * Build a full platform report. Each summary is an independent query so one
 * slow or empty table does not hide the others.
 */
export async function buildPlatformReport(
  range: DateRange
): Promise<PlatformReport> {
  const [accounts, registrations, activations, smsDeliveries, audit] =
    await Promise.all([
      getAccountSummary(range),
      getRegistrationSummary(range),
      getActivationSummary(range),
      getSmsDeliverySummary(range),
      getAuditSummary(range),
    ]);

  return {
    generatedAt: new Date().toISOString(),
    dateRange: {
      from: range.from?.toISOString() ?? null,
      to: range.to?.toISOString() ?? null,
    },
    accounts,
    registrations,
    activations,
    smsDeliveries,
    audit,
  };
}
