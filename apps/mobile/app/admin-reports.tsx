/**
 * Platform reports (Phase 5).
 *
 * All figures come from live backend queries — never hardcoded or faked. The
 * report covers accounts, registrations, activations, SMS deliveries, and audit
 * events over an optional date range.
 */

import { useCallback, useEffect, useState } from "react";
import {
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import {
  ErrorState,
  LoadingState,
  NoxText,
  PrimaryButton,
  SecondaryButton,
} from "@/components";
import { useSessionStore } from "@/stores/sessionStore";
import { adminApi } from "@/services/adminApi";
import { type PlatformReport } from "@nox-guard/shared";
import { theme } from "@/utils/theme";

const { colors, spacing, radius, typography } = theme;

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return iso.replace("T", " ").slice(0, 16);
}

function statCard(
  label: string,
  value: string | number,
  color: string
) {
  return (
    <View style={styles.stat}>
      <NoxText variant="h2" color={color}>
        {value}
      </NoxText>
      <NoxText variant="caption" color={colors.textSecondary}>
        {label}
      </NoxText>
    </View>
  );
}

function BreakdownRow({ label, count }: { label: string; count: number }) {
  return (
    <View style={styles.breakdownRow}>
      <NoxText variant="small" color={colors.textSecondary}>
        {label}
      </NoxText>
      <NoxText variant="small" color={colors.textPrimary} style={styles.breakdownValue}>
        {count}
      </NoxText>
    </View>
  );
}

