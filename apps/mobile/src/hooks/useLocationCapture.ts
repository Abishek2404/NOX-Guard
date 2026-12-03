/**
 * Hook for location capture using expo-location.
 * Requests permission only when needed, records timestamp and accuracy,
 * and avoids reporting stale locations.
 */

import { useState, useCallback } from "react";
import * as Location from "expo-location";
import { Alert, Platform } from "react-native";

interface LocationData {
  latitude: number;
  longitude: number;
  accuracy: number;
  timestamp: string;
}

const MAX_AGE_MS = 5 * 60 * 1000; // 5 minutes — locations older than this are stale

export function useLocationCapture() {
  const [isAvailable, setIsAvailable] = useState<boolean | null>(null);

  const checkAvailability = useCallback(async () => {
    if (Platform.OS !== "android") {
      setIsAvailable(false);
      return false;
    }
    setIsAvailable(true);
    return true;
  }, []);

  const requestLocationPermission = useCallback(async () => {
    let { status } = await Location.getForegroundPermissionsAsync();
    if (status !== "granted") {
      const result = await Location.requestForegroundPermissionsAsync();
      status = result.status;
    }
    return status === "granted";
  }, []);

  const isStale = useCallback((timestamp: string | Date) => {
    const t = typeof timestamp === "string" ? new Date(timestamp) : timestamp;
    return Date.now() - t.getTime() > MAX_AGE_MS;
  }, []);

  const captureLocation = useCallback(async (): Promise<LocationData | null> => {
    const granted = await requestLocationPermission();
    if (!granted) {
      Alert.alert("Location permission required", "Please grant location permission to record location evidence.");
      return null;
    }

    try {
      const location = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });

      const data: LocationData = {
        latitude: location.coords.latitude,
        longitude: location.coords.longitude,
        accuracy: location.coords.accuracy ?? 0,
        timestamp: new Date(location.timestamp).toISOString(),
      };

      if (isStale(data.timestamp)) {
        Alert.alert("Stale location", "Unable to get a fresh GPS fix.");
        return null;
      }

      return data;
    } catch (error) {
      console.error("Location capture failed:", error);
      Alert.alert("Location unavailable", "GPS is unavailable or permission was denied.");
      return null;
    }
  }, [requestLocationPermission, isStale]);

  return {
    isAvailable,
    checkAvailability,
    requestLocationPermission,
    captureLocation,
    isStale,
  };
}
