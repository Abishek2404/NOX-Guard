/**
 * Salesperson — registration history (Phase 2).
 *
 * Search and status filtering happen on the backend; results are scoped to the
 * signed-in salesperson by the API.
 */

import { useCallback, useEffect, useState } from "react";
import {
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import {
  NoxText,
  PrimaryButton,
  SecondaryButton,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components";
import { useSessionStore } from "@/stores/sessionStore";
import { salespersonApi } from "@/services/registrationsApi";
import { ApiError } from "@/services/api";
import {
  REGISTRATION_STATUS_LABELS,
  type CustomerRegistration,
  type RegistrationStatus,
} from "@nox-guard/shared";
import { theme } from "@/utils/theme";

const { colors, spacing, radius, typography } = theme;

const FILTERS: Array<{ label: string; value?: RegistrationStatus }> = [
  { label: "All" },
  { label: "Submitted", value: "SUBMITTED" },
  { label: "Activated", value: "ACTIVATED" },
  { label: "Rejected", value: "REJECTED" },
];

function statusColor(status: RegistrationStatus): string {
  switch (status) {
    case "ACTIVATED":
      return colors.success;
    case "REJECTED":
    case "EXPIRED":
    case "REVOKED":
      return colors.error;
    case "WAITING_FOR_ACTIVATION":
    case "SMS_SENT":
      return colors.warning;
    case "SUBMITTED":
    case "UNDER_REVIEW":
    default:
      return colors.info;
  }
}

function formatDate(iso: string): string {
  return iso.replace("T", " ").slice(0, 16);
}

export default function RegistrationHistory() {
  const router = useRouter();
  const { token, user, logout } = useSessionStore();

  const [registrations, setRegistrations] = useState<CustomerRegistration[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<RegistrationStatus | undefined>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token || !user) {
      router.replace("/login");
      return;
    }
    if (user.role !== "SALESPERSON") router.replace("/");
  }, [router, token, user]);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await salespersonApi.list(token, {
        search: search.trim() || undefined,
        status,
        limit: 50,
      });
      setRegistrations(res.registrations);
      setTotal(res.total);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        await logout();
        router.replace("/login");
        return;
      }
      setError(err instanceof Error ? err.message : "Unable to load registrations.");
    } finally {
      setLoading(false);
    }
  }, [token, search, status, logout, router]);

  useEffect(() => {
    const handle = setTimeout(load, 250);
    return () => clearTimeout(handle);
  }, [load]);

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.header}>
        <View style={styles.headerText}>
          <NoxText variant="h1">Registrations</NoxText>
          <NoxText variant="small" color={colors.textSecondary}>
            {total} record{total === 1 ? "" : "s"} · your own records only
          </NoxText>
        </View>
        <SecondaryButton title="Back" onPress={() => router.back()} />
      </View>

      <TextInput
        value={search}
        onChangeText={setSearch}
        placeholder="Search name, phone, reference, model…"
        placeholderTextColor={colors.textMuted}
        autoCapitalize="none"
        autoCorrect={false}
        style={styles.search}
      />

      <View style={styles.chips}>
        {FILTERS.map((filter) => {
          const active = status === filter.value;
          return (
            <TouchableOpacity
              key={filter.label}
              onPress={() => setStatus(filter.value)}
              style={[styles.chip, active && styles.chipActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <NoxText
                variant="small"
                color={active ? colors.textOnAccent : colors.textSecondary}
              >
                {filter.label}
              </NoxText>
            </TouchableOpacity>
          );
        })}
      </View>

      {error ? (
        <ErrorState title="Could not load registrations" description={error} onRetry={load} />
      ) : loading && registrations.length === 0 ? (
        <LoadingState message="Loading registrations…" />
      ) : registrations.length === 0 ? (
        <EmptyState
          title="No registrations yet"
          description="Registrations you create for customers will appear here."
          action={{
            label: "Register a customer",
            onPress: () => router.push("/salesperson/register"),
          }}
        />
      ) : (
        <View style={styles.list}>
          {registrations.map((registration) => (
            <TouchableOpacity
              key={registration.id}
              style={styles.card}
              onPress={() => router.push(`/salesperson/registrations/${registration.id}`)}
              accessibilityRole="button"
            >
              <View style={styles.cardHeader}>
                <NoxText variant="bodyMedium">{registration.customerName}</NoxText>
                <View
                  style={[
                    styles.badge,
                    { borderColor: statusColor(registration.status) },
                  ]}
                >
                  <NoxText
                    variant="caption"
                    color={statusColor(registration.status)}
                  >
                    {REGISTRATION_STATUS_LABELS[registration.status]}
                  </NoxText>
                </View>
              </View>
              <NoxText variant="small" color={colors.textSecondary}>
                {registration.deviceManufacturer} {registration.deviceModel} ·{" "}
                {registration.identifierType} ••••{registration.identifierLast4}
              </NoxText>
              <NoxText variant="caption" color={colors.textMuted}>
                {registration.reference} · {formatDate(registration.createdAt)}
              </NoxText>
            </TouchableOpacity>
          ))}
        </View>
      )}

      <PrimaryButton
        title="Register a customer"
        onPress={() => router.push("/salesperson/register")}
        style={styles.addButton}
      />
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
    marginBottom: spacing.lg,
  },
  headerText: { flex: 1 },
  search: {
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
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  chip: {
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceInput,
  },
  chipActive: {
    backgroundColor: colors.accentPurple,
    borderColor: colors.accentPurple,
  },
  list: { gap: spacing.md },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.xs,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  badge: {
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  addButton: { marginTop: spacing.xl },
});
