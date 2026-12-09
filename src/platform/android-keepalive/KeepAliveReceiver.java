package com.gateauto.app.keepalive;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.PowerManager;
import android.util.Log;

/**
 * Alarm / SCREEN_ON / cooldown: refresh Play fences (INITIAL_TRIGGER 0) and
 * poll/open in this process. Samsung often never delivers ENTER while locked —
 * pollNearby is the recover path (fresh GPS if last-loc is stale, inside user
 * radius + auto-on + cooldown + listed car if BT-required). Never start a
 * location FGS from here.
 */
public class KeepAliveReceiver extends BroadcastReceiver {
  private static final String TAG = "GateAutoKeepAlive";
  /** Keep the CPU up long enough for a High GPS sample while locked. */
  private static final long RECOVER_WAKELOCK_MS = 20_000L;

  @Override
  public void onReceive(Context context, Intent intent) {
    if (context == null) return;
    String action = intent != null ? intent.getAction() : null;
    boolean alarm = KeepAliveScheduler.ACTION_ALARM.equals(action);
    boolean cooldown = KeepAliveScheduler.ACTION_COOLDOWN.equals(action);
    boolean holdPulse = KeepAliveScheduler.ACTION_HOLD_PULSE.equals(action);
    if (alarm) {
      KeepAliveScheduler.scheduleNext(context, KeepAliveScheduler.backupDelay(context));
      AutoOpenLog.alarm(context);
    }
    if (!KeepAlivePrefs.isArmed(context)) return;
    // Any armed wake: hold the (possibly cold-started) process with a
    // non-location FGS so LMK cannot evict it back to cached/empty between
    // arrivals. Never starts a location FGS from the background.
    HoldService.ensure(context);
    if (holdPulse) {
      String deviceId =
        intent != null
          ? intent.getStringExtra(KeepAliveScheduler.EXTRA_DEVICE_ID)
          : null;
      runHoldPulse(goAsync(), context, deviceId);
      return;
    }
    if (cooldown) {
      runNative(goAsync(), context, "cooldown", false);
      return;
    }
    // The alarm is the backup when GPS has stopped. It already waits a full
    // minute between fires. Throttling it dropped that check, so a gate
    // crossed in the gap stayed closed until the app was opened. Screen-on
    // wakes are still throttled.
    if (!alarm && KeepAliveScheduler.shouldThrottle(context)) {
      Log.i(TAG, "skip sync (" + action + ") — throttled");
      GateAutoTelemetry.keepaliveTick(context, "skip");
      return;
    }
    KeepAlivePrefs.markRun(context);
    runNative(
      goAsync(),
      context,
      alarm ? "alarm" : (action != null ? action : "unknown"),
      true
    );
  }

  /** One GPS check right after boot. Does not start the location service. */
  public static void bootPoll(Context context) {
    if (context == null || !KeepAlivePrefs.isArmed(context)) return;
    if (!LocationDemand.needsPlayFences(context)) return;
    final Context app = context.getApplicationContext();
    new Thread(
      () -> {
        PowerManager.WakeLock wakeLock = acquireRecoverWakeLock(app);
        try {
          Log.i(TAG, "native recover (boot)");
          AutoOpenLog.boot(app);
          PalGateNativeOpen.pollNearby(app, "recover");
        } finally {
          releaseWakeLock(wakeLock);
        }
      },
      "gateauto-boot-poll"
    ).start();
  }

  static void startSync(Context context, String reason) {
    if (!KeepAlivePrefs.isArmed(context)) return;
    HoldService.ensure(context);
    if (KeepAliveScheduler.shouldThrottle(context)) {
      Log.i(TAG, "skip sync (" + reason + ") — throttled");
      GateAutoTelemetry.keepaliveTick(context, "skip");
      return;
    }
    KeepAlivePrefs.markRun(context);
    Log.i(TAG, "native recover (" + reason + ")");
    final Context app = context.getApplicationContext();
    new Thread(
      () -> {
        PowerManager.WakeLock wakeLock = acquireRecoverWakeLock(app);
        try {
          recoverIfDemanded(app, true);
        } finally {
          releaseWakeLock(wakeLock);
        }
      },
      "gateauto-screen"
    ).start();
  }

