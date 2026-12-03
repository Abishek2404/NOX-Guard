# NOX Guard — Android Compatibility

## Native Android implementation

The native Android security module is implemented in Kotlin under
`apps/mobile/android-src/` (the persistent source of truth tracked in git).
The Expo config plugin `apps/mobile/plugins/withSecurityEventDetector.js`
automatically wires everything into the generated `android/` directory during
`npx expo prebuild`. No manual file copying is required.

### Config plugin behavior

The `withSecurityEventDetector` config plugin performs three idempotent
operations during every `npx expo prebuild`:

1. **Copies XML resources** — `device_admin_receiver.xml` from
   `android-src/res/xml/` to `android/app/src/main/res/xml/`
2. **Configures Gradle sourceSets** — Adds `android-src/java` and
   `android-src/res` as Kotlin/resource source directories in
   `android/app/build.gradle`, so Kotlin sources compile directly from
   `android-src/` without being copied into the generated directory.
3. **Registers the DeviceAdminReceiver** — Adds the
   `NoxDeviceAdminReceiver` declaration to
   `android/app/src/main/AndroidManifest.xml`, skipping if already present.

All operations are idempotent: safe to run after `npx expo prebuild --clean`
or on an existing `android/` directory without creating duplicates.

### Files

| File | Purpose |
|---|---|
| `android-src/java/com/noxguard/security/SecurityEventDetectorModule.kt` | Expo native module — checkCompatibility, requestRequiredPrivileges, startMonitoring, stopMonitoring, getMonitoringStatus |
| `android-src/java/com/noxguard/security/SecurityEventBridge.kt` | Bridge between DeviceAdminReceiver callbacks and JavaScript events |
| `android-src/java/com/noxguard/security/NoxDeviceAdminReceiver.kt` | DeviceAdminReceiver — handles onPasswordFailed, onEnabled, onDisabled |
| `android-src/res/xml/device_admin_receiver.xml` | Device-admin metadata (uses-policies: limit-password, watch-login, reset-password) |
| `apps/mobile/plugins/withSecurityEventDetector.js` | Expo config plugin — auto-wires native module during prebuild |
| `apps/mobile/src/services/securityEventDetector.ts` | TypeScript abstraction over the native module |

### SecurityEventDetector abstraction (TypeScript)

`apps/mobile/src/services/securityEventDetector.ts` exposes:

- `checkCompatibility()` — returns `{ supported, reason, sdkInt, isDeviceOwner, isProfileOwner, isAdminActive }`
- `requestRequiredPrivileges()` — signals device-admin setup is needed
- `startMonitoring()` — begins monitoring (requires active device admin)
- `stopMonitoring()` — stops monitoring
- `getMonitoringStatus()` — returns `{ active: boolean }`
- `addSecurityEventListener(listener)` — subscribes to `onSecurityEvent` events

### Native module name alignment

The Kotlin module registers as `NOXSecurityEventDetector` (via
`Name("NOXSecurityEventDetector")` in `ModuleDefinition`), and TypeScript
accesses it via `NativeModulesProxy.NOXSecurityEventDetector`. These names
must match.

## Failed unlock detection

Android does not provide a public, reliable API for third-party apps to detect
failed device unlock attempts. Reliable detection generally requires a device
owner / device-admin app with `setPasswordFailedCallback` or monitoring
`DeviceAdminReceiver` password-related callbacks, which:

- Require the app to be set as device admin (user consent, explicit setup).
- Are restricted on many devices and Android versions.
- May not fire on all OEMs or with biometric unlock.
- Are subject to background execution limits and reboot behavior.

Because of this, NOX Guard:

- Reports compatibility honestly: unsupported devices show
  "Failed unlock detection is not supported on this device."
- Never fakes a successful protection status.
- Never implements a fake lock screen.
- Never uses AccessibilityService to observe other apps.

## Background execution

Android restricts background camera access, location, and services:

- Background camera capture is prohibited on many Android versions; NOX Guard
  captures photo/location **only after** a supported security event, in the
  foreground or via an allowed foreground service.
- No continuous recording.
- No secret audio/video activation.
- Reboot handling: device-admin apps can listen for `BOOT_COMPLETED`, but
  monitoring may not resume reliably on all devices.

## Unsupported device behavior

When a feature is not supported, the dashboard and onboarding show a clear
explanation rather than a fake status. The app still offers photo capture,
location, and email alerts where those individual features are supported.

## What NOX Guard cannot do

- Prevent factory reset or shutdown.
- Guarantee detection of every failed unlock on every device.
- Operate reliably without the user granting required permissions.

## Features requiring physical-device testing

The following cannot be verified without a physical Android device:

1. Device-admin activation flow (user must manually enable in Settings)
2. `onPasswordFailed` callback firing on failed unlock attempts
3. Background event delivery after device reboot
4. Camera capture triggered by device-admin callback
5. Event deduplication under rapid failed attempts
6. Native-to-JavaScript event delivery timing

## Expo Go limitation

Native Android security modules do NOT work in Expo Go. Use a development build:

```bash
npx expo prebuild --clean --no-install
npx expo run:android
# or
npx eas build --platform android --profile development
```

## Known issues

1. **No internet access** — Gradle cannot download Maven plugins, so `./gradlew assembleDebug`
   cannot be run in this environment. A physical device/emulator with network access
   is required for the full Android build.
2. **No physical Android device** — Native security features (device-admin,
   failed-unlock detection) require physical device testing.
3. **No AVD configured** — An Android emulator is available (system image at
   `D:\AndroidSDK\system-images\android-37.0\google_apis_playstore\x86_64`) but
   no AVD device definition exists.
4. Device-admin activation requires manual user interaction in Android Settings
   and cannot be automated in tests.
5. Failed-unlock detection via `onPasswordFailed` is OEM-dependent and may not
   fire on all devices.

## Build commands (verified)

```bash
# From apps/mobile/
npx expo prebuild --clean --no-install   # PASS - regenerates android/ and auto-wires native module
npx expo prebuild --no-install            # PASS - idempotent on existing android/
npx tsc --noEmit                          # PASS - TypeScript typecheck
npm test                                  # PASS - 16/16 unit tests pass
```

Android APK build (`./gradlew assembleDebug`) now PASSES and produces
`apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk` (~152 MB),
including after `npx expo prebuild --clean`. Installation and launch require a
connected, authorized Android device via `adb install -r`.