export default function AdminReportsScreen() {
  const router = useRouter();
  const { token, user, logout } = useSessionStore();

  const [report, setReport] = useState<PlatformReport | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token || !user) {
      router.replace("/login");
      return;
    }
    if (user.role !== "SUPER_ADMIN") {
      router.replace("/");
    }
  }, [router, token, user]);

  const refresh = useCallback(async () => {
    if (!token) return;
    try {
      const result = await adminApi.platformReport(token, {
        from: from || undefined,
        to: to || undefined,
      });
      setReport(result.report);
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load report."
      );
    } finally {
      setLoading(false);
    }
  }, [token, from, to]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const handleGenerate = () => {
    void refresh();
  };

  const handleLogout = async () => {
    await logout();
    router.replace("/login");
  };

  if (loading && !report) {
    return <LoadingState message="Generating report…" />;
  }

  if (error && !report) {
    return (
      <View style={styles.screen}>
        <ErrorState
          title="Unable to load report"
          description={error}
          onRetry={handleGenerate}
        />
      </View>
    );
  }

  const r = report!;
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <View>
          <NoxText variant="h1">Platform report</NoxText>
          <NoxText variant="small" color={colors.textSecondary}>
            Real backend data — nothing is estimated or faked.
          </NoxText>
        </View>
        <SecondaryButton title="Sign out" onPress={handleLogout} />
      </View>

      {error ? (
        <View style={[styles.banner, { borderColor: colors.error }]}>
          <NoxText variant="small" color={colors.error}>
            {error}
          </NoxText>
        </View>
      ) : null}

      <View style={styles.card}>
        <NoxText variant="h3" style={styles.cardTitle}>
          Date range
        </NoxText>
        <NoxText variant="small" color={colors.textSecondary} style={styles.cardHint}>
          Leave both empty for all-time figures.
        </NoxText>
        <TextInput
          value={from}
          onChangeText={setFrom}
          placeholder="From (YYYY-MM-DD)"
          placeholderTextColor={colors.textMuted}
          style={styles.input}
        />
        <TextInput
          value={to}
          onChangeText={setTo}
          placeholder="To (YYYY-MM-DD)"
          placeholderTextColor={colors.textMuted}
          style={styles.input}
        />
        <PrimaryButton title="Generate report" onPress={handleGenerate} />
        <NoxText variant="caption" color={colors.textMuted} style={styles.note}>
          Generated {formatDate(r.generatedAt)} ·{" "}
          {r.dateRange.from || "all"} → {r.dateRange.to || "all"}
        </NoxText>
      </View>

      <View style={styles.sectionHeader}>
        <NoxText variant="h2">Accounts</NoxText>
      </View>
      <View style={styles.statGrid}>
        {statCard("Total", r.accounts.total, colors.accentBlue)}
        {statCard("Active", r.accounts.byStatus.ACTIVE ?? 0, colors.success)}
        {statCard("Suspended", r.accounts.byStatus.SUSPENDED ?? 0, colors.error)}
        {statCard("Created in range", r.accounts.createdInRange, colors.textSecondary)}
      </View>
      <View style={styles.card}>
        {Object.entries(r.accounts.byRole).map(([role, count]) => (
          <BreakdownRow key={role} label={role} count={count} />
        ))}
      </View>

      <View style={styles.sectionHeader}>
        <NoxText variant="h2">Registrations</NoxText>
      </View>
      <View style={styles.statGrid}>
        {statCard("Total", r.registrations.total, colors.accentBlue)}
        {statCard("Activated", r.registrations.byStatus.ACTIVATED ?? 0, colors.success)}
        {statCard("Created in range", r.registrations.createdInRange, colors.textSecondary)}
        {statCard("Activated in range", r.registrations.activatedInRange, colors.success)}
      </View>
      <View style={styles.card}>
        {Object.entries(r.registrations.byStatus).map(([status, count]) => (
          <BreakdownRow key={status} label={status} count={count} />
        ))}
      </View>

      <View style={styles.sectionHeader}>
        <NoxText variant="h2">Activations</NoxText>
      </View>
      <View style={styles.statGrid}>
        {statCard("Total", r.activations.total, colors.accentBlue)}
        {statCard("Consumed", r.activations.byStatus.CONSUMED ?? 0, colors.success)}
        {statCard("Revoked", r.activations.byStatus.REVOKED ?? 0, colors.error)}
        {statCard("Consumed in range", r.activations.consumedInRange, colors.textSecondary)}
      </View>
      <View style={styles.card}>
        {Object.entries(r.activations.byStatus).map(([status, count]) => (
          <BreakdownRow key={status} label={status} count={count} />
        ))}
      </View>

      <View style={styles.sectionHeader}>
        <NoxText variant="h2">SMS deliveries</NoxText>
      </View>
      <View style={styles.statGrid}>
        {statCard("Total", r.smsDeliveries.total, colors.accentBlue)}
        {statCard("Accepted", r.smsDeliveries.byStatus.ACCEPTED ?? 0, colors.success)}
        {statCard("Failed", r.smsDeliveries.byStatus.FAILED ?? 0, colors.error)}
        {statCard("Accepted in range", r.smsDeliveries.acceptedInRange, colors.textSecondary)}
      </View>
      <View style={styles.card}>
        {Object.entries(r.smsDeliveries.byStatus).map(([status, count]) => (
          <BreakdownRow key={status} label={status} count={count} />
        ))}
      </View>

      <View style={styles.sectionHeader}>
        <NoxText variant="h2">Audit events</NoxText>
      </View>
      <View style={styles.statGrid}>
        {statCard("Total", r.audit.total, colors.accentBlue)}
        {statCard("In range", r.audit.inRange, colors.textSecondary)}
        {statCard("Failures", r.audit.byResult.failure ?? 0, colors.error)}
      </View>
      <View style={styles.card}>
        {Object.entries(r.audit.byAction).map(([action, count]) => (
          <BreakdownRow key={action} label={action} count={count} />
        ))}
      </View>

      <NoxText variant="caption" color={colors.textMuted} style={styles.footer}>
        NOX Guard platform report · backend-sourced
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
    marginBottom: spacing.xl,
    gap: spacing.md,
  },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.xl,
    marginBottom: spacing.xl,
  },
  cardTitle: { marginBottom: spacing.xs },
  cardHint: { marginBottom: spacing.lg },
  input: {
    backgroundColor: colors.surfaceInput,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    color: colors.textPrimary,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    fontSize: typography.body.fontSize,
    marginBottom: spacing.md,
  },
  note: { marginTop: spacing.sm },
  sectionHeader: {
    marginBottom: spacing.md,
  },
  statGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.md,
    marginBottom: spacing.lg,
  },
  stat: {
    flexGrow: 1,
    minWidth: "22%",
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  breakdownRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  breakdownValue: { flex: 1, textAlign: "right" },
  banner: {
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.lg,
    backgroundColor: colors.surfaceElevated,
  },
  footer: { marginTop: spacing.xl, textAlign: "center" },
});
