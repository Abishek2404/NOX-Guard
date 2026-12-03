/**
 * Salesperson — registration detail (Phase 2).
 *
 * Read-only view of a registration the signed-in salesperson created. The
 * backend returns 404 for records owned by another salesperson, so this screen
 * cannot be used to inspect someone else's customers.
 */

import { useCallback, useEffect, useState } from "react";
import { Platform, ScrollView, StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import {
  NoxText,
  SecondaryButton,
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

const { colors, spacing, radius } = theme;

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
    default:
      return colors.info;
  }
}

function formatDate(iso: string): string {
  return iso.replace("T", " ").slice(0, 16);
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.field}>
      <NoxText variant="caption" color={colors.textMuted} style={styles.label}>
        {label}
      </NoxText>
      <NoxText variant="body" color={colors.textPrimary}>
        {value}
      </NoxText>
    </View>
  );
}

export default function RegistrationDetail() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { token, user, logout } = useSessionStore();

  const [registration, setRegistration] = useState<CustomerRegistration | null>(null);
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
    if (!token || !id) return;
    setLoading(true);
    setError(null);
    try {
      const res = await salespersonApi.get(token, String(id));
      setRegistration(res.registration);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        await logout();
        router.replace("/login");
        return;
      }
      if (err instanceof ApiError && err.status === 404) {
        setError("This registration was not found in your records.");
        return;
      }
      setError(err instanceof Error ? err.message : "Unable to load this registration.");
    } finally {
      setLoading(false);
    }
  }, [token, id, logout, router]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <NoxText variant="h1">Registration</NoxText>
          <NoxText variant="small" color={colors.textSecondary}>
            {registration ? registration.reference : "Loading…"}
          </NoxText>
        </View>
        <SecondaryButton title="Back" onPress={() => router.back()} />
      </View>

      {error ? (
        <ErrorState title="Registration unavailable" description={error} onRetry={load} />
      ) : loading ? (
        <LoadingState message="Loading registration…" />
      ) : registration ? (
        <>
          <View style={styles.card}>
            <View style={styles.statusRow}>
              <NoxText variant="h3">Status</NoxText>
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
              SMS/OTP activation is not part of this phase. No SMS has been sent
              and this device is not yet marked active.
            </NoxText>
          </View>

          <View style={styles.card}>
            <NoxText variant="h3" style={styles.cardTitle}>
              Customer
            </NoxText>
            <Field label="NAME" value={registration.customerName} />
            <Field label="PHONE" value={registration.customerPhone} />
            <Field label="EMAIL" value={registration.customerEmail || "Not provided"} />
            <Field
              label="ADDRESS"
              value={registration.customerAddress || "Not provided"}
            />
          </View>

          <View style={styles.card}>
            <NoxText variant="h3" style={styles.cardTitle}>
              Device
            </NoxText>
            <Field
              label="MANUFACTURER"
              value={registration.deviceManufacturer}
            />
            <Field label="MODEL" value={registration.deviceModel} />
            <Field
              label="ANDROID VERSION"
              value={registration.deviceOsVersion || "Not recorded"}
            />
            <Field
              label={registration.identifierType === "IMEI" ? "IMEI" : "SERIAL NUMBER"}
              value={
                registration.identifierType === "IMEI"
                  ? `•••• •••• •••• ${registration.identifierLast4}`
                  : `••••${registration.identifierLast4}`
              }
            />
            <NoxText variant="caption" color={colors.textMuted}>
              Only the last four characters are stored for display; the full
              number is kept as a non-reversible hash.
            </NoxText>
          </View>

          <View style={styles.card}>
            <NoxText variant="h3" style={styles.cardTitle}>
              Consent & record
            </NoxText>
            <Field
              label="CONSENT"
              value={
                registration.consentAccepted
                  ? `Recorded (version ${registration.consentVersion})`
                  : "Not recorded"
              }
            />
            <Field
              label="CONSENT TIME"
              value={formatDate(registration.consentAcceptedAt)}
            />
            <Field label="CREATED" value={formatDate(registration.createdAt)} />
            <Field label="UPDATED" value={formatDate(registration.updatedAt)} />
          </View>
        </>
      ) : null}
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
    gap: spacing.sm,
  },
  cardTitle: { marginBottom: spacing.sm },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  badge: {
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  field: { marginBottom: spacing.md },
  label: { marginBottom: spacing.xs, letterSpacing: 0.5 },
});
