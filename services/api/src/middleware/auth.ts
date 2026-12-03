/**
 * Authentication middleware for NOX Guard API.
 *
 * Verifies a JWT and attaches either:
 * - `request.user` for role-based accounts (super admin, salesperson, customer)
 * - `request.device` for legacy device-registration tokens
 *
 * Role/permission checks are applied separately by `requireRoles`.
 */

import { FastifyRequest, FastifyReply } from "fastify";
import { verifyToken, type Role } from "@/auth/tokens";

export interface AuthUser {
  sub: string;
  role: Role;
  email: string;
  salespersonId?: string | null;
}

export interface AuthDevice {
  sub: string;
  deviceId: string;
}

export async function authenticate(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  const authHeader = request.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return reply
      .status(401)
      .send({ error: "Missing or invalid authorization header" });
  }

  const token = authHeader.slice(7);
  const payload = verifyToken(token);
  if (!payload) {
    return reply.status(401).send({ error: "Invalid or expired token" });
  }

  if (payload.type === "user") {
    request.user = {
      sub: payload.sub,
      role: payload.role,
      email: payload.email,
      salespersonId: payload.salespersonId ?? null,
    };
  } else {
    request.device = { sub: payload.sub, deviceId: payload.deviceId };
  }
}

declare module "fastify" {
  interface FastifyRequest {
    user?: AuthUser;
    device?: AuthDevice;
  }
}
