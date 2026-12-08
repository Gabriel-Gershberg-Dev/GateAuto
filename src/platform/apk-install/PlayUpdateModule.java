package com.gateauto.app.apkinstall;

import android.app.Activity;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.bridge.LifecycleEventListener;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.module.annotations.ReactModule;
import com.google.android.play.core.appupdate.AppUpdateInfo;
import com.google.android.play.core.appupdate.AppUpdateManager;
import com.google.android.play.core.appupdate.AppUpdateManagerFactory;
import com.google.android.play.core.appupdate.AppUpdateOptions;
import com.google.android.play.core.install.model.AppUpdateType;
import com.google.android.play.core.install.model.InstallStatus;
import com.google.android.play.core.install.model.UpdateAvailability;

/**
 * Play in-app update. Play draws the screen, then downloads and installs.
 * Sideloaded copies get "unavailable" and keep the APK update path.
 */
@ReactModule(name = PlayUpdateModule.NAME)
public class PlayUpdateModule extends ReactContextBaseJavaModule implements LifecycleEventListener {
  public static final String NAME = "GateAutoPlayUpdate";

  private AppUpdateManager manager;
  private boolean listenerAdded;
  private volatile boolean flowActive;

  public PlayUpdateModule(ReactApplicationContext reactContext) {
    super(reactContext);
    reactContext.addLifecycleEventListener(this);
  }

  @NonNull
  @Override
  public String getName() {
    return NAME;
  }

  @NonNull
  private AppUpdateManager manager() {
    if (manager == null) {
      manager = AppUpdateManagerFactory.create(getReactApplicationContext());
    }
    if (!listenerAdded) {
      listenerAdded = true;
      manager.registerListener(state -> {
        if (state.installStatus() == InstallStatus.DOWNLOADED) {
          manager.completeUpdate();
        }
      });
    }
    return manager;
  }

  /** Start Play's update screen when a newer Play build is available. */
  @ReactMethod
  public void startPlayUpdate(Promise promise) {
    Activity activity = getCurrentActivity();
    if (activity == null) {
      promise.resolve("no-activity");
      return;
    }
    activity.runOnUiThread(() -> manager().getAppUpdateInfo()
      .addOnSuccessListener(info -> {
        if (info.installStatus() == InstallStatus.DOWNLOADED) {
          manager().completeUpdate();
          promise.resolve("installing");
          return;
        }
        boolean stalled = info.updateAvailability()
          == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS;
        boolean available = info.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE;
        if ((stalled || available) && info.isUpdateTypeAllowed(AppUpdateType.IMMEDIATE)) {
          launch(info, AppUpdateType.IMMEDIATE, promise);
          return;
        }
        if (available && info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE)) {
          launch(info, AppUpdateType.FLEXIBLE, promise);
          return;
        }
        promise.resolve("unavailable");
      })
      .addOnFailureListener(error -> promise.resolve("unavailable")));
  }

  /** Continue a Play update that was already accepted. Does not open a new prompt. */
  @ReactMethod
  public void resumePlayUpdate(Promise promise) {
    if (flowActive) {
      promise.resolve("busy");
      return;
    }
    Activity activity = getCurrentActivity();
    if (activity == null) {
      promise.resolve("no-activity");
      return;
    }
    activity.runOnUiThread(() -> manager().getAppUpdateInfo()
      .addOnSuccessListener(info -> {
        if (info.installStatus() == InstallStatus.DOWNLOADED) {
          manager().completeUpdate();
          promise.resolve("installing");
          return;
        }
        if (info.updateAvailability() == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS
          && info.isUpdateTypeAllowed(AppUpdateType.IMMEDIATE)) {
          launch(info, AppUpdateType.IMMEDIATE, promise);
          return;
        }
        promise.resolve("idle");
      })
      .addOnFailureListener(error -> promise.resolve("unavailable")));
  }

  private synchronized boolean claimFlow() {
    if (flowActive) return false;
    flowActive = true;
    return true;
  }

  private void launch(@NonNull AppUpdateInfo info, int type, @Nullable Promise promise) {
    Activity activity = getCurrentActivity();
    if (activity == null || !claimFlow()) {
      if (promise != null) promise.resolve(activity == null ? "no-activity" : "busy");
      return;
    }
    manager()
      .startUpdateFlow(info, activity, AppUpdateOptions.newBuilder(type).build())
      .addOnSuccessListener(result -> {
        flowActive = false;
        if (promise == null) return;
        if (result != null && result == Activity.RESULT_CANCELED) {
          promise.resolve("dismissed");
        } else if (result != null && result == Activity.RESULT_OK) {
          promise.resolve("accepted");
        } else {
          promise.resolve("failed");
        }
      })
      .addOnFailureListener(error -> {
        flowActive = false;
        if (promise != null) promise.resolve("failed");
      });
  }

  @Override
  public void onHostResume() {
    if (flowActive) return;
    Activity activity = getCurrentActivity();
    if (activity == null) return;
    activity.runOnUiThread(() -> manager().getAppUpdateInfo()
      .addOnSuccessListener(info -> {
        if (flowActive) return;
        if (info.installStatus() == InstallStatus.DOWNLOADED) {
          manager().completeUpdate();
          return;
        }
        if (info.updateAvailability() == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS
          && info.isUpdateTypeAllowed(AppUpdateType.IMMEDIATE)) {
          launch(info, AppUpdateType.IMMEDIATE, null);
        }
      })
      .addOnFailureListener(error -> {
      }));
  }

  @Override
  public void onHostPause() {}

  @Override
  public void onHostDestroy() {}
}
