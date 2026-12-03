/**
 * Customer home / dashboard (Phase 4).
 *
 * All data comes from `/api/customer/overview`, which the backend scopes to the
 * signed-in customer. The screen never reads another customer's data and never
 * receives raw IMEI/serial numbers, activation secrets, or OTPs.
 *
 * Protection is only labelled "confirmed" when the native monitor on this
 * handset is active AND the backend has a recent report for the linked device.
 */

import { useCallback, useEffect, useState } from "react";
import {
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import {
  EmptyState,
  ErrorState,
  LoadingState,
  NoxText,
  PrimaryButton,
  SecondaryButton,
} from "@/components";
import { useSessionStore } from "@/stores/sessionStore";
import {
  customerApi,
  customerErrorMessage,
  isSessionError,
} from "@/services/customerApi";
import {
  checkCompatibility,
  getMonitoringStatus,
} from "@/services/securityEventDetector";
import {
  accountStatusLabel,
  describeProtection,
  formatDate,
  formatDateTime,
  registrationStatusTone,
  type StatusTone,
} from "@/utils/customerStatus";
import {
  ACTIVATION_STATUS_LABELS,
  REGISTRATION_STATUS_LABELS,
  SMS_DELIVERY_STATUS_LABELS,
  type CustomerDeviceView,
  type CustomerOverview,
  type CustomerRegistrationView,
} from "@nox-guard/shared";
import { theme } from "@/utils/theme";

const { colors, spacing, radius } = theme;

const toneColors: Record<StatusTone, string> = {
  ok: colors.success,
  pending: colors.warning,
  warning: colors.warning,
  danger: colors.error,
  neutral: colors.textSecondary,
};

interface NativeState {
  supported: boolean | null;
  active: boolean | null;
}

function StatusPill({ label, tone }: { label: string; tone: StatusTone }) {
  const color = toneColors[tone];
  return (
    <View style={[styles.pill, { borderColor: color, backgroundColor: `${color}1a` }]}>
      <NoxText variant="caption" color={color}>
        {label}
      </NoxText>
    </View>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detailRow}>
      <NoxText variant="caption" color={colors.textMuted}>
        {label}
      </NoxText>
      <NoxText variant="small" color={colors.textSecondary} style={styles.detailValue}>
        {value}
      </NoxText>
    </View>
  );
}

function LinkRow({
  title,
  description,
  onPress,
}: {
  title: string;
  description: string;
  onPress: () => void;
}) {
  return (
    <View style={styles.linkRow}>
      <View style={styles.linkText}>
        <NoxText variant="bodyMedium">{title}</NoxText>
        <NoxText variant="small" color={colors.textSecondary}>
          {description}
        </NoxText>
      </View>
      <SecondaryButton title="Open" onPress={onPress} />
    </View>
  );
}

function NextStep({ registration }: { registration: CustomerRegistrationView }) {
  const tone: StatusTone =
    registration.nextStep.code === "CONTACT_SUPPORT"
      ? "danger"
      : registration.nextStep.code === "PROTECTION_READY"
        ? "ok"
        : "pending";

  return (
    <View style={[styles.nextStep, { borderColor: toneColors[tone] }]}>
      <NoxText variant="bodyMedium" color={toneColors[tone]}>
        {registration.nextStep.title}
      </NoxText>
      <NoxText variant="small" color={colors.textSecondary} style={styles.paragraph}>
        {registration.nextStep.detail}
      </NoxText>
      {registration.nextStep.at ? (
        <NoxText variant="caption" color={colors.textMuted}>
          {formatDateTime(registration.nextStep.at)}
        </NoxText>
      ) : null}
    </View>
  );
}

function RegistrationCard({
  registration,
}: {
  registration: CustomerRegistrationView;
}) {
  const tone = registrationStatusTone(registration.status);
  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <View style={styles.cardHeaderText}>
          <NoxText variant="h3">
            {registration.deviceManufacturer} {registration.deviceModel}
          </NoxText>
          <NoxText variant="caption" color={colors.textMuted}>
            Registration {registration.reference}
          </NoxText>
        </View>
        <StatusPill
          label={REGISTRATION_STATUS_LABELS[registration.status]}
          tone={tone}
        />
      </View>

      <DetailRow label="IDENTIFIER" value={registration.identifierMasked} />
      <DetailRow label="REGISTERED PHONE" value={registration.customerPhoneMasked} />
      <DetailRow label="OS VERSION" value={registration.deviceOsVersion || "Not recorded"} />
      <DetailRow label="REGISTERED" value={formatDate(registration.createdAt)} />
      <DetailRow
        label="ACTIVATION SCHEDULED"
        value={formatDateTime(registration.activation?.scheduledAt ?? null)}
      />
      <DetailRow
        label="ACTIVATED"
        value={formatDateTime(registration.activation?.activatedAt ?? null)}
      />

      {registration.activation ? (
        <View style={styles.activationRow}>
          <StatusPill
            label={ACTIVATION_STATUS_LABELS[registration.activation.status]}
            tone={
              registration.activation.status === "CONSUMED"
                ? "ok"
                : registration.activation.status === "READY"
                  ? "pending"
                  : "danger"
            }
          />
          <NoxText variant="caption" color={colors.textMuted}>
            ID ending {registration.activation.last4 || "—"}
          </NoxText>
          {registration.activation.smsDeliveryStatus ? (
            <NoxText variant="caption" color={colors.textMuted}>
              SMS: {SMS_DELIVERY_STATUS_LABELS[registration.activation.smsDeliveryStatus]}
            </NoxText>
          ) : null}
        </View>
      ) : null}

      <NextStep registration={registration} />

      <NoxText variant="caption" color={colors.textMuted} style={styles.consentNote}>
        Consent recorded {formatDate(registration.consent.acceptedAt)} · version{" "}
        {registration.consent.version}
        {registration.consent.accepted ? "" : " · consent missing"}
      </NoxText>
    </View>
  );
}