  private static void runHoldPulse(
    PendingResult pending,
    Context context,
    String deviceId
  ) {
    Log.i(TAG, "native hold pulse " + deviceId);
    final Context app = context.getApplicationContext();
    new Thread(
      () -> {
        try {
          PalGateNativeOpen.pulseHold(app, deviceId);
        } finally {
          finishPending(pending);
        }
      },
      "gateauto-hold"
    ).start();
  }

  private static void runNative(
    PendingResult pending,
    Context context,
    String reason,
    boolean reregister
  ) {
    Log.i(TAG, "native recover (" + reason + ")");
    final Context app = context.getApplicationContext();
    new Thread(
      () -> {
        PowerManager.WakeLock wakeLock = acquireRecoverWakeLock(app);
        try {
          recoverIfDemanded(app, reregister);
        } finally {
          releaseWakeLock(wakeLock);
          finishPending(pending);
        }
      },
      "gateauto-" + reason
    ).start();
  }

  private static void recoverIfDemanded(Context app, boolean reregister) {
    if (!LocationDemand.needsContinuousLocation(app)) {
      // Walking keeps the wake fence. Do not take a GPS fix on the alarm.
      if (LocationDemand.needsPlayFences(app)) {
        if (reregister) GeofenceRegistrar.refresh(app);
        // Locked Samsung often never delivers ENTER. Poll anyway. Do not
        // start a location service from here.
        PalGateNativeOpen.pollNearby(app, "recover");
        return;
      }
      if (LocationDemand.quietHold(app)) {
        // No GPS. Prime the car read so a connect discovered on this wake
        // can poll once from LocationDemand. A frozen Xiaomi can miss the
        // connect broadcast, so the sync below is what notices the car.
        Log.i(TAG, "quiet hold — car not connected yet");
        CarBluetoothState.prime(app);
        LocationDemand.sync(app, false);
        return;
      }
      Log.i(TAG, "native recover skip — waiting for listed car Bluetooth");
      CarBluetoothState.prime(app);
      LocationDemand.sync(app, false);
      return;
    }
    if (reregister) {
      GeofenceRegistrar.refresh(app);
    }
    PalGateNativeOpen.pollNearby(app, "recover");
    // Location service down: bring the backup stream back if it stopped too.
    if (!MonitoringService.isForeground()) {
      ApproachSampler.startBackup(app);
    }
    // Car connected, location service down (locked phone, reboot, or the
    // connect came while the app was closed). Keep a stream going so the
    // open does not wait for the next alarm.
    if (!MonitoringService.isRunning()
      && LocationDemand.listedCarConnectedForAutoGates(app)) {
      ApproachSampler.startForCar(app);
    }
  }

  private static PowerManager.WakeLock acquireRecoverWakeLock(Context context) {
    try {
      PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
      if (pm == null) return null;
      PowerManager.WakeLock wl =
        pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "GateAuto:recoverGps");
      wl.setReferenceCounted(false);
      wl.acquire(RECOVER_WAKELOCK_MS);
      return wl;
    } catch (Exception e) {
      Log.w(TAG, "recover wakelock acquire failed", e);
      return null;
    }
  }

  /** finish() is safe off the main looper. Posting it there stalled cold wakes. */
  private static void finishPending(PendingResult pending) {
    if (pending == null) return;
    try {
      pending.finish();
    } catch (Exception ignored) {
      // already finished
    }
  }

  private static void releaseWakeLock(PowerManager.WakeLock wakeLock) {
    if (wakeLock == null) return;
    try {
      if (wakeLock.isHeld()) wakeLock.release();
    } catch (Exception ignored) {
      // ignore
    }
  }
}
