/**
 * Salesperson home (Phase 2).
 *
 * Shows real registration counters from the backend and entry points for
 * customer/device registration and the salesperson's own registration history.
 * Ownership and permissions are enforced by the backend; this screen only
 * navigates.
 */

import { useCallback, useEffect, useState } from "react";
import { Platform, ScrollView, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import {
  NoxText,
  PrimaryButton,
  SecondaryButton,
  ErrorState,
  LoadingState,
} from "@/components";
import { useSessionStore } from "@/stores/sessionStore";
import { salespersonApi, type SalespersonStats } from "@/services/registrationsApi";
import { ApiError } from "@/services/api";
import { theme } from "@/utils/theme";

const { colors, spacing, radius } = theme;

function Field({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.field}>
      <NoxText variant="caption" color={colors.textMuted}>
        {label}
      </NoxText>
      <NoxText variant="body" color={colors.textPrimary}>
        {value}
      </NoxText>
    </View>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.stat}>
      <NoxText variant="h2" color={colors.accentBlue}>
        {value}
      </NoxText>
      <NoxText variant="caption" color={colors.textSecondary}>
        {label}
      </NoxText>
    </View>
  );
}

export default function SalespersonHome() {
  const router = useRouter();
  const { token, user, logout } = useSessionStore();

  const [stats, setStats] = useState<SalespersonStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token || !user) {
      router.replace("/login");
      return;
    }
    if (user.role !== "SALESPERSON") {
      router.replace("/");
    }
  }, [router, token, user]);

  const loadStats = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await salespersonApi.stats(token);
      setStats(res.stats);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        await logout();
        router.replace("/login");
        return;
      }
      setError(err instanceof Error ? err.message : "Unable to load your registrations.");
    } finally {
      setLoading(false);
    }
  }, [token, logout, router]);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  const handleLogout = async () => {
    await logout();
    router.replace("/login");
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <NoxText variant="h1">Salesperson</NoxText>
          <NoxText variant="small" color={colors.textSecondary}>
            {user?.name || user?.email || "Signed in"}
          </NoxText>
        </View>
        <SecondaryButton title="Sign out" onPress={handleLogout} />
      </View>

      {error ? (
        <ErrorState title="Could not load registrations" description={error} onRetry={loadStats} />
      ) : null}

      <View style={styles.card}>
        <NoxText variant="h3" style={styles.cardTitle}>
          Your account
        </NoxText>
        <Field label="SALESPERSON ID" value={user?.salespersonId || "Not assigned"} />
        <Field label="EMAIL" value={user?.email || "—"} />
        <Field label="SHOP / BRANCH" value={user?.shopName || "Not set"} />
        <Field
          label="STATUS"
          value={user?.status === "ACTIVE" ? "Active" : "Suspended"}
        />
      </View>

      <View style={styles.card}>
        <NoxText variant="h3" style={styles.cardTitle}>
          Your registrations
        </NoxText>
        {loading && !stats ? (
          <LoadingState message="Loading counters…" />
        ) : (
          <View style={styles.statGrid}>
            <Stat label="Total" value={stats?.total ?? 0} />
            <Stat label="Submitted" value={stats?.submitted ?? 0} />
            <Stat label="Waiting" value={stats?.waitingForActivation ?? 0} />
            <Stat label="Activated" value={stats?.activated ?? 0} />
          </View>
        )}
      </View>

      <View style={styles.actions}>
        <PrimaryButton
          title="Register a customer"
          onPress={() => router.push("/salesperson/register")}
        />
        <SecondaryButton
          title="Registration history"
          onPress={() => router.push("/salesperson/registrations")}
        />
      </View>

      <View style={styles.card}>
        <NoxText variant="h3" style={styles.cardTitle}>
          Activation
        </NoxText>
        <NoxText variant="small" color={colors.textSecondary}>
          New registrations are recorded as “Submitted”. SMS/OTP activation is
          introduced in the next phase; no SMS is sent and no device is marked
          active yet.
        </NoxText>
      </View>

      <SecondaryButton
        title="Open device protection"
        onPress={() => router.push("/dashboard")}
      />

      <NoxText variant="caption" color={colors.textMuted} style={styles.footer}>
        NOX Guard v1.0.0 · {Platform.OS}
      </NoxText>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: {
    padding: spacing.xl,
    paddingTop: Platform.OS === "android" ? 24 : 48,
    paddingBottom: spacing.xxxl,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    marginBottom: spacing.xl,
  },
  headerText: { flex: 1 },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.xl,
    marginBottom: spacing.xl,
  },
  cardTitle: { marginBottom: spacing.lg },
  field: { marginBottom: spacing.lg },
  statGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.md,
  },
  stat: {
    flexGrow: 1,
    minWidth: "44%",
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md,
    padding: spacing.lg,
  },
  actions: { gap: spacing.md, marginBottom: spacing.xl },
  footer: { marginTop: spacing.xl, textAlign: "center" },
});
