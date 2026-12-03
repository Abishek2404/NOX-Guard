/**
 * Role-based session types shared by the mobile auth flow.
 * Mirrors the backend `Role` / `AccountStatus` enums.
 */

export type Role = "SUPER_ADMIN" | "SALESPERSON" | "CUSTOMER";

export type AccountStatus = "ACTIVE" | "SUSPENDED";

export interface SessionUser {
  id: string;
  email: string;
  name?: string | null;
  role: Role;
  status: AccountStatus;
  salespersonId?: string | null;
  phone?: string | null;
  shopName?: string | null;
  lastLoginAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface LoginResponse {
  token: string;
  user: SessionUser;
}

export const ROLE_LABELS: Record<Role, string> = {
  SUPER_ADMIN: "Super Administrator",
  SALESPERSON: "Salesperson",
  CUSTOMER: "Customer",
};
