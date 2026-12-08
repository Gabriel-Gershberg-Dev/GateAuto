package com.gateauto.app.car;

import android.content.Context;
import android.text.SpannableString;
import android.text.Spanned;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.car.app.model.CarColor;
import androidx.car.app.model.ForegroundCarColorSpan;

import com.gateauto.app.keepalive.GeofenceRegistrar;
import com.gateauto.app.keepalive.KeepAlivePrefs;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/** Shared gate entries, visible/hidden split, and HUD text styling for Android Auto. */
final class CarGateModel {
  static final int NAME_MAX_GRID = 20;
  static final int NAME_MAX_LIST = 28;

  static final class GateEntry {
    final String id;
    final String name;

    GateEntry(String id, String name) {
      this.id = id;
      this.name = name;
    }
  }

  static final class GateSplit {
    final List<GateEntry> visible;
    final List<GateEntry> hidden;

    GateSplit(List<GateEntry> visible, List<GateEntry> hidden) {
      this.visible = visible;
      this.hidden = hidden;
    }

    int totalCount() {
      return visible.size() + hidden.size();
    }
  }

  private CarGateModel() {}

  @NonNull
  static GateSplit loadSplit(@NonNull Context context) {
    List<GateEntry> visible = new ArrayList<>();
    List<GateEntry> hidden = new ArrayList<>();
    JSONArray gates = GeofenceRegistrar.regionsArray(context);
    if (gates == null) return new GateSplit(visible, hidden);
    Set<String> hiddenIds = KeepAlivePrefs.carHiddenGateIds(context);
    for (int i = 0; i < gates.length(); i++) {
      JSONObject gate = gates.optJSONObject(i);
      if (gate == null) continue;
      String id = gate.optString("id", "").trim();
      String deviceId = gate.optString("deviceId", "").trim();
      if (id.isEmpty() || deviceId.isEmpty()) continue;
      GateEntry entry = new GateEntry(id, GeofenceRegistrar.displayLabel(gate));
      if (hiddenIds.contains(id)) {
        hidden.add(entry);
      } else {
        visible.add(entry);
      }
    }
    return new GateSplit(visible, hidden);
  }

  @NonNull
  static String truncateName(@Nullable String name, int max) {
    if (name == null) return "Gate";
    String t = name.trim();
    if (t.isEmpty()) return "Gate";
    if (t.length() <= max) return t;
    return t.substring(0, Math.max(1, max - 3)).trim() + "...";
  }

  @NonNull
  static CharSequence colored(@NonNull String text, @NonNull CarColor color) {
    SpannableString span = new SpannableString(text);
    span.setSpan(
      ForegroundCarColorSpan.create(color),
      0,
      text.length(),
      Spanned.SPAN_EXCLUSIVE_EXCLUSIVE
    );
    return span;
  }

  @NonNull
  static String shortError(@Nullable String error) {
    if (error == null) return "Open failed";
    String t = error.trim();
    if (t.isEmpty()) return "Open failed";
    int nl = t.indexOf('\n');
    if (nl > 0) t = t.substring(0, nl).trim();
    if (t.length() > 80) t = t.substring(0, 79).trim() + "...";
    return t;
  }
}
