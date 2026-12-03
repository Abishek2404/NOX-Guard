/**
 * Super-admin user management (Phase 5).
 *
 * Create accounts, list/search/paginate users, view account status, and reset
 * credentials. Password hashes and other secrets are never exposed by the
 * backend or shown on this screen. Account suspension/reactivation is handled
 * via the backend PATCH /users/:id/status; this screen focuses on listing,
 * creating, and credential reset, which cover the core admin workflow.
 */

import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  ViewStyle,
} from "react-native";
import { useRouter } from "expo-router";
import {
  LoadingState,
  NoxText,
  PrimaryButton,
  SecondaryButton,
} from "@/components";
import { useSessionStore } from "@/stores/sessionStore";
import { adminApi } from "@/services/adminApi";
import { ROLE_LABELS } from "@/types/auth";
import { theme } from "@/utils/theme";

const { colors, spacing, radius, typography } = theme;

function formatDate(iso: string): string {
  return iso.replace("T", " ").slice(0, 16);
}

function roleBadge(role: string): string {
  switch (role) {
    case "SUPER_ADMIN":
      return "SUPER ADMIN";
    case "SALESPERSON":
      return "SALESPERSON";
    case "CUSTOMER":
      return "CUSTOMER";
    default:
      return role;
  }
}

export default function AdminUsersScreen() {
  const router = useRouter();
  const { token, user, logout } = useSessionStore();

  const [users, setUsers] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit] = useState(20);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Create form state
  const [createName, setCreateName] = useState("");
  const [createEmail, setCreateEmail] = useState("");
  const [createPassword, setCreatePassword] = useState("");
  const [createRole, setCreateRole] = useState<"SUPER_ADMIN" | "SALESPERSON" | "CUSTOMER">("SALESPERSON");
  const [createShopName, setCreateShopName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createNotice, setCreateNotice] = useState<string | null>(null);

  // Modal state
  const [selectedUser, setSelectedUser] = useState<any | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [resetReason, setResetReason] = useState("");
  const [modalNotice, setModalNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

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
      const result = await adminApi.listUsers(token, {
        page,
        limit,
      });
      setUsers(result.users);
      setTotal(result.total);
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load accounts."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token, page, limit]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    void refresh();
  }, [refresh]);

  const handleCreate = async () => {
    if (!token || creating) return;
    if (!createEmail.trim() || createPassword.length < 8) {
      setCreateNotice("Enter a valid email and password (min 8 chars).");
      return;
    }
    setCreating(true);
    setCreateNotice(null);
    setError(null);
    try {
      await adminApi.createUser(token, {
        name: createName.trim() || undefined,
        email: createEmail.trim(),
        password: createPassword,
        role: createRole,
        shopName: createShopName.trim() || undefined,
      });
      setCreateNotice("Account created.");
      setCreateName("");
      setCreateEmail("");
      setCreatePassword("");
      setCreateShopName("");
      await refresh();
    } catch (err) {
      setCreateNotice(
        err instanceof Error ? err.message : "Unable to create account."
      );
    } finally {
      setCreating(false);
    }
  };

  const openUser = (userItem: any) => {
    setSelectedUser(userItem);
    setResetPassword("");
    setResetReason("");
    setModalNotice(null);
  };

  const closeUser = () => {
    setSelectedUser(null);
  };

  const handleResetPassword = async () => {
    if (!token || !selectedUser || submitting) return;
    if (resetPassword.length < 8) {
      setModalNotice("Password must be at least 8 characters.");
      return;
    }
    if (!resetReason.trim()) {
      setModalNotice("A reason is required.");
      return;
    }
    setSubmitting(true);
    setModalNotice(null);
    try {
      await adminApi.resetPassword(token, selectedUser.id, {
        password: resetPassword,
        reason: resetReason.trim(),
      });
      setModalNotice("Password reset. The user must sign in with the new password.");
      setResetPassword("");
      setResetReason("");
      await refresh();
      setTimeout(() => closeUser(), 1500);
    } catch (err) {
      setModalNotice(
        err instanceof Error ? err.message : "Unable to reset password."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    router.replace("/login");
  };

  const renderRoleChip = (r: "SUPER_ADMIN" | "SALESPERSON" | "CUSTOMER") => {
    const chipStyle: ViewStyle = createRole === r
      ? { ...styles.roleChip, ...styles.roleChipSelected }
      : styles.roleChip;
    return (
      <SecondaryButton
        key={r}
        title={roleBadge(r)}
        onPress={() => setCreateRole(r)}
        disabled={creating}
        style={chipStyle}
      />
    );
  };

  const pageCount = Math.max(1, Math.ceil(total / limit));

  if (loading && users.length === 0) {
    return <LoadingState message="Loading platform accounts…" />;
  }

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView style={styles.content} contentContainerStyle={styles.container}>
        <View style={styles.header}>
          <View>
            <NoxText variant="h1">User management</NoxText>
            <NoxText variant="small" color={colors.textSecondary}>
              Platform accounts · super-admin only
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

        <View style={styles.statGrid}>
          <View style={styles.stat}>
            <NoxText variant="h2" color={colors.accentBlue}>
              {total}
            </NoxText>
            <NoxText variant="caption" color={colors.textSecondary}>
              Total accounts
            </NoxText>
          </View>
          <View style={styles.stat}>
            <NoxText variant="h2" color={colors.success}>
              {users.filter((u) => u.status === "ACTIVE").length}
            </NoxText>
            <NoxText variant="caption" color={colors.textSecondary}>
              Active
            </NoxText>
          </View>
          <View style={styles.stat}>
            <NoxText variant="h2" color={colors.error}>
              {users.filter((u) => u.status === "SUSPENDED").length}
            </NoxText>
            <NoxText variant="caption" color={colors.textSecondary}>
              Suspended
            </NoxText>
          </View>
        </View>

        <View style={styles.card}>
          <NoxText variant="h3" style={styles.cardTitle}>
            Create account
          </NoxText>
          <NoxText variant="small" color={colors.textSecondary} style={styles.cardHint}>
            The backend enforces password strength and audits the creation.
          </NoxText>

          <TextInput
            value={createName}
            onChangeText={setCreateName}
            placeholder="Display name"
            placeholderTextColor={colors.textMuted}
            style={styles.input}
          />
          <TextInput
            value={createEmail}
            onChangeText={setCreateEmail}
            placeholder="Email"
            autoCapitalize="none"
            keyboardType="email-address"
            placeholderTextColor={colors.textMuted}
            style={styles.input}
          />
          <TextInput
            value={createShopName}
            onChangeText={setCreateShopName}
            placeholder="Shop / branch (optional)"
            placeholderTextColor={colors.textMuted}
            style={styles.input}
          />
          <TextInput
            value={createPassword}
            onChangeText={setCreatePassword}
            placeholder="Temporary password (min 8 chars)"
            secureTextEntry
            placeholderTextColor={colors.textMuted}
            style={styles.input}
          />

          <NoxText variant="caption" color={colors.textMuted} style={styles.label}>
            ROLE
          </NoxText>
          <View style={styles.roleRow}>
            {(["SUPER_ADMIN", "SALESPERSON", "CUSTOMER"] as const).map(
              renderRoleChip
            )}
          </View>

          {createNotice ? (
            <NoxText variant="small" color={colors.success} style={styles.notice}>
              {createNotice}
            </NoxText>
          ) : null}

          <PrimaryButton
            title="Create account"
            onPress={handleCreate}
            loading={creating}
            disabled={!createEmail.trim() || createPassword.length < 8}
          />
        </View>

        <View style={styles.sectionHeader}>
          <NoxText variant="h2">Accounts ({total})</NoxText>
          <View style={styles.pagination}>
            <SecondaryButton
              title="Prev"
              onPress={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1 || refreshing}
            />
            <NoxText variant="caption" color={colors.textMuted}>
              Page {page} of {pageCount}
            </NoxText>
            <SecondaryButton
              title="Next"
              onPress={() => setPage((p) => Math.min(pageCount, p + 1))}
              disabled={page >= pageCount || refreshing}
            />
          </View>
        </View>

        {users.length === 0 ? (
          <View style={styles.card}>
            <NoxText variant="small" color={colors.textSecondary}>
              No accounts found.
            </NoxText>
          </View>
        ) : (
          users.map((u) => (
            <View key={u.id} style={styles.userRow}>
              <View style={styles.userInfo}>
                <NoxText variant="bodyMedium">
                  {u.name || u.email}
                </NoxText>
                <NoxText variant="caption" color={colors.textSecondary}>
                  {u.email}
                </NoxText>
                <NoxText variant="caption" color={colors.textMuted}>
                  {roleBadge(u.role)} ·{" "}
                  {u.status === "ACTIVE" ? "Active" : "Suspended"}
                  {u.salespersonId ? ` · ${u.salespersonId}` : ""}
                </NoxText>
              </View>
              <View style={styles.userActions}>
                <SecondaryButton
                  title="Manage"
                  onPress={() => openUser(u)}
                  style={styles.manageButton}
                />
              </View>
            </View>
          ))
        )}

        <NoxText variant="caption" color={colors.textMuted} style={styles.footer}>
          Showing page {page} of {pageCount} · {total} account
          {total === 1 ? "" : "s"}
        </NoxText>
      </ScrollView>

      {selectedUser ? (
        <View style={styles.modalOverlay}>
          <View style={styles.modal}>
            <View style={styles.modalHeader}>
              <NoxText variant="h2">
                {selectedUser.name || selectedUser.email}
              </NoxText>
              <SecondaryButton title="Close" onPress={closeUser} />
            </View>
            <View style={styles.modalBody}>
              <View style={styles.detailRow}>
                <NoxText variant="caption" color={colors.textMuted}>
                  EMAIL
                </NoxText>
                <NoxText variant="small" color={colors.textSecondary}>
                  {selectedUser.email}
                </NoxText>
              </View>
              <View style={styles.detailRow}>
                <NoxText variant="caption" color={colors.textMuted}>
                  ROLE
                </NoxText>
                <NoxText variant="small" color={colors.textSecondary}>
                  {ROLE_LABELS[
                    selectedUser.role as keyof typeof ROLE_LABELS
                  ]}
                </NoxText>
              </View>
              <View style={styles.detailRow}>
                <NoxText variant="caption" color={colors.textMuted}>
                  STATUS
                </NoxText>
                <NoxText
                  variant="small"
                  color={
                    selectedUser.status === "ACTIVE"
                      ? colors.success
                      : colors.error
                  }
                >
                  {selectedUser.status === "ACTIVE" ? "Active" : "Suspended"}
                </NoxText>
              </View>
              {selectedUser.salespersonId ? (
                <View style={styles.detailRow}>
                  <NoxText variant="caption" color={colors.textMuted}>
                    SALESPERSON ID
                  </NoxText>
                  <NoxText variant="small" color={colors.textSecondary}>
                    {selectedUser.salespersonId}
                  </NoxText>
                </View>
              ) : null}

              <NoxText variant="caption" color={colors.textMuted} style={styles.label}>
                RESET PASSWORD
              </NoxText>
              <TextInput
                value={resetPassword}
                onChangeText={setResetPassword}
                placeholder="New password (min 8 chars)"
                secureTextEntry
                placeholderTextColor={colors.textMuted}
                style={styles.input}
              />
              <TextInput
                value={resetReason}
                onChangeText={setResetReason}
                placeholder="Reason for reset"
                placeholderTextColor={colors.textMuted}
                style={styles.input}
              />
              {modalNotice ? (
                <NoxText variant="small" color={colors.error} style={styles.notice}>
                  {modalNotice}
                </NoxText>
              ) : null}

              <View style={styles.modalActions}>
                <SecondaryButton
                  title="Cancel"
                  onPress={closeUser}
                  disabled={submitting}
                />
                <PrimaryButton
                  title="Reset password"
                  onPress={handleResetPassword}
                  loading={submitting}
                  disabled={
                    !resetPassword ||
                    resetPassword.length < 8 ||
                    !resetReason.trim() ||
                    submitting
                  }
                />
              </View>
            </View>
          </View>
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: {
    padding: spacing.xl,
    paddingTop: Platform.OS === "android" ? 24 : 48,
    paddingBottom: spacing.xxxl,
  },
  container: {
    paddingBottom: 0,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.xl,
    gap: spacing.md,
  },
  statGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.md,
    marginBottom: spacing.xl,
  },
  stat: {
    flexGrow: 1,
    minWidth: "30%",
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
  label: { marginBottom: spacing.xs, letterSpacing: 0.5 },
  roleRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  roleChip: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  roleChipSelected: {
    backgroundColor: colors.accentPurple,
    borderColor: colors.accentPurple,
  },
  notice: { marginBottom: spacing.md },
  sectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: spacing.md,
  },
  pagination: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  userRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  userInfo: { flex: 1, gap: spacing.xs },
  userActions: { alignItems: "flex-end" },
  manageButton: { minHeight: 40, paddingVertical: 6, paddingHorizontal: spacing.md },
  footer: { marginTop: spacing.xl, textAlign: "center" },
  banner: {
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.lg,
    backgroundColor: colors.surfaceElevated,
  },
  modalOverlay: {
    position: "absolute",
    inset: 0,
    backgroundColor: "rgba(0,0,0,0.55)",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 100,
  },
  modal: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    width: "90%",
    maxWidth: 420,
    maxHeight: "85%",
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.md,
  },
  modalBody: {
    maxHeight: "60%",
  },
  detailRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  modalActions: {
    flexDirection: "row",
    gap: spacing.md,
    marginTop: spacing.lg,
  },
});
