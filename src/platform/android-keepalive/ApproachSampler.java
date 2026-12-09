package com.gateauto.app.keepalive;

import android.content.Context;
import android.location.Location;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;

import com.google.android.gms.location.FusedLocationProviderClient;
import com.google.android.gms.location.LocationCallback;
import com.google.android.gms.location.LocationRequest;
import com.google.android.gms.location.LocationResult;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.Priority;

/**
 * 1 Hz High GPS while approaching a pin, without starting a location FGS
 * (Samsung strips GPS if that FGS is started from the background).
 *
 * <p>Play wakes us at ~100m. This sampler watches the user's configured radius
 * so the open fires on the first fix that is actually inside 25m / 40m / …
 * instead of waiting for the next 5–30s tick. Stopped when the location
 * {@link MonitoringService} is already sampling, when we leave every detect
 * fence, on disarm, or after {@link #BURST_MAX_MS} while still inside the wake.
 */
public final class ApproachSampler {
  private static final String TAG = "GateAutoKeepAlive";
  static final long INTERVAL_MS = 1_000L;
  static final long MIN_INTERVAL_MS = 500L;
  static final long SESSION_MAX_MS = 90_000L;
  /** Keep the 1 Hz burst going while still inside the wake, then the alarm takes over. */
  static final long BURST_MAX_MS = 10 * 60 * 1000L;
  /**
   * After the listed car connects with no location service up: sample while the
   * car stays connected, up to this long. Covers the whole drive home.
   */
  static final long CAR_BURST_MAX_MS = 45 * 60 * 1000L;
  /**
   * Backup stream while the location service is gone (process killed, app
   * swiped away) and Auto-open still needs GPS. Same cadence as that service:
   * 5s far, 1 Hz near a gate. No deadline — it runs until the service is back.
   */
  static final long BACKUP_FAR_INTERVAL_MS = 5_000L;
  static final long BACKUP_FAR_MIN_MS = 2_000L;

  private static final Object LOCK = new Object();
  private static HandlerThread thread;
  private static Handler handler;
  private static FusedLocationProviderClient fused;
  private static LocationCallback callback;
  private static PowerManager.WakeLock wakeLock;
  private static long burstStartElapsed;
  private static long deadlineElapsed;
  private static Context app;
  private static int farStreak;
  /** Started by a car connect: stay on while the car is connected, even far away. */
  private static boolean carSession;
  private static boolean backupSession;
  /** The current request is the 1 Hz one. */
  private static boolean fastRequest;

  private ApproachSampler() {}

  public static void start(Context context) {
    start(context, false, false);
  }

  /**
   * The location service is not in the foreground, and it cannot be started
   * again from the background. Keep GPS going from here so leaving or reaching
   * a gate still opens before the app is opened again.
   */
  public static void startBackup(Context context) {
    if (context == null) return;
    if (!KeepAlivePrefs.isArmed(context)) return;
    if (!LocationDemand.needsContinuousLocation(context)) return;
    if (MonitoringService.isForeground()) return;
    synchronized (LOCK) {
      if (callback != null) {
        if (!backupSession) {
          backupSession = true;
          Log.i(TAG, "approach sampler now the backup stream");
        }
        return;
      }
    }
    start(context, false, true);
  }

  /**
   * Car connect wake. No location service can start from the background, so
   * this stream is the only GPS a locked phone gets on the way to the gate.
   */
  public static void startForCar(Context context) {
    start(context, true, false);
  }

