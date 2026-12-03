/**
 * Login screen — one app, role-aware experience.
 *
 * The signed-in role is decided by the backend and returned in the session.
 * Customers claim devices from the activation screen using an activation ID
 * and a one-time SMS code verified by the backend.
 */

import { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { NoxText, PrimaryButton } from "@/components";
import { useSessionStore } from "@/stores/sessionStore";
import { homeRouteForRole } from "@/utils/roleRouting";
import { theme } from "@/utils/theme";

const { colors, spacing, radius, typography } = theme;

export default function Login() {
  const router = useRouter();
  const { token, user, login, isLoading, error, clearError } = useSessionStore();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");

  useEffect(() => {
    if (token && user) {
      router.replace(homeRouteForRole(user.role));
    }
  }, [router, token, user]);

  const handleSubmit = async () => {
    clearError();
    try {
      const signedIn = await login(identifier, password);
      router.replace(homeRouteForRole(signedIn.role));
    } catch {
      // The store exposes the error message inline.
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.brand}>
          <View style={styles.logoBox} />
          <NoxText variant="h1">NOX Guard</NoxText>
          <NoxText variant="body" color={colors.textSecondary} style={styles.tagline}>
            One app. Role-based theft protection.
          </NoxText>
        </View>

        <View style={styles.card}>
          <NoxText variant="h3" style={styles.cardTitle}>
            Sign in
          </NoxText>
          <NoxText variant="small" color={colors.textSecondary} style={styles.cardSubtitle}>
            Use your email or the salesperson ID issued by your administrator.
          </NoxText>

          <NoxText variant="caption" color={colors.textMuted} style={styles.label}>
            EMAIL OR SALESPERSON ID
          </NoxText>
          <TextInput
            value={identifier}
            onChangeText={setIdentifier}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            placeholder="you@example.com or SP-XXXXXXXX"
            placeholderTextColor={colors.textMuted}
            style={styles.input}
            editable={!isLoading}
          />

          <NoxText variant="caption" color={colors.textMuted} style={styles.label}>
            PASSWORD
          </NoxText>
          <TextInput
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            placeholder="Your password"
            placeholderTextColor={colors.textMuted}
            style={styles.input}
            editable={!isLoading}
            onSubmitEditing={handleSubmit}
          />

          {error ? (
            <NoxText variant="small" color={colors.error} style={styles.error}>
              {error}
            </NoxText>
          ) : null}

          <PrimaryButton
            title="Sign in"
            onPress={handleSubmit}
            loading={isLoading}
            disabled={!identifier.trim() || !password}
            style={styles.submit}
          />
        </View>

        <NoxText variant="caption" color={colors.textMuted} style={styles.footer}>
          Accounts are issued by NOX Guard administrators. Keep the activation
          ID and SMS code sent for your device private — NOX Guard staff never
          ask for them.
        </NoxText>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  container: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: spacing.xl,
    paddingTop: Platform.OS === "android" ? 24 : 48,
    paddingBottom: spacing.xxxl,
  },
  brand: { alignItems: "center", marginBottom: spacing.xxxl },
  logoBox: {
    width: 64,
    height: 64,
    borderRadius: radius.xl,
    backgroundColor: colors.accentPurple,
    marginBottom: spacing.lg,
  },
  tagline: { marginTop: spacing.sm, textAlign: "center" },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.xl,
  },
  cardTitle: { marginBottom: spacing.xs },
  cardSubtitle: { marginBottom: spacing.xl },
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
    marginBottom: spacing.lg,
  },
  error: { marginBottom: spacing.md },
  submit: { marginTop: spacing.sm },
  footer: { marginTop: spacing.xl, textAlign: "center" },
});
