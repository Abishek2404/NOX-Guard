/**
 * Role-based access control (RBAC) guards.
 *
 * These run *after* `authenticate`. The backend is the source of truth for
 * permissions; the mobile app never decides access on its own.
 */

import { FastifyReply, FastifyRequest } from "fastify";
import type { Role } from "./tokens";

/**
 * Require an authenticated *user* (not a legacy device token) whose role is in
 * the allowed set.
 */
export function requireRoles(...roles: Role[]) {
  return async function roleGuard(
    request: FastifyRequest,
    reply: FastifyReply
  ): Promise<void> {
    if (!request.user) {
      return reply.status(401).send({ error: "Authentication required" });
    }
    if (!roles.includes(request.user.role)) {
      return reply.status(403).send({ error: "Forbidden: insufficient role" });
    }
  };
}

/** Require any authenticated principal (user token or legacy device token). */
export async function requirePrincipal(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  if (!request.user && !request.device) {
    return reply.status(401).send({ error: "Authentication required" });
  }
}
