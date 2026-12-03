/**
 * Super Administrator — activation control (Phase 3).
 *
 * Real backend data only:
 *   - configurable approval delay, activation/OTP lifetimes and retry limits,
 *   - pause/resume of the whole activation pipeline,
 *   - approve / reject / issue / resend / revoke / expire,
 *   - SMS delivery history including provider state and failures.
 *
 * The raw activation ID is shown once, immediately after it is issued, and is
 * never retrievable afterwards (the backend stores only a hash).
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
import { adminApi, type IssuedActivationResponse } from "@/services/adminApi";
import {
  ACTIVATION_STATUS_LABELS,
  REGISTRATION_STATUS_LABELS,
  SMS_DELIVERY_STATUS_LABELS,
  type ActivationAdminDetail,
  type ActivationSettings,
  type CustomerRegistration,
  type RegistrationStatus,
  type SmsDeliveryStatus,
} from "@nox-guard/shared";
import { theme } from "@/utils/theme";

const { colors, spacing, radius, typography } = theme;

function errorMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  return "Something went wrong. Please try again.";
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return iso.replace("T", " ").slice(0, 16);
}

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

function deliveryColor(status: SmsDeliveryStatus): string {
  switch (status) {
    case "ACCEPTED":
      return colors.success;
    case "FAILED":
    case "EXPIRED":
    case "REVOKED":
      return colors.error;
    case "QUEUED":
    case "RETRYING":
      return colors.warning;
    default:
      return colors.textSecondary;
  }
}

export default function AdminActivationScreen() {
  const router = useRouter();
  const { token, user } = useSessionStore();

  const [settings, setSettings] = useState<ActivationSettings | null>(null);
  const [registrations, setRegistrations] = useState<CustomerRegistration[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [delayHours, setDelayHours] = useState("");
  const [activationHours, setActivationHours] = useState("");
  const [otpMinutes, setOtpMinutes] = useState("");
  const [otpAttempts, setOtpAttempts] = useState("");
  const [smsAttempts, setSmsAttempts] = useState("");
  const [savingSettings, setSavingSettings] = useState(false);

  const [selected, setSelected] = useState<CustomerRegistration | null>(null);
  const [detail, setDetail] = useState<ActivationAdminDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [reason, setReason] = useState("");

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [issued, setIssued] = useState<IssuedActivationResponse | null>(null);

  useEffect(() => {
    if (!token || !user) {
      router.replace("/login");
      return;
    }
    if (user.role !== "SUPER_ADMIN") {
      router.replace("/");
    }
  }, [router, token, user]);

  const applySettings = (next: ActivationSettings) => {
    setSettings(next);
    setDelayHours(String(Math.round(next.delayMinutes / 60)));
    setActivationHours(String(Math.round(next.activationTtlMinutes / 60)));
    setOtpMinutes(String(next.otpTtlMinutes));
    setOtpAttempts(String(next.maxOtpAttempts));
    setSmsAttempts(String(next.maxSmsAttempts));
  };

  const refresh = useCallback(async () => {
    if (!token) return;
    setLoadError(null);
    try {
      const [settingsRes, listRes] = await Promise.all([
        adminApi.activationSettings(token),
        adminApi.listRegistrations(token, { limit: 50 }),
      ]);
      applySettings(settingsRes.settings);
      setRegistrations(listRes.registrations);
      setSelected((current) => {
        if (!current) return current;
        return (
          listRes.registrations.find((item) => item.id === current.id) ?? current
        );
      });
    } catch (error) {
      setLoadError(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const openDetail = async (registration: CustomerRegistration) => {
    if (!token) return;
    setSelected(registration);
    setDetail(null);
    setIssued(null);
    setNotice(null);
    setActionError(null);
    setReason("");
    setDetailLoading(true);
    try {
      const res = await adminApi.activationDetail(token, registration.id);
      setDetail(res.activation);
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setDetailLoading(false);
    }
  };

  const run = async (
    label: string,
    action: () => Promise<void>
  ) => {
    setBusyAction(label);
    setActionError(null);
    setNotice(null);
    try {
      await action();
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setBusyAction(null);
      await refresh();
    }
  };

  const saveSettings = () =>
    run("settings", async () => {
      if (!token) return;
      const delayMinutes = Math.round(Number(delayHours) * 60);
      const activationTtlMinutes = Math.round(Number(activationHours) * 60);
      const patch = {
        delayMinutes,
        activationTtlMinutes,
        otpTtlMinutes: Number(otpMinutes),
        maxOtpAttempts: Number(otpAttempts),
        maxSmsAttempts: Number(smsAttempts),
      };
      if (Object.values(patch).some((value) => !Number.isFinite(value))) {
        throw new Error("Enter valid numbers for every setting.");
      }
      const res = await adminApi.updateActivationSettings(token, patch);
      applySettings(res.settings);
      setNotice("Activation settings saved.");
    });

  const togglePaused = () =>
    run("pause", async () => {
      if (!token || !settings) return;
      const res = settings.paused
        ? await adminApi.resumeActivation(token)
        : await adminApi.pauseActivation(token);
      applySettings(res.settings);
      setNotice(
        res.settings.paused
          ? "Activation processing paused."
          : "Activation processing resumed."
      );
    });

  const approve = (immediate: boolean) =>
    run(immediate ? "approve-now" : "approve", async () => {
      if (!token || !selected) return;
      const res = await adminApi.approveRegistration(
        token,
        selected.id,
        immediate
      );
      setNotice(
        immediate
          ? "Registration approved and activation issued now."
          : `Registration approved. Activation is scheduled for ${formatDate(
              res.scheduledAt
            )}.`
      );
      if (res.activationId) {
        setIssued({
          registrationId: selected.id,
          activationId: res.activationId,
          expiresAt: res.expiresAt ?? "",
          deliveryStatus: "QUEUED",
        });
      }
      await refreshDetail();
    });

  const reject = () =>
    run("reject", async () => {
      if (!token || !selected) return;
      if (reason.trim().length < 3) {
        throw new Error("Enter a rejection reason (at least 3 characters).");
      }
      await adminApi.rejectRegistration(token, selected.id, reason.trim());
      setNotice("Registration rejected.");
      setReason("");
      await refreshDetail();
    });

  const issue = (mode: "issue" | "resend") =>
    run(mode, async () => {
      if (!token || !selected) return;
      const res =
        mode === "issue"
          ? await adminApi.issueActivation(token, selected.id)
          : await adminApi.resendActivation(token, selected.id);
      setIssued(res);
      setNotice(
        res.deliveryStatus === "ACCEPTED"
          ? "Activation issued and accepted by the SMS provider."
          : "Activation issued, but the SMS was not accepted by the provider."
      );
      await refreshDetail();
    });

  const revoke = () =>
    run("revoke", async () => {
      if (!token || !selected) return;
      if (reason.trim().length < 3) {
        throw new Error("Enter a revocation reason (at least 3 characters).");
      }
      await adminApi.revokeActivation(token, selected.id, reason.trim());
      setNotice("Activation revoked.");
      setReason("");
      await refreshDetail();
    });

  const expire = () =>
    run("expire", async () => {
      if (!token || !selected) return;
      await adminApi.expireActivation(token, selected.id);
      setNotice("Activation expired.");
      await refreshDetail();
    });

  const retryDelivery = (deliveryId: string) =>
    run(`retry-${deliveryId}`, async () => {
      if (!token) return;
      const res = await adminApi.retryDelivery(token, deliveryId);
      setIssued(res);
      setNotice("A fresh activation ID was issued and sent again.");
      await refreshDetail();
    });

  const refreshDetail = async () => {
    if (!token || !selected) return;
    try {
      const res = await adminApi.activationDetail(token, selected.id);
      setDetail(res.activation);
    } catch (error) {
      setActionError(errorMessage(error));
    }
  };

  if (loading && !settings) {
    return <LoadingState message="Loading activation controls…" />;
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <NoxText variant="h1">Activation control</NoxText>
          <NoxText variant="small" color={colors.textSecondary}>
            Approval delay, delivery state, and manual overrides.
          </NoxText>
        </View>
        <SecondaryButton title="Back" onPress={() => router.back()} />
      </View>

      {loadError ? (
        <ErrorState title="Could not load data" description={loadError} onRetry={refresh} />
      ) : null}

      {settings ? (
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <NoxText variant="h3">Workflow settings</NoxText>
            <NoxText
              variant="caption"
              color={settings.paused ? colors.warning : colors.success}
            >
              {settings.paused ? "PAUSED" : "RUNNING"}
            </NoxText>
          </View>
          <NoxText variant="small" color={colors.textSecondary} style={styles.hint}>
            Approval delays issuance by this many hours. Automated issuance and
            resends stop while paused; nothing already sent is faked.
          </NoxText>

          <View style={styles.formRow}>
            <NumberField
              label="APPROVAL DELAY (H)"
              value={delayHours}
              onChange={setDelayHours}
            />
            <NumberField
              label="ID LIFETIME (H)"
              value={activationHours}
              onChange={setActivationHours}
            />
          </View>
          <View style={styles.formRow}>
            <NumberField
              label="OTP LIFETIME (MIN)"
              value={otpMinutes}
              onChange={setOtpMinutes}
            />
            <NumberField
              label="MAX OTP TRIES"
              value={otpAttempts}
              onChange={setOtpAttempts}
            />
          </View>
          <NumberField
            label="MAX SMS SENDS"
            value={smsAttempts}
            onChange={setSmsAttempts}
          />

          <PrimaryButton
            title="Save settings"
            onPress={saveSettings}
            loading={busyAction === "settings"}
          />
          <SecondaryButton
            title={settings.paused ? "Resume processing" : "Pause processing"}
            onPress={togglePaused}
            disabled={busyAction === "pause"}
            style={styles.secondaryAction}
          />
        </View>
      ) : null}

      {notice ? (
        <View style={[styles.banner, { borderColor: colors.success }]}>
          <NoxText variant="small" color={colors.success}>
            {notice}
          </NoxText>
        </View>
      ) : null}
      {actionError ? (
        <View style={[styles.banner, { borderColor: colors.error }]}>
          <NoxText variant="small" color={colors.error}>
            {actionError}
          </NoxText>
        </View>
      ) : null}

      {issued ? (
        <View style={[styles.card, { borderColor: colors.accentPurple }]}>
          <NoxText variant="h3">Activation ID — shown once</NoxText>
          <NoxText variant="caption" color={colors.textMuted} style={styles.hint}>
            Copy this now. The server keeps only a hash, so it cannot be shown
            again. Delivery status:{" "}
            {SMS_DELIVERY_STATUS_LABELS[issued.deliveryStatus]}.
          </NoxText>
          <View style={styles.idBox}>
            <NoxText variant="h2" color={colors.accentBlue} selectable>
              {issued.activationId}
            </NoxText>
          </View>
          <NoxText variant="caption" color={colors.textMuted}>
            Expires {formatDate(issued.expiresAt)}. Sharing it hands device
            activation to whoever also receives the SMS code.
          </NoxText>
        </View>
      ) : null}

      <View style={styles.card}>
        <NoxText variant="h3" style={styles.hint}>
          Registrations ({registrations.length})
        </NoxText>
        {registrations.length === 0 ? (
          <NoxText variant="small" color={colors.textSecondary}>
            No registrations have been submitted yet.
          </NoxText>
        ) : (
          registrations.map((registration) => (
            <View key={registration.id} style={styles.registrationRow}>
              <View style={styles.registrationInfo}>
                <NoxText variant="bodyMedium">{registration.reference}</NoxText>
                <NoxText variant="caption" color={colors.textSecondary}>
                  {registration.customerName} · {registration.deviceManufacturer}{" "}
                  {registration.deviceModel}
                </NoxText>
                <NoxText
                  variant="caption"
                  color={statusColor(registration.status)}
                >
                  {REGISTRATION_STATUS_LABELS[registration.status]}
                  {registration.activationStatus
                    ? ` · ${ACTIVATION_STATUS_LABELS[registration.activationStatus]}`
                    : ""}
                </NoxText>
              </View>
              <SecondaryButton
                title="Manage"
                onPress={() => openDetail(registration)}
                style={styles.manageButton}
              />
            </View>
          ))
        )}
      </View>

      {selected ? (
        <View style={[styles.card, { borderColor: colors.borderFocus }]}>
          <View style={styles.cardHeader}>
            <NoxText variant="h3">{selected.reference}</NoxText>
            <SecondaryButton title="Close" onPress={() => setSelected(null)} />
          </View>
          <NoxText variant="small" color={colors.textSecondary}>
            {selected.customerName} · {selected.customerPhone}
          </NoxText>
          <NoxText variant="caption" color={colors.textMuted} style={styles.hint}>
            Status: {REGISTRATION_STATUS_LABELS[selected.status]} · Identifier{" "}
            {selected.identifierType} ending {selected.identifierLast4}
          </NoxText>

          {detailLoading ? (
            <NoxText variant="small" color={colors.textSecondary}>
              Loading activation state…
            </NoxText>
          ) : detail ? (
            <View style={styles.detailBlock}>
              <NoxText variant="bodyMedium">Activation</NoxText>
              {detail.activation ? (
                <View style={styles.detailList}>
                  <DetailRow
                    label="State"
                    value={ACTIVATION_STATUS_LABELS[detail.activation.status]}
                  />
                  <DetailRow
                    label="ID ending"
                    value={detail.activation.activationIdLast4}
                  />
                  <DetailRow
                    label="Expires"
                    value={formatDate(detail.activation.expiresAt)}
                  />
                  {detail.activation.revokedReason ? (
                    <DetailRow
                      label="Revoke reason"
                      value={detail.activation.revokedReason}
                    />
                  ) : null}
                </View>
              ) : (
                <NoxText variant="small" color={colors.textSecondary}>
                  No activation ID has been issued
                  {detail.scheduledAt
                    ? `; scheduled for ${formatDate(detail.scheduledAt)}`
                    : "."}
                </NoxText>
              )}

              <NoxText variant="bodyMedium" style={styles.sectionGap}>
                SMS deliveries
              </NoxText>
              {detail.deliveries.length === 0 ? (
                <NoxText variant="small" color={colors.textSecondary}>
                  No SMS has been attempted.
                </NoxText>
              ) : (
                detail.deliveries.map((delivery) => (
                  <View key={delivery.id} style={styles.deliveryRow}>
                    <View style={styles.registrationInfo}>
                      <NoxText
                        variant="small"
                        color={deliveryColor(delivery.status)}
                      >
                        {SMS_DELIVERY_STATUS_LABELS[delivery.status]}
                        {delivery.provider ? ` · ${delivery.provider}` : ""}
                      </NoxText>
                      <NoxText variant="caption" color={colors.textMuted}>
                        {delivery.attempts}/{delivery.maxAttempts} attempts ·{" "}
                        {formatDate(delivery.createdAt)}
                      </NoxText>
                      {delivery.lastError ? (
                        <NoxText variant="caption" color={colors.error}>
                          {delivery.lastError}
                        </NoxText>
                      ) : null}
                    </View>
                    {delivery.status === "FAILED" ||
                    delivery.status === "RETRYING" ||
                    delivery.status === "QUEUED" ? (
                      <SecondaryButton
                        title="Retry"
                        onPress={() => retryDelivery(delivery.id)}
                        disabled={busyAction === `retry-${delivery.id}`}
                        style={styles.manageButton}
                      />
                    ) : null}
                  </View>
                ))
              )}
            </View>
          ) : null}

          <View style={styles.actionGrid}>
            <SecondaryButton
              title="Approve (delay)"
              onPress={() => approve(false)}
              disabled={busyAction !== null}
              style={styles.actionButton}
            />
            <SecondaryButton
              title="Approve now"
              onPress={() => approve(true)}
              disabled={busyAction !== null}
              style={styles.actionButton}
            />
            <SecondaryButton
              title={detail?.activation ? "Resend" : "Issue ID"}
              onPress={() => issue(detail?.activation ? "resend" : "issue")}
              disabled={busyAction !== null}
              style={styles.actionButton}
            />
            <SecondaryButton
              title="Expire ID"
              onPress={expire}
              disabled={busyAction !== null}
              style={styles.actionButton}
            />
          </View>

          <NoxText variant="caption" color={colors.textMuted} style={styles.label}>
            REASON (REJECT / REVOKE)
          </NoxText>
          <TextInput
            value={reason}
            onChangeText={setReason}
            placeholder="Why is this registration being rejected or revoked?"
            placeholderTextColor={colors.textMuted}
            style={styles.input}
            multiline
          />
          <View style={styles.actionGrid}>
            <SecondaryButton
              title="Reject"
              onPress={reject}
              disabled={busyAction !== null}
              style={styles.actionButton}
            />
            <SecondaryButton
              title="Revoke ID"
              onPress={revoke}
              disabled={busyAction !== null}
              style={styles.actionButton}
            />
          </View>
        </View>
      ) : null}
    </ScrollView>
  );
}

function NumberField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <View style={styles.field}>
      <NoxText variant="caption" color={colors.textMuted} style={styles.label}>
        {label}
      </NoxText>
      <TextInput
        value={value}
        onChangeText={(text) => onChange(text.replace(/[^0-9]/g, ""))}
        keyboardType="number-pad"
        placeholder="0"
        placeholderTextColor={colors.textMuted}
        style={styles.input}
      />
    </View>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detailRow}>
      <NoxText variant="caption" color={colors.textMuted}>
        {label}
      </NoxText>
      <NoxText variant="small" color={colors.textPrimary}>
        {value}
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
    gap: spacing.md,
    marginBottom: spacing.xl,
  },
  headerText: { flex: 1, gap: spacing.xs },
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
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    marginBottom: spacing.xs,
  },
  hint: { marginBottom: spacing.md },
  formRow: { flexDirection: "row", gap: spacing.md },
  field: { flex: 1 },
  label: { marginBottom: spacing.xs, letterSpacing: 0.5 },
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
  secondaryAction: { marginTop: spacing.md },
  banner: {
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.lg,
    backgroundColor: colors.surfaceElevated,
  },
  idBox: {
    borderWidth: 1,
    borderColor: colors.borderFocus,
    borderRadius: radius.md,
    padding: spacing.lg,
    backgroundColor: colors.surfaceInput,
    marginBottom: spacing.md,
  },
  registrationRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  registrationInfo: { flex: 1, gap: 2 },
  manageButton: { minHeight: 40, paddingVertical: 6, paddingHorizontal: spacing.md },
  detailBlock: { marginTop: spacing.md, gap: spacing.xs },
  detailList: { gap: spacing.xs, marginTop: spacing.sm },
  detailRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  sectionGap: { marginTop: spacing.lg },
  deliveryRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  actionGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.md,
    marginTop: spacing.md,
  },
  actionButton: { flexGrow: 1, minWidth: "42%", minHeight: 44, paddingVertical: 8 },
});
