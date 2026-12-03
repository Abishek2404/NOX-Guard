/**
 * Root layout for NOX Guard.
 * Wraps the app in providers (TanStack Query, etc.) and initializes auth state.
 */

import { useEffect, useState } from "react";
import { View, StyleSheet } from "react-native";
import { QueryClientProvider } from "@tanstack/react-query";
import { useAuthStore } from "@/stores/authStore";
import { useSessionStore } from "@/stores/sessionStore";
import { queryClient } from "./queryClient";
import { theme } from "@/utils/theme";

const { colors } = theme;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const { loadFromSecureStore } = useAuthStore();
  const { loadSession } = useSessionStore();
  const [initialized, setInitialized] = useState(false);

  useEffect(() => {
    Promise.all([loadFromSecureStore(), loadSession()]).finally(() =>
      setInitialized(true)
    );
  }, [loadFromSecureStore, loadSession]);

  if (!initialized) {
    return (
      <View style={styles.splash}>
        <View style={styles.logoBox} />
      </View>
    );
  }

  return (
    <QueryClientProvider client={queryClient}>
      {children}
    </QueryClientProvider>
  );
}

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: "center",
    justifyContent: "center",
  },
  logoBox: {
    width: 64,
    height: 64,
    borderRadius: 20,
    backgroundColor: colors.accentPurple,
  },
});