  private static void start(Context context, boolean car, boolean backup) {
    if (context == null) return;
    if (!KeepAlivePrefs.isArmed(context)) return;
    if (!LocationDemand.needsPlayFences(context)) return;
    // Location FGS already at 1 Hz when near — don't double-sample. The backup
    // also runs beside a sticky restart that never reached the foreground.
    if (backup ? MonitoringService.isForeground() : MonitoringService.isRunning()) return;
    synchronized (LOCK) {
      if (callback != null) {
        if (car && !carSession) {
          carSession = true;
          deadlineElapsed = SystemClock.elapsedRealtime() + SESSION_MAX_MS;
          Log.i(TAG, "approach sampler now following the car");
        }
        // A car connect or fence wake wants 1 Hz now, not at the next far fix.
        if (!backup && backupSession && !fastRequest && handler != null) {
          handler.post(backupCadence(true));
        }
        return;
      }
      carSession = car;
      backupSession = backup;
      burstStartElapsed = SystemClock.elapsedRealtime();
      deadlineElapsed = burstStartElapsed + SESSION_MAX_MS;
      farStreak = 0;
      app = context.getApplicationContext();
      thread = new HandlerThread("gateauto-approach");
      thread.start();
      handler = new Handler(thread.getLooper());
      fused = LocationServices.getFusedLocationProviderClient(app);
      callback =
        new LocationCallback() {
          @Override
          public void onLocationResult(LocationResult result) {
            onFix(result != null ? result.getLastLocation() : null);
          }
        };
      try {
        requestLocked(!backup);
      } catch (SecurityException e) {
        Log.w(TAG, "approach sampler location denied", e);
        stopLocked();
        return;
      } catch (Exception e) {
        Log.w(TAG, "approach sampler start failed", e);
        stopLocked();
        return;
      }
      if (backup) {
        Log.i(TAG, "approach sampler backup stream — location service is down");
      } else {
        acquireWakeLock();
        Log.i(TAG, "approach sampler 1Hz high GPS for up to " + SESSION_MAX_MS + "ms");
      }
    }
    AutoOpenLog.stream(context, backup ? "backup-start" : (car ? "car-start" : "fence-start"));
  }

