/**
 * Audit logging for sensitive account and administrator actions.
 *
 * Auditing is best-effort: a failure to write an audit row must never take down
 * the primary request. Failures are surfaced through the server logger.
 */

import { Prisma } from "@prisma/client";
import { db } from "@/services/db";

export type AuditResult = "success" | "failure";

export interface AuditInput {
  actorId?: string | null;
  actorRole?: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  result?: AuditResult;
  metadata?: Prisma.InputJsonValue | null;
  ipAddress?: string | null;
}

export async function recordAudit(input: AuditInput): Promise<void> {
  try {
    await db.auditLog.create({
      data: {
        actorId: input.actorId ?? null,
        actorRole: input.actorRole ?? null,
        action: input.action,
        targetType: input.targetType ?? null,
        targetId: input.targetId ?? null,
        result: input.result ?? "success",
        metadata: input.metadata ?? undefined,
        ipAddress: input.ipAddress ?? null,
      },
    });
  } catch (error) {
    // Never let audit failures break the request.
    // eslint-disable-next-line no-console
    console.error("Failed to write audit log", error);
  }
}
