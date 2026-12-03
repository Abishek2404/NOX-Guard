package com.noxguard.security

import android.app.admin.DeviceAdminReceiver
import android.content.Context
import android.content.Intent
import android.os.UserHandle
import android.util.Log
import android.widget.Toast

/**
 * NoxDeviceAdminReceiver — device-admin receiver for NOX Guard.
 *
 * Only responds to device-admin lifecycle events. Never collects credentials,
 * PINs, passwords, or patterns.
 */
class NoxDeviceAdminReceiver : DeviceAdminReceiver() {

  override fun onEnabled(context: Context, intent: Intent) {
    super.onEnabled(context, intent)
    Log.i("NOXGuard", "Device admin enabled")
    Toast.makeText(context, "NOX Guard device admin enabled", Toast.LENGTH_SHORT).show()
  }

  override fun onDisabled(context: Context, intent: Intent) {
    super.onDisabled(context, intent)
    Log.i("NOXGuard", "Device admin disabled")
    SecurityEventBridge.shared.setMonitoringActive(false)
  }

  override fun onPasswordFailed(context: Context, intent: Intent, userHandle: UserHandle) {
    super.onPasswordFailed(context, intent, userHandle)
    // Best-effort: a failed password attempt was observed by device admin.
    // Forward to the bridge if monitoring is active.
    SecurityEventBridge.shared.reportFailedUnlock(context)
  }

  override fun onPasswordSucceeded(context: Context, intent: Intent, userHandle: UserHandle) {
    super.onPasswordSucceeded(context, intent, userHandle)
  }

  companion object {
    private const val TAG = "NoxDeviceAdminReceiver"
  }
}
