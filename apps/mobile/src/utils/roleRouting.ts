/**
 * Maps a backend-enforced role to the correct home route.
 * The backend is the source of truth; this only chooses the screen to show.
 */

import type { Role } from "@/types/auth";

export type RoleHomeRoute = "/admin" | "/salesperson" | "/customer";

export function homeRouteForRole(role: Role): RoleHomeRoute {
  switch (role) {
    case "SUPER_ADMIN":
      return "/admin";
    case "SALESPERSON":
      return "/salesperson";
    case "CUSTOMER":
    default:
      return "/customer";
  }
}
