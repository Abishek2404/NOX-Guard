/**
 * JWT helpers for NOX Guard.
 *
 * Two token kinds share the same signing secret:
 * - `user` tokens: role-based accounts (super admin, salesperson, customer).
 * - `device` tokens: legacy device-registration tokens used by the anti-theft
 *   capture flow. Kept for backward compatibility with existing devices.
 */

import jwt from "jsonwebtoken";
import { config } from "@/config/env";

export type Role = "SUPER_ADMIN" | "SALESPERSON" | "CUSTOMER";

export interface UserTokenPayload {
  sub: string;
  role: Role;
  email: string;
  salespersonId?: string | null;
  type: "user";
}

export interface DeviceTokenPayload {
  sub: string;
  deviceId: string;
  type: "device";
}

export type AnyTokenPayload = UserTokenPayload | DeviceTokenPayload;

export function signUserToken(
  user: Omit<UserTokenPayload, "type">
): string {
  return jwt.sign({ ...user, type: "user" }, config.jwtSecret, {
    expiresIn: "12h",
  });
}

export function signDeviceToken(deviceId: string): string {
  return jwt.sign({ sub: deviceId, deviceId, type: "device" }, config.jwtSecret, {
    expiresIn: "30d",
  });
}

export function verifyToken(token: string): AnyTokenPayload | null {
  try {
    const decoded = jwt.verify(token, config.jwtSecret) as
      | (UserTokenPayload & jwt.JwtPayload)
      | (DeviceTokenPayload & jwt.JwtPayload);

    if (decoded.type === "user" && decoded.sub && decoded.role) {
      return {
        sub: decoded.sub,
        role: decoded.role,
        email: decoded.email,
        salespersonId: decoded.salespersonId ?? null,
        type: "user",
      };
    }

    if (decoded.deviceId) {
      return { sub: decoded.sub, deviceId: decoded.deviceId, type: "device" };
    }

    return null;
  } catch {
    return null;
  }
}
