package com.noxguard.security

import android.app.admin.DevicePolicyManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.util.Log
import kotlin.Function2

/**
 * SecurityEventBridge — bridge between DeviceAdminReceiver callbacks and JavaScript.
 *
 * Holds monitoring state, the broadcast receiver, and an event sender callback.
 * The event sender is provided by SecurityEventDetectorModule during OnCreate,
 * so the bridge never needs a direct reference to the Module instance.
 *
 * This is a singleton accessed via [shared].
 */
object SecurityEventBridge {

  private var _monitoringActive = false
  private var _receiver: BroadcastReceiver? = null
  private var _eventSender: ((name: String, body: Map<String, Any?>) -> Unit)? = null

  val isMonitoringActive: Boolean
    get() = _monitoringActive

  fun setEventSender(sender: (name: String, body: Map<String, Any?>) -> Unit) {
    _eventSender = sender
  }

  fun setMonitoringActive(active: Boolean) {
    _monitoringActive = active
  }

  fun registerReceiver(context: Context) {
    unregisterReceiver(context)
    _receiver = object : BroadcastReceiver() {
      override fun onReceive(context: Context?, intent: Intent?) {
        if (!_monitoringActive) return
        val action = intent?.action
        if (action == "android.app.action.DEVICE_POLICY_MANAGER_STATE_CHANGED" ||
            action == "android.app.action.DEVICE_ADMIN_ENABLED" ||
            action == "android.app.action.DEVICE_ADMIN_DISABLED") {
          reportFailedUnlock(context)
        }
      }
    }
    val filter = IntentFilter()
    filter.addAction("android.app.action.DEVICE_POLICY_MANAGER_STATE_CHANGED")
    context.registerReceiver(_receiver, filter, Context.RECEIVER_EXPORTED)
  }

  fun unregisterReceiver(context: Context) {
    _receiver?.let {
      try {
        context.unregisterReceiver(it)
      } catch (e: Exception) {
        // Receiver may not be registered
      }
    }
    _receiver = null
  }

  /**
   * Report a failed unlock event to JavaScript listeners.
   * Called by NoxDeviceAdminReceiver.onPasswordFailed.
   */
  fun reportFailedUnlock(context: Context?) {
    if (!_monitoringActive) return
    _eventSender?.invoke("onSecurityEvent", mapOf(
      "type" to "failed_unlock",
      "timestamp" to System.currentTimeMillis(),
      "detail" to "device-admin callback received"
    ))
  }

  val shared = SecurityEventBridge
}
