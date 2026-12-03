/**
 * Customer profile and account settings (Phase 4).
 *
 * Supported actions:
 *   - view the signed-in account (masked phone, status, consent records)
 *   - change the display name only
 *   - sign out
 *   - log a support request (activation help, account access, device issue,
 *     account deletion review, other)
 *
 * Email, role, linked phone, registrations, and activation records are
 * backend-owned and cannot be edited from the app.
 */

import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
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
import {
  customerApi,
  customerErrorMessage,
  isSessionError,
} from "@/services/customerApi";
import {
  accountStatusLabel,
  formatDate,
  formatDateTime,
} from "@/utils/customerStatus";
import {
  CUSTOMER_SUPPORT_CATEGORY_LABELS,
  type CustomerOverview,
  type CustomerSupportCategory,
} from "@nox-guard/shared";
import { theme } from "@/utils/theme";

const { colors, spacing, radius, typography } = theme;

const SUPPORT_CATEGORIES = Object.keys(
  CUSTOMER_SUPPORT_CATEGORY_LABELS
) as CustomerSupportCategory[];

export default function CustomerProfileScreen() {
  const router = useRouter();
  const { token, user, logout } = useSessionStore();

  const [overview, setOverview] = useState<CustomerOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [savingName, setSavingName] = useState(false);
  const [nameNotice, setNameNotice] = useState<string | null>(null);

  const [category, setCategory] = useState<CustomerSupportCategory>("activation_help");
  const [message, setMessage] = useState("");
  const [sendingSupport, setSendingSupport] = useState(false);
  const [supportNotice, setSupportNotice] = useState<string | null>(null);
  const [supportError, setSupportError] = useState<string | null>(null);

  useEffect(() => {
    if (!token || !user) {
      router.replace("/login");
      return;
    }
    if (user.role !== "CUSTOMER") {
      router.replace("/");
    }
  }, [router, token, user]);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      const result = await customerApi.overview(token);
      setOverview(result.overview);
      setName(result.overview.account.name ?? "");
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
    }
  }, [token, logout, router]);

  useEffect(() => {
    if (!token) return;
    void load();
  }, [token, load]);

  const handleSaveName = async () => {
    if (!token || savingName) return;
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      setNameNotice("Enter at least 2 characters.");
      return;
    }
    setSavingName(true);
    setNameNotice(null);
    try {
      const result = await customerApi.updateProfile(token, { name: trimmed });
      setOverview((current) =>
        current ? { ...current, account: result.account } : current
      );
      setNameNotice("Display name updated.");
    } catch (saveError) {
      setNameNotice(customerErrorMessage(saveError));
    } finally {
      setSavingName(false);
    }
  };

  const handleSupport = async () => {
    if (!token || sendingSupport) return;
    const trimmed = message.trim();
    if (trimmed.length < 10) {
      setSupportError("Describe the issue in at least 10 characters.");
      return;
    }
    setSendingSupport(true);
    setSupportError(null);
    setSupportNotice(null);
    try {
      const result = await customerApi.requestSupport(token, {
        category,
        message: trimmed,
      });
      setSupportNotice(`${result.message} Reference: ${result.reference}`);
      setMessage("");
    } catch (sendError) {
      if (isSessionError(sendError)) {
        await logout();
        router.replace("/login");
        return;
      }
      setSupportError(customerErrorMessage(sendError));
    } finally {
      setSendingSupport(false);
    }
  };

  const handleLogout = () => {
    Alert.alert("Sign out?", "You will need your password to sign in again.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Sign out",
        style: "destructive",
        onPress: async () => {
          await logout();
          router.replace("/login");
        },
      },
    ]);
  };

  if (loading && !overview) {
    return <LoadingState message="Loading account settings…" />;
  }

  if (error && !overview) {
    return (
      <View style={styles.screen}>
        <ErrorState
          title="Could not load account settings"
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

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <SecondaryButton title="Back" onPress={() => router.back()} />
        <NoxText variant="h2" style={styles.title}>
          Account settings
        </NoxText>
      </View>

      {error ? (
        <View style={[styles.banner, { borderColor: colors.error }]}>
          <NoxText variant="small" color={colors.error}>
            {error}
          </NoxText>
        </View>
      ) : null}

      {account ? (
        <View style={styles.card}>
          <View style={styles.rowBetween}>
            <NoxText variant="h3">Account</NoxText>
            <NoxText
              variant="caption"
              color={account.status === "ACTIVE" ? colors.success : colors.error}
            >
              {accountStatusLabel(account.status)}
            </NoxText>
          </View>
          <Detail label="EMAIL" value={account.email} />
          <Detail
            label="REGISTERED PHONE"
            value={account.phoneMasked || "Not recorded"}
          />
          <Detail label="MEMBER SINCE" value={formatDate(account.memberSince)} />
          <Detail label="LAST SIGN-IN" value={formatDateTime(account.lastLoginAt)} />
          <NoxText variant="caption" color={colors.textMuted} style={styles.note}>
            Email, role, and the registered phone are managed by NOX Guard. To
            change the phone that receives activation SMS, contact support.
          </NoxText>
        </View>
      ) : null}

      <View style={styles.card}>
        <NoxText variant="h3" style={styles.cardTitle}>
          Display name
        </NoxText>
        <NoxText variant="small" color={colors.textSecondary}>
          This is shown only to you and to NOX Guard administrators.
        </NoxText>
        <TextInput
          value={name}
          onChangeText={(value) => {
            setName(value);
            setNameNotice(null);
          }}
          placeholder="Your name"
          placeholderTextColor={colors.textMuted}
          style={styles.input}
          editable={!savingName}
          maxLength={80}
        />
        {nameNotice ? (
          <NoxText variant="caption" color={colors.textSecondary} style={styles.notice}>
            {nameNotice}
          </NoxText>
        ) : null}
        <PrimaryButton
          title="Save display name"
          onPress={handleSaveName}
          loading={savingName}
          disabled={name.trim().length < 2}
        />
      </View>

      <View style={styles.card}>
        <NoxText variant="h3" style={styles.cardTitle}>
          Consent records
        </NoxText>
        {registrations.length === 0 ? (
          <NoxText variant="small" color={colors.textSecondary}>
            No registration consent is linked to this account yet.
          </NoxText>
        ) : (
          registrations.map((registration) => (
            <View key={registration.id} style={styles.consentRow}>
              <NoxText variant="bodyMedium">{registration.reference}</NoxText>
              <NoxText variant="caption" color={colors.textSecondary}>
                Consent {registration.consent.accepted ? "accepted" : "missing"} ·
                version {registration.consent.version} ·{" "}
                {formatDate(registration.consent.acceptedAt)}
              </NoxText>
              <NoxText variant="caption" color={colors.textMuted}>
                {registration.deviceManufacturer} {registration.deviceModel} ·{" "}
                {registration.identifierMasked}
              </NoxText>
            </View>
          ))
        )}
        <NoxText variant="caption" color={colors.textMuted} style={styles.note}>
          Consent records are append-only and cannot be edited or deleted from
          this screen.
        </NoxText>
      </View>

      <View style={styles.card}>
        <NoxText variant="h3" style={styles.cardTitle}>
          Contact support
        </NoxText>
        <NoxText variant="small" color={colors.textSecondary}>
          Choose a topic and describe the issue. Your request is logged for NOX
          Guard support review; it does not change your account immediately.
        </NoxText>

        <View style={styles.chipRow}>
          {SUPPORT_CATEGORIES.map((option) => {
            const selected = option === category;
            return (
              <TouchableOpacity
                key={option}
                onPress={() => setCategory(option)}
                activeOpacity={0.8}
                style={[styles.chip, selected && styles.chipSelected]}
              >
                <NoxText
                  variant="caption"
                  color={selected ? colors.textOnAccent : colors.textSecondary}
                >
                  {CUSTOMER_SUPPORT_CATEGORY_LABELS[option]}
                </NoxText>
              </TouchableOpacity>
            );
          })}
        </View>

        <TextInput
          value={message}
          onChangeText={(value) => {
            setMessage(value);
            setSupportError(null);
          }}
          placeholder="Describe the issue. Do not include activation IDs or SMS codes."
          placeholderTextColor={colors.textMuted}
          style={[styles.input, styles.messageInput]}
          multiline
          maxLength={2000}
          editable={!sendingSupport}
        />

        {supportError ? (
          <NoxText variant="caption" color={colors.error} style={styles.notice}>
            {supportError}
          </NoxText>
        ) : null}
        {supportNotice ? (
          <NoxText variant="caption" color={colors.success} style={styles.notice}>
            {supportNotice}
          </NoxText>
        ) : null}

        <PrimaryButton
          title="Log support request"
          onPress={handleSupport}
          loading={sendingSupport}
          disabled={message.trim().length < 10}
        />
        <NoxText variant="caption" color={colors.textMuted} style={styles.note}>
          NOX Guard staff never ask for your activation ID or SMS code. Activation
          IDs, one-time codes, and long device numbers are removed from the logged
          message automatically. Account-deletion requests are reviewed by support;
          nothing is deleted instantly.
        </NoxText>
      </View>

      <View style={styles.card}>
        <NoxText variant="h3" style={styles.cardTitle}>
          Session
        </NoxText>
        <NoxText variant="small" color={colors.textSecondary} style={styles.paragraph}>
          Signing out clears the session token from this device. It does not remove
          your account, device link, or audit records.
        </NoxText>
        <SecondaryButton title="Sign out" onPress={handleLogout} />
      </View>
    </ScrollView>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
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

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: {
    padding: spacing.xl,
    paddingTop: Platform.OS === "android" ? 24 : 48,
    paddingBottom: spacing.xxxl,
  },
  header: { gap: spacing.md, marginBottom: spacing.xl, alignItems: "flex-start" },
  title: { marginTop: spacing.sm },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.xl,
    marginBottom: spacing.xl,
  },
  cardTitle: { marginBottom: spacing.sm },
  rowBetween: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: spacing.md,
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
  input: {
    backgroundColor: colors.surfaceInput,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    color: colors.textPrimary,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    fontSize: typography.body.fontSize,
    marginTop: spacing.md,
    marginBottom: spacing.md,
  },
  messageInput: { minHeight: 110, textAlignVertical: "top" },
  notice: { marginBottom: spacing.md },
  note: { marginTop: spacing.md },
  paragraph: { marginBottom: spacing.md },
  banner: {
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.lg,
    backgroundColor: colors.surfaceElevated,
  },
  consentRow: {
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  chip: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.full,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  chipSelected: {
    backgroundColor: colors.accentPurple,
    borderColor: colors.accentPurple,
  },
});
