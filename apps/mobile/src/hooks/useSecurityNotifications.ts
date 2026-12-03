/**
 * Hook for push and local notifications using expo-notifications.
 * Used to alert the user of security events.
 */

import { useState, useEffect, useCallback } from "react";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export function useSecurityNotifications() {
  const [granted, setGranted] = useState<boolean | null>(null);

  useEffect(() => {
    if (Platform.OS !== "android") {
      setGranted(false);
      return;
    }
    (async () => {
      const { status: existing } = await Notifications.getPermissionsAsync();
      const final = existing === "granted" ? existing : (await Notifications.requestPermissionsAsync()).status;
      setGranted(final === "granted");
    })();
  }, []);

  const requestPermission = useCallback(async () => {
    const { status } = await Notifications.requestPermissionsAsync();
    setGranted(status === "granted");
    return status === "granted";
  }, []);

  const scheduleSecurityAlert = useCallback(async (
    title: string,
    body: string,
    data?: Record<string, string>
  ) => {
    if (!granted) {
      await requestPermission();
      if (!granted) return;
    }
    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        data,
        sound: true,
      },
      trigger: null, // immediate
    });
  }, [granted, requestPermission]);

  return {
    granted,
    requestPermission,
    scheduleSecurityAlert,
  };
}
