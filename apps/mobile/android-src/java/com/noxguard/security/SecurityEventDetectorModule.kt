package com.noxguard.security

import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.os.Bundle
import android.util.Log
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * SecurityEventDetectorModule — native Android module for supported failed unlock detection.
 *
 * IMPORTANT LIMITATIONS (documented honestly, not faked):
 * - Android does not provide a public, reliable API for third-party apps to detect
 *   failed device unlock attempts. Reliable detection generally requires the app to
 *   be set as device admin and to observe device-admin password callbacks, which are
 *   restricted on many devices/versions/OEMs and may not fire for biometric unlock.
 * - This module reports unsupported devices honestly: [checkCompatibility] returns
 *   supported = false when device-admin is unavailable.
 * - It does NOT implement a fake lock screen, does NOT use AccessibilityService, and
 *   does NOT collect the user's PIN/password/pattern.
 */
class SecurityEventDetectorModule : Module() {

  override fun definition() = ModuleDefinition {
    Name("NOXSecurityEventDetector")
    Events("onSecurityEvent")

    OnCreate {
      SecurityEventBridge.shared.setEventSender { name, body ->
        sendEvent(name, body.toBundle())
      }
    }

    AsyncFunction("checkCompatibility") { promise: Promise ->
      val context = appContext.reactContext
      if (context == null) {
        promise.resolve(mapOf(
          "supported" to false,
          "deviceAdminAvailable" to false,
          "reason" to "Android context is not available."
        ))
        return@AsyncFunction
      }
      val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
      val adminReceiver = ComponentName(context, NoxDeviceAdminReceiver::class.java)
      val isDeviceOwner = dpm.isDeviceOwnerApp(context.packageName)
      val isProfileOwner = dpm.isProfileOwnerApp(context.packageName)
      val isAdminActive = dpm.isAdminActive(adminReceiver)
      val supported = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P &&
        (isDeviceOwner || isProfileOwner || isAdminActive)

      promise.resolve(mapOf(
        "supported" to supported,
        "deviceAdminAvailable" to true,
        "isDeviceOwner" to isDeviceOwner,
        "isProfileOwner" to isProfileOwner,
        "isAdminActive" to isAdminActive,
        "sdkInt" to Build.VERSION.SDK_INT,
        "reason" to if (supported) null else "Failed unlock detection requires device-admin privileges and is not available on this device."
      ))
    }

    AsyncFunction("requestRequiredPrivileges") { promise: Promise ->
      promise.resolve(mapOf(
        "requiresDeviceAdmin" to true,
        "message" to "Enable NOX Guard as device admin in Settings to unlock failed-unlock detection."
      ))
    }

    AsyncFunction("startMonitoring") { promise: Promise ->
      val context = appContext.reactContext
      if (context == null) {
        promise.resolve(mapOf("started" to false, "reason" to "Android context is not available."))
        return@AsyncFunction
      }
      val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
      val adminReceiver = ComponentName(context, NoxDeviceAdminReceiver::class.java)
      val active = dpm.isAdminActive(adminReceiver)
      if (!active) {
        promise.resolve(mapOf("started" to false, "reason" to "Device admin not active"))
        return@AsyncFunction
      }
      SecurityEventBridge.shared.setMonitoringActive(true)
      SecurityEventBridge.shared.registerReceiver(context)
      promise.resolve(mapOf("started" to true))
    }

    AsyncFunction("stopMonitoring") { promise: Promise ->
      val context = appContext.reactContext
      if (context != null) {
        SecurityEventBridge.shared.unregisterReceiver(context)
      }
      SecurityEventBridge.shared.setMonitoringActive(false)
      promise.resolve(mapOf("stopped" to true))
    }

    AsyncFunction("getMonitoringStatus") { promise: Promise ->
      promise.resolve(mapOf("active" to SecurityEventBridge.shared.isMonitoringActive))
    }
  }

  companion object {
    private const val TAG = "SecurityEventDetector"

    /**
     * Convert a plain map (produced by the JS-facing event payload) into an Android
     * [Bundle] as required by [Module.sendEvent].
     */
    private fun Map<String, Any?>.toBundle(): Bundle {
      val bundle = Bundle()
      forEach { (key, value) ->
        when (value) {
          null -> bundle.putString(key, null)
          is String -> bundle.putString(key, value)
          is Int -> bundle.putInt(key, value)
          is Long -> bundle.putLong(key, value)
          is Boolean -> bundle.putBoolean(key, value)
          is Double -> bundle.putDouble(key, value)
          is Float -> bundle.putFloat(key, value)
          else -> bundle.putString(key, value.toString())
        }
      }
      return bundle
    }
  }
}
