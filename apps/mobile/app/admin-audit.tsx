/**
 * Audit log viewer (Phase 5).
 *
 * Paginated, filterable append-only audit trail. Sensitive fields in log
 * metadata are redacted by the backend before the response is sent. No
 * edit/delete endpoints exist — logs are append-only.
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
import { type AuditLogListResponse } from "@nox-guard/shared";
import { theme } from "@/utils/theme";

const { colors, spacing, radius, typography } = theme;

function formatDate(iso: string): string {
  return iso.replace("T", " ").slice(0, 16);
}

export default function AdminAuditScreen() {
  const router = useRouter();
  const { token, user, logout } = useSessionStore();

  const [logs, setLogs] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit] = useState(50);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filter state (date range only; action/actor/result filters are accepted by
  // the backend but kept simple here for the initial release).
  const [filterFrom, setFilterFrom] = useState("");
  const [filterTo, setFilterTo] = useState("");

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
      const result = await adminApi.auditLogsWithFilters(token, {
        page,
        limit,
        action: undefined,
        actor: undefined,
        from: filterFrom || undefined,
        to: filterTo || undefined,
        result: undefined,
      });
      setLogs(result.logs);
      setTotal(result.total);
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load audit log."
      );
    } finally {
      setLoading(false);
    }
  }, [token, page, limit, filterFrom, filterTo]);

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

  const pageCount = Math.max(1, Math.ceil(total / limit));

  if (loading && logs.length === 0) {
    return <LoadingState message="Loading audit log…" />;
  }

  if (error && logs.length === 0) {
    return (
      <View style={styles.screen}>
        <ErrorState
          title="Unable to load audit log"
          description={error}
          onRetry={handleGenerate}
        />
      </View>
    );
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <View>
          <NoxText variant="h1">Audit log</NoxText>
          <NoxText variant="small" color={colors.textSecondary}>
            Append-only accountability trail · super-admin only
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
          Filter by date
        </NoxText>
        <TextInput
          value={filterFrom}
          onChangeText={setFilterFrom}
          placeholder="From (YYYY-MM-DD)"
          placeholderTextColor={colors.textMuted}
          style={styles.input}
        />
        <TextInput
          value={filterTo}
          onChangeText={setFilterTo}
          placeholder="To (YYYY-MM-DD)"
          placeholderTextColor={colors.textMuted}
          style={styles.input}
        />
        <PrimaryButton title="Apply filter" onPress={handleGenerate} />
        <NoxText variant="caption" color={colors.textMuted} style={styles.note}>
          Sensitive fields in log metadata are redacted by the backend.
        </NoxText>
      </View>

      <View style={styles.statGrid}>
        <View style={styles.stat}>
          <NoxText variant="h2" color={colors.accentBlue}>
            {total}
          </NoxText>
          <NoxText variant="caption" color={colors.textSecondary}>
            Total entries
          </NoxText>
        </View>
        <View style={styles.stat}>
          <NoxText variant="h2" color={colors.textSecondary}>
            {page} of {pageCount}
          </NoxText>
          <NoxText variant="caption" color={colors.textSecondary}>
            Page
          </NoxText>
        </View>
      </View>

      {logs.length === 0 ? (
        <View style={styles.card}>
          <NoxText variant="small" color={colors.textSecondary}>
            No audit entries found.
          </NoxText>
        </View>
      ) : (
        logs.map((log) => (
          <View key={log.id} style={styles.logRow}>
            <View style={styles.logInfo}>
              <NoxText variant="bodyMedium">{log.action}</NoxText>
              <NoxText variant="caption" color={colors.textSecondary}>
                {log.actorRole || "system"} · {log.result}
                {log.actorEmail ? ` · ${log.actorEmail}` : ""}
              </NoxText>
              <NoxText variant="caption" color={colors.textMuted}>
                {formatDate(log.createdAt)}
                {log.targetType ? ` · ${log.targetType}` : ""}
                {log.targetId ? ` · ${log.targetId}` : ""}
              </NoxText>
            </View>
            <View style={styles.logActions}>
              <SecondaryButton title="Details" onPress={() => {}} />
            </View>
          </View>
        ))
      )}

      <View style={styles.pagination}>
        <SecondaryButton
          title="Prev"
          onPress={() => setPage((p) => Math.max(1, p - 1))}
          disabled={page <= 1}
        />
        <NoxText variant="caption" color={colors.textMuted}>
          Page {page} of {pageCount}
        </NoxText>
        <SecondaryButton
          title="Next"
          onPress={() => setPage((p) => Math.min(pageCount, p + 1))}
          disabled={page >= pageCount}
        />
      </View>

      <NoxText variant="caption" color={colors.textMuted} style={styles.footer}>
        Logs are append-only — no edit or delete endpoints exist.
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
  statGrid: {
    flexDirection: "row",
    gap: spacing.md,
    marginBottom: spacing.lg,
  },
  stat: {
    flex: 1,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  logRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  logInfo: { flex: 1, gap: spacing.xs },
  logActions: { alignItems: "flex-end" },
  pagination: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.lg,
  },
  banner: {
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.lg,
    backgroundColor: colors.surfaceElevated,
  },
  footer: { marginTop: spacing.xl, textAlign: "center" },
});