function DeviceCard({
  device,
  native,
}: {
  device: CustomerDeviceView;
  native: NativeState;
}) {
  const protection = describeProtection({
    hasLinkedDevice: true,
    backendReportedEnabled: device.protectionReportedEnabled,
    backendReportedAt: device.protectionReportedAt,
    nativeSupported: native.supported,
    nativeActive: native.active,
  });
  const tone: StatusTone = protection.confirmed
    ? "ok"
    : protection.level === "unsupported"
      ? "warning"
      : "pending";

  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <View style={styles.cardHeaderText}>
          <NoxText variant="h3">
            {device.deviceManufacturer} {device.deviceModel}
          </NoxText>
          <NoxText variant="caption" color={colors.textMuted}>
            Device ID {device.deviceId}
          </NoxText>
        </View>
        <StatusPill
          label={
            protection.confirmed
              ? "CONFIRMED"
              : protection.level === "unsupported"
                ? "UNSUPPORTED"
                : "UNCONFIRMED"
          }
          tone={tone}
        />
      </View>

      <NoxText variant="bodyMedium" style={styles.protectionTitle}>
        {protection.title}
      </NoxText>
      <NoxText variant="small" color={colors.textSecondary} style={styles.paragraph}>
        {protection.detail}
      </NoxText>

      <DetailRow label="OS VERSION" value={device.osVersion} />
      <DetailRow label="LINKED REGISTRATION" value={device.linkedReference || "—"} />
      <DetailRow label="LINKED AT" value={formatDateTime(device.linkedAt)} />
      <DetailRow
        label="LAST SERVER REPORT"
        value={
          device.protectionReportedAt
            ? `${device.protectionReportedEnabled ? "Enabled" : "Disabled"} · ${formatDateTime(
                device.protectionReportedAt
              )}`
            : "No report received"
        }
      />
      <NoxText variant="caption" color={colors.textMuted} style={styles.note}>
        Device state is read from this handset. NOX Guard does not claim remote
        capture or remote protection.
      </NoxText>
    </View>
  );
}

