/**
 * Super Administrator experience (Phase 1 foundation).
 *
 * Real backend data only: account totals, recent audit events, and account
 * provisioning. No placeholder/fake statistics are shown.
 */

import { useCallback, useEffect, useState } from "react";
import {
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  Platform,
} from "react-native";
import { useRouter } from "expo-router";
import {
  NoxText,
  PrimaryButton,
  SecondaryButton,
  LoadingState,
  ErrorState,
} from "@/components";
import { useSessionStore } from "@/stores/sessionStore";
import { adminApi, type AuditLogEntry } from "@/services/adminApi";
import type { SessionUser } from "@/types/auth";
import { theme } from "@/utils/theme";

const { colors, spacing, radius, typography } = theme;

function errorMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  return "Something went wrong. Please try again.";
}

function formatDate(iso: string): string {
  return iso.replace("T", " ").slice(0, 16);
}

export default function AdminHome() {
  const router = useRouter();
  const { token, user, logout } = useSessionStore();

  const [users, setUsers] = useState<SessionUser[]>([]);
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [shopName, setShopName] = useState("");
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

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
    setLoading(true);
    setError(null);
    try {
      const [usersRes, logsRes] = await Promise.all([
        adminApi.listUsers(token),
        adminApi.auditLogs(token),
      ]);
      setUsers(usersRes.users);
      setLogs(logsRes.logs);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const handleCreate = async () => {
    if (!token) return;
    setCreating(true);
    setError(null);
    setNotice(null);
    try {
      await adminApi.createUser(token, {
        name: name.trim() || undefined,
        email: email.trim(),
        password,
        shopName: shopName.trim() || undefined,
        role: "SALESPERSON",
      });
      setNotice("Salesperson account created.");
      setName("");
      setEmail("");
      setPassword("");
      setShopName("");
      await refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCreating(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    router.replace("/login");
  };

  if (loading && users.length === 0) {
    return <LoadingState message="Loading platform accounts…" />;
  }

  const salespersons = users.filter((u) => u.role === "SALESPERSON");
  const customers = users.filter((u) => u.role === "CUSTOMER");
  const active = users.filter((u) => u.status === "ACTIVE");
  const suspended = users.filter((u) => u.status === "SUSPENDED");

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
    >
      <View style={styles.header}>
        <View>
          <NoxText variant="h1">Admin</NoxText>
          <NoxText variant="small" color={colors.textSecondary}>
            {user?.name || user?.email || "Super Administrator"}
          </NoxText>
        </View>
        <SecondaryButton title="Sign out" onPress={handleLogout} />
      </View>

      {error ? <ErrorState title="Request failed" description={error} onRetry={refresh} /> : null}

      <View style={styles.statGrid}>
        <Stat label="Salespersons" value={salespersons.length} />
        <Stat label="Customers" value={customers.length} />
        <Stat label="Active" value={active.length} />
        <Stat label="Suspended" value={suspended.length} />
      </View>

      <View style={styles.card}>
        <NoxText variant="h3" style={styles.cardTitle}>
          Create salesperson
        </NoxText>
        <NoxText variant="small" color={colors.textSecondary} style={styles.cardHint}>
          The backend issues a unique salesperson ID automatically.
        </NoxText>

        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="Display name"
          placeholderTextColor={colors.textMuted}
          style={styles.input}
        />
        <TextInput
          value={email}
          onChangeText={setEmail}
          placeholder="Email"
          autoCapitalize="none"
          keyboardType="email-address"
          placeholderTextColor={colors.textMuted}
          style={styles.input}
        />
        <TextInput
          value={shopName}
          onChangeText={setShopName}
          placeholder="Shop / branch (optional)"
          placeholderTextColor={colors.textMuted}
          style={styles.input}
        />
        <TextInput
          value={password}
          onChangeText={setPassword}
          placeholder="Temporary password (min 8 chars)"
          secureTextEntry
          placeholderTextColor={colors.textMuted}
          style={styles.input}
        />

        {notice ? (
          <NoxText variant="small" color={colors.success} style={styles.notice}>
            {notice}
          </NoxText>
        ) : null}

        <PrimaryButton
          title="Create salesperson"
          onPress={handleCreate}
          loading={creating}
          disabled={!email.trim() || password.length < 8}
        />
      </View>

      <View style={styles.card}>
        <NoxText variant="h3" style={styles.cardTitle}>
          Device activation control
        </NoxText>
        <NoxText variant="small" color={colors.textSecondary} style={styles.cardHint}>
          Set the approval delay, approve or reject registrations, issue and
          revoke activation IDs, and inspect SMS delivery results.
        </NoxText>
        <PrimaryButton
          title="Open activation control"
          onPress={() => router.push("/admin-activation")}
        />
      </View>

      <View style={styles.card}>
        <NoxText variant="h3" style={styles.cardTitle}>
          User management
        </NoxText>
        <NoxText variant="small" color={colors.textSecondary} style={styles.cardHint}>
          Create accounts, list and paginate users, view status, and reset credentials.
        </NoxText>
        <PrimaryButton
          title="Open user management"
          onPress={() => router.push("/admin-users")}
        />
      </View>

      <View style={styles.card}>
        <NoxText variant="h3" style={styles.cardTitle}>
          Platform reports
        </NoxText>
        <NoxText variant="small" color={colors.textSecondary} style={styles.cardHint}>
          Live backend figures for accounts, registrations, activations, SMS
          deliveries, and audit events over an optional date range.
        </NoxText>
        <PrimaryButton
          title="Open reports"
          onPress={() => router.push("/admin-reports")}
        />
      </View>

      <View style={styles.card}>
        <NoxText variant="h3" style={styles.cardTitle}>
          Audit log
        </NoxText>
        <NoxText variant="small" color={colors.textSecondary} style={styles.cardHint}>
          Paginated, append-only accountability trail with redacted sensitive fields.
        </NoxText>
        <PrimaryButton
          title="Open audit log"
          onPress={() => router.push("/admin-audit")}
        />
      </View>

      <View style={styles.card}>
        <NoxText variant="h3" style={styles.cardTitle}>
          Recent audit activity
        </NoxText>
        {logs.length === 0 ? (
          <NoxText variant="small" color={colors.textSecondary}>
            No audit events yet.
          </NoxText>
        ) : (
          logs.slice(0, 8).map((log) => (
            <View key={log.id} style={styles.logRow}>
              <NoxText variant="small" color={colors.textPrimary}>
                {log.action}
              </NoxText>
              <NoxText variant="caption" color={colors.textMuted}>
                {log.actorRole || "system"} · {log.result} · {formatDate(log.createdAt)}
              </NoxText>
            </View>
          ))
        )}
      </View>
    </ScrollView>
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
  },
  statGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.md,
    marginBottom: spacing.xl,
  },
  stat: {
    flexGrow: 1,
    minWidth: "44%",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.lg,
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
  notice: { marginBottom: spacing.md },
  logRow: {
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
});
