/**
 * Root index — routes to the correct experience based on the backend-issued
 * role, or to the login screen when there is no session.
 */

import { useEffect } from "react";
import { useRouter } from "expo-router";
import { useSessionStore } from "@/stores/sessionStore";
import { homeRouteForRole } from "@/utils/roleRouting";
import { LoadingState } from "@/components";

export default function Index() {
  const router = useRouter();
  const { token, user, isLoading } = useSessionStore();

  useEffect(() => {
    if (isLoading) return;
    if (!token || !user) {
      router.replace("/login");
    } else {
      router.replace(homeRouteForRole(user.role));
    }
  }, [router, isLoading, token, user]);

  if (isLoading) return <LoadingState message="Loading your session…" />;
  return null;
}