export default function CustomerHome() {
  const router = useRouter();
  const { token, user, logout } = useSessionStore();

  const [overview, setOverview] = useState<CustomerOverview | null>(null);
  const [native, setNative] = useState<NativeState>({
    supported: null,
    active: null,
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token || !user) {
      router.replace("/login");
      return;
    }
    if (user.role !== "CUSTOMER") {
      router.replace("/");
    }
  }, [router, token, user]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const compatibility = await checkCompatibility();
        const status = compatibility.supported
          ? await getMonitoringStatus()
          : { active: false };
        if (!cancelled) {
          setNative({
            supported: compatibility.supported,
            active: compatibility.supported ? status.active : false,
          });
        }
      } catch {
        if (!cancelled) setNative({ supported: null, active: null });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      const result = await customerApi.overview(token);
      setOverview(result.overview);
      setError(null);
    } catch (loadError) {
      if (isSessionError(loadError)) {
        await logout();
        router.replace("/login");
        return;
      }
      setError(customerErrorMessage(loadError));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token, logout, router]);

  useEffect(() => {
    if (!token) return;
    void load();
  }, [token, load]);

  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    void load();
  }, [load]);

  const handleLogout = async () => {
    await logout();
    router.replace("/login");
  };

  if (loading && !overview) {
    return <LoadingState message="Loading your account…" />;
  }

  if (error && !overview) {
    return (
      <View style={styles.screen}>
        <ErrorState
          title="Could not load your account"
          description={error}
          onRetry={() => {
            setLoading(true);
            void load();
          }}
        />
      </View>
    );
  }

  const account = overview?.account;
  const registrations = overview?.registrations ?? [];
  const devices = overview?.devices ?? [];
  const suspended = account?.status === "SUSPENDED";

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={handleRefresh}
          tintColor={colors.accentBlue}
        />
      }
    >
      <View style={styles.header}>
        <View style={styles.headerText}>
          <NoxText variant="h1">My protection</NoxText>
          <NoxText variant="small" color={colors.textSecondary}>
            {account?.name || account?.email || user?.email || "Signed in"}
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

      {suspended ? (
        <View style={[styles.banner, { borderColor: colors.warning }]}>
          <NoxText variant="bodyMedium" color={colors.warning}>
            Account suspended
          </NoxText>
          <NoxText variant="small" color={colors.textSecondary} style={styles.paragraph}>
            You can review your records, but protection changes, profile edits, and
            device reports are blocked. Open account settings to contact support.
          </NoxText>
        </View>
      ) : null}

      {account ? (
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <NoxText variant="h3">Account</NoxText>
            <StatusPill
              label={accountStatusLabel(account.status)}
              tone={account.status === "ACTIVE" ? "ok" : "danger"}
            />
          </View>
          <DetailRow label="EMAIL" value={account.email} />
          <DetailRow label="REGISTERED PHONE" value={account.phoneMasked || "Not recorded"} />
          <DetailRow label="MEMBER SINCE" value={formatDate(account.memberSince)} />
          <DetailRow label="LAST SIGN-IN" value={formatDateTime(account.lastLoginAt)} />
          <SecondaryButton
            title="Account settings"
            onPress={() => router.push("/customer-profile")}
            style={styles.cardButton}
          />
        </View>
      ) : null}

      <View style={styles.sectionHeader}>
        <NoxText variant="h2">Linked devices</NoxText>
      </View>

      {devices.length === 0 ? (
        <View style={styles.card}>
          <EmptyState
            title="No linked device"
            description="Enter the activation ID from your SMS to link the device registered by your NOX Guard salesperson."
            action={{ label: "Activate a device", onPress: () => router.push("/activate") }}
          />
          <NoxText variant="caption" color={colors.textMuted} style={styles.note}>
            Activation requires a one-time code sent to the phone number recorded
            at registration.
          </NoxText>
        </View>
      ) : (
        devices.map((device) => (
          <DeviceCard key={device.deviceId} device={device} native={native} />
        ))
      )}

      <View style={styles.sectionHeader}>
        <NoxText variant="h2">Registrations</NoxText>
        <SecondaryButton title="Activate" onPress={() => router.push("/activate")} />
      </View>

      {registrations.length === 0 ? (
        <View style={styles.card}>
          <NoxText variant="bodyMedium">No registration is linked yet</NoxText>
          <NoxText variant="small" color={colors.textSecondary} style={styles.paragraph}>
            A registration appears here only after the backend confirms activation
            with the SMS code. NOX Guard does not guess a registration from a phone
            number or email.
          </NoxText>
        </View>
      ) : (
        registrations.map((registration) => (
          <RegistrationCard key={registration.id} registration={registration} />
        ))
      )}

      <View style={styles.card}>
        <NoxText variant="h3" style={styles.cardTitle}>
          Device security
        </NoxText>
        <LinkRow
          title="Protection dashboard"
          description="Check native monitoring and recent events on this handset."
          onPress={() => router.push("/dashboard")}
        />
        <LinkRow
          title="Security events"
          description="Review events and captured evidence stored on this device."
          onPress={() => router.push("/events")}
        />
        <LinkRow
          title="Settings"
          description="Alert email, evidence options, and thresholds."
          onPress={() => router.push("/settings")}
        />
      </View>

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
    marginBottom: spacing.xl,
    gap: spacing.md,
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
  cardHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  cardHeaderText: { flex: 1, gap: spacing.xs },
  cardTitle: { marginBottom: spacing.md },
  cardButton: { marginTop: spacing.lg },
  paragraph: { marginTop: spacing.sm },
  note: { marginTop: spacing.md },
  consentNote: { marginTop: spacing.md },
  protectionTitle: { marginTop: spacing.sm },
  banner: {
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.lg,
    marginBottom: spacing.xl,
    backgroundColor: colors.surfaceElevated,
  },
  pill: {
    borderWidth: 1,
    borderRadius: radius.full,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    alignSelf: "flex-start",
  },
  detailRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: spacing.md,
    paddingVertical: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  detailValue: { flex: 1, textAlign: "right" },
  activationRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.md,
    marginTop: spacing.md,
  },
  nextStep: {
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    marginTop: spacing.md,
    backgroundColor: colors.surfaceElevated,
  },
  sectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: spacing.md,
  },
  linkRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  linkText: { flex: 1 },
  footer: { marginTop: spacing.xl, textAlign: "center" },
});