  /** Replaces the current request on the same callback. */
  private static void requestLocked(boolean fast) {
    if (fused == null || callback == null || thread == null) return;
    long interval = fast ? INTERVAL_MS : BACKUP_FAR_INTERVAL_MS;
    long minInterval = fast ? MIN_INTERVAL_MS : BACKUP_FAR_MIN_MS;
    LocationRequest request =
      new LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, interval)
        .setMinUpdateIntervalMillis(minInterval)
        .setMinUpdateDistanceMeters(0)
        .setWaitForAccurateLocation(false)
        .build();
    fused.requestLocationUpdates(request, callback, thread.getLooper());
    fastRequest = fast;
  }

  public static void stop() {
    synchronized (LOCK) {
      stopLocked();
    }
  }

  /** A background 1 Hz stream is running right now. */
  public static boolean isActive() {
    synchronized (LOCK) {
      return callback != null;
    }
  }

  /** The stream is standing in for a location service that is down. */
  public static boolean isBackup() {
    synchronized (LOCK) {
      return callback != null && backupSession;
    }
  }

  private static void onFix(Location loc) {
    Context ctx;
    boolean backup;
    synchronized (LOCK) {
      if (callback == null) return;
      ctx = app;
      backup = backupSession;
    }
    if (ctx == null || !KeepAlivePrefs.isArmed(ctx)) {
      stop();
      return;
    }
    if (backup ? MonitoringService.isForeground() : MonitoringService.isRunning()) {
      stop();
      return;
    }
    if (backup && !LocationDemand.needsContinuousLocation(ctx)) {
      stop();
      return;
    }
    if (loc != null) {
      PalGateNativeOpen.pollNearby(ctx, "poll", loc);
    }
    boolean near = loc != null && PalGateNativeOpen.anyWithinDetect(ctx, loc);
    boolean carStill =
      carSessionActive() && LocationDemand.listedCarConnectedForAutoGates(ctx);
    // A fence or car burst that would end while the location service is still
    // down becomes the backup stream instead of leaving no GPS at all.
    boolean backupNeeded =
      !backup
        && !MonitoringService.isForeground()
        && LocationDemand.needsContinuousLocation(ctx);
    boolean extend = false;
    synchronized (LOCK) {
      if (callback == null) return;
      if (backupSession) {
        // The listed car keeps 1 Hz for the whole drive, as a car burst does.
        boolean wantFast = near || carStill;
        if (wantFast != fastRequest && handler != null) {
          handler.post(ApproachSampler.backupCadence(wantFast));
        }
        return;
      }
      if (near || carStill) {
        farStreak = 0;
      } else {
        farStreak++;
        if (farStreak >= 3) {
          Log.i(TAG, carSession ? "approach sampler car left" : "approach sampler left detect fence");
          if (backupNeeded) {
            becomeBackupLocked(near || carStill);
            return;
          }
          stopLocked();
          return;
        }
      }
      long now = SystemClock.elapsedRealtime();
      if (now <= deadlineElapsed) return;
      long maxMs = carSession ? CAR_BURST_MAX_MS : BURST_MAX_MS;
      boolean keep =
        (near || carStill)
          && burstStartElapsed > 0
          && now - burstStartElapsed < maxMs;
      if (!keep) {
        Log.i(TAG, "approach sampler deadline");
        if (backupNeeded) {
          becomeBackupLocked(near || carStill);
          return;
        }
        stopLocked();
        return;
      }
      deadlineElapsed = now + SESSION_MAX_MS;
      extend = true;
    }
    if (extend) {
      refreshWakeLock();
      Log.i(TAG, "approach sampler still " + (near ? "near" : "driving") + " — another " + SESSION_MAX_MS + "ms");
    }
  }

  private static void becomeBackupLocked(boolean fast) {
    backupSession = true;
    farStreak = 0;
    if (wakeLock != null) {
      try {
        if (wakeLock.isHeld()) wakeLock.release();
      } catch (Exception ignored) {
        // ignore
      }
      wakeLock = null;
    }
    Log.i(TAG, "approach sampler now the backup stream");
    if (fast != fastRequest && handler != null) {
      handler.post(backupCadence(fast));
    }
  }

  private static Runnable backupCadence(boolean fast) {
    return () -> {
      synchronized (LOCK) {
        if (callback == null || !backupSession || fastRequest == fast) return;
        try {
          requestLocked(fast);
          Log.i(TAG, "approach sampler backup " + (fast ? "near 1s" : "far 5s"));
        } catch (Exception e) {
          Log.w(TAG, "approach sampler backup cadence failed", e);
        }
      }
    };
  }

  private static boolean carSessionActive() {
    synchronized (LOCK) {
      return carSession;
    }
  }

  private static void refreshWakeLock() {
    synchronized (LOCK) {
      if (wakeLock != null) {
        try {
          if (wakeLock.isHeld()) wakeLock.release();
        } catch (Exception ignored) {
          // ignore
        }
        wakeLock = null;
      }
    }
    acquireWakeLock();
  }

  private static void acquireWakeLock() {
    try {
      PowerManager pm = (PowerManager) app.getSystemService(Context.POWER_SERVICE);
      if (pm == null) return;
      wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "GateAuto:approachGps");
      wakeLock.setReferenceCounted(false);
      wakeLock.acquire(SESSION_MAX_MS);
    } catch (Exception e) {
      Log.w(TAG, "approach sampler wakelock failed", e);
      wakeLock = null;
    }
  }

  private static void stopLocked() {
    if (fused != null && callback != null) {
      try {
        fused.removeLocationUpdates(callback);
      } catch (Exception ignored) {
        // ignore
      }
    }
    callback = null;
    fused = null;
    if (wakeLock != null) {
      try {
        if (wakeLock.isHeld()) wakeLock.release();
      } catch (Exception ignored) {
        // ignore
      }
      wakeLock = null;
    }
    if (handler != null) {
      handler.removeCallbacksAndMessages(null);
      handler = null;
    }
    if (thread != null) {
      thread.quitSafely();
      thread = null;
    }
    app = null;
    farStreak = 0;
    burstStartElapsed = 0;
    carSession = false;
    backupSession = false;
    fastRequest = false;
  }
}
