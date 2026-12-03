/**
 * User repository — data access for role-based accounts.
 *
 * Public selectors never return `passwordHash`.
 */

import { AccountStatus, Prisma, Role } from "@prisma/client";
import { db } from "@/services/db";

export const publicUserSelect: Prisma.UserSelect = {
  id: true,
  email: true,
  name: true,
  role: true,
  status: true,
  salespersonId: true,
  phone: true,
  shopName: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
};

export type PublicUser = Prisma.UserGetPayload<{ select: typeof publicUserSelect }>;

/**
 * Look up a user by email (case-insensitive) or by salesperson ID.
 * Returns the full record (including passwordHash) for authentication only.
 */
export async function findUserByIdentifier(identifier: string) {
  const value = identifier.trim();
  if (!value) return null;
  return db.user.findFirst({
    where: {
      OR: [{ email: value.toLowerCase() }, { salespersonId: value }],
    },
  });
}

export async function getUserById(id: string) {
  return db.user.findUnique({ where: { id } });
}

export async function getPublicUserById(id: string): Promise<PublicUser | null> {
  return db.user.findUnique({ where: { id }, select: publicUserSelect });
}

export async function emailExists(email: string): Promise<boolean> {
  const found = await db.user.findUnique({
    where: { email: email.toLowerCase() },
    select: { id: true },
  });
  return Boolean(found);
}

export async function salespersonIdExists(salespersonId: string): Promise<boolean> {
  const found = await db.user.findUnique({
    where: { salespersonId },
    select: { id: true },
  });
  return Boolean(found);
}

export async function createUser(data: {
  email: string;
  passwordHash: string;
  name?: string | null;
  role: Role;
  salespersonId?: string | null;
  phone?: string | null;
  shopName?: string | null;
}): Promise<PublicUser> {
  return db.user.create({
    data: {
      email: data.email.toLowerCase(),
      passwordHash: data.passwordHash,
      name: data.name ?? null,
      role: data.role,
      salespersonId: data.salespersonId ?? null,
      phone: data.phone ?? null,
      shopName: data.shopName ?? null,
    },
    select: publicUserSelect,
  });
}

export interface UserListFilters {
  role?: Role;
  status?: AccountStatus;
  search?: string;
  page?: number;
  limit?: number;
}

export interface UserListResult {
  users: PublicUser[];
  total: number;
  page: number;
  limit: number;
}

export async function listUsers(filter: UserListFilters): Promise<UserListResult> {
  const page = Math.max(1, filter.page ?? 1);
  const limit = Math.min(100, Math.max(1, filter.limit ?? 20));
  const where: Prisma.UserWhereInput = {};
  if (filter.role) where.role = filter.role;
  if (filter.status) where.status = filter.status;
  if (filter.search) {
    const search = filter.search.trim();
    if (search) {
      where.OR = [
        { email: { contains: search, mode: "insensitive" } },
        { name: { contains: search, mode: "insensitive" } },
        { salespersonId: { contains: search, mode: "insensitive" } },
      ];
    }
  }

  const [users, total] = await Promise.all([
    db.user.findMany({
      where,
      select: publicUserSelect,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    db.user.count({ where }),
  ]);

  return { users, total, page, limit };
}

/**
 * Admin credential reset. Replaces the user's password hash with a new one.
 * The raw plaintext password is never logged or returned.
 */
export async function resetUserPassword(
  id: string,
  newPasswordHash: string
): Promise<PublicUser | null> {
  const updated = await db.user.update({
    where: { id },
    data: { passwordHash: newPasswordHash },
    select: publicUserSelect,
  });
  return updated;
}

export async function updateUserStatus(
  id: string,
  status: AccountStatus
): Promise<PublicUser> {
  return db.user.update({
    where: { id },
    data: { status },
    select: publicUserSelect,
  });
}

export async function recordLoginSuccess(id: string): Promise<void> {
  await db.user.update({
    where: { id },
    data: {
      lastLoginAt: new Date(),
      failedLoginAttempts: 0,
      lockedUntil: null,
    },
  });
}

export async function recordLoginFailure(id: string): Promise<void> {
  const user = await db.user.findUnique({
    where: { id },
    select: { failedLoginAttempts: true },
  });
  const attempts = (user?.failedLoginAttempts ?? 0) + 1;
  await db.user.update({
    where: { id },
    data: {
      failedLoginAttempts: attempts,
      // Basic lockout after repeated failures. Kept short to avoid permanent lockout.
      lockedUntil: attempts >= 10 ? new Date(Date.now() + 15 * 60 * 1000) : null,
    },
  });
}
