/**
 * Seed the initial super-administrator account.
 *
 * Usage (from services/api):
 *   SUPER_ADMIN_EMAIL="admin@example.com" \
 *   SUPER_ADMIN_PASSWORD="a-long-random-password" \
 *   SUPER_ADMIN_NAME="Platform Admin" \
 *   npm run seed:admin
 *
 * Secrets are read from the environment only; never hardcode credentials.
 * The script is idempotent: if the account already exists it is left unchanged.
 */

import { hashPassword } from "@/auth/password";
import { createUser, findUserByIdentifier } from "@/repositories/user";
import { db } from "@/services/db";

async function main() {
  const email = process.env.SUPER_ADMIN_EMAIL;
  const password = process.env.SUPER_ADMIN_PASSWORD;
  const name = process.env.SUPER_ADMIN_NAME || "Super Administrator";

  if (!email || !password) {
    console.error(
      "SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD must be set to seed the super administrator."
    );
    process.exit(1);
  }

  if (password.length < 12) {
    console.error("SUPER_ADMIN_PASSWORD must be at least 12 characters long.");
    process.exit(1);
  }

  const existing = await findUserByIdentifier(email);
  if (existing) {
    console.log(`Super administrator already exists for ${email}; no changes made.`);
    await db.$disconnect();
    return;
  }

  const passwordHash = await hashPassword(password);
  const user = await createUser({
    email,
    passwordHash,
    name,
    role: "SUPER_ADMIN",
  });

  console.log(`Created super administrator ${user.email} (${user.id}).`);
  await db.$disconnect();
}

main().catch(async (error) => {
  console.error("Failed to seed super administrator:", error);
  await db.$disconnect();
  process.exit(1);
});
