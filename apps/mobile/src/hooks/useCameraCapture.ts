/**
 * Hook for capturing photos during security events using expo-camera.
 * Consumers attach the returned `cameraRef` to an expo-camera <Camera> element.
 */

import { useState, useCallback, useRef } from "react";
import { useCameraPermissions } from "expo-camera";
import { Alert, Platform } from "react-native";
import * as FileSystem from "expo-file-system";

export function useCameraCapture() {
  const [permission, requestPermission] = useCameraPermissions();
  const [isAvailable, setIsAvailable] = useState<boolean | null>(null);
  const cameraRef = useRef<any>(null);

  const checkAvailability = useCallback(async () => {
    if (Platform.OS !== "android") {
      setIsAvailable(false);
      return false;
    }
    setIsAvailable(true);
    return true;
  }, []);

  const requestCameraPermission = useCallback(async () => {
    const granted = await requestPermission();
    return granted.status === "granted";
  }, [requestPermission]);

  const capturePhoto = useCallback(async (): Promise<string | null> => {
    if (!cameraRef.current) {
      Alert.alert("Camera unavailable", "Camera reference not attached.");
      return null;
    }
    const granted = await requestCameraPermission();
    if (!granted) {
      Alert.alert("Camera permission required", "Please grant camera permission to capture evidence.");
      return null;
    }

    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.85,
        base64: false,
        exif: true,
      });
      return photo.uri;
    } catch (error) {
      console.error("Capture failed:", error);
      Alert.alert("Capture failed", "Unable to capture photo evidence.");
      return null;
    }
  }, [cameraRef, requestCameraPermission]);

  const savePhotoToAppStorage = useCallback(async (
    sourceUri: string,
    eventId: string
  ): Promise<string | null> => {
    try {
      const dir = `${FileSystem.documentDirectory}evidence/`;
      await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
      const fileName = `${eventId}_${Date.now()}.jpg`;
      const dest = `${dir}${fileName}`;
      await FileSystem.copyAsync({ from: sourceUri, to: dest });
      return dest;
    } catch (error) {
      console.error("Save photo failed:", error);
      return null;
    }
  }, []);

  return {
    permission,
    isAvailable,
    cameraRef,
    checkAvailability,
    requestCameraPermission,
    capturePhoto,
    savePhotoToAppStorage,
  };
}
