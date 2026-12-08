package com.gateauto.app.car;

import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.car.app.CarContext;
import androidx.car.app.CarToast;
import androidx.car.app.Screen;
import androidx.car.app.model.Action;
import androidx.car.app.model.ActionStrip;
import androidx.car.app.model.ItemList;
import androidx.car.app.model.ListTemplate;
import androidx.car.app.model.MessageTemplate;
import androidx.car.app.model.Row;
import androidx.car.app.model.SectionedItemList;
import androidx.car.app.model.Template;
import androidx.car.app.model.Toggle;
import androidx.lifecycle.DefaultLifecycleObserver;
import androidx.lifecycle.LifecycleOwner;

import com.gateauto.app.keepalive.KeepAlivePrefs;
import com.gateauto.app.keepalive.PalGateNativeOpen;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;

/**
 * Unified Hidden & Hide-Selection screen for Android Auto.
 *
 * <p>Top section lists gates already hidden (tap a gate to open it directly, or tap its
 * Show button to unhide). Bottom section lists visible gates with multi-select switches
 * so drivers can hide multiple gates in one place without rows jumping around.
 */
public class CarHiddenGatesScreen extends Screen {
  private static final String TAG = "GateAutoCar";
  private static final long RESTORE_MS = 1800L;
  private static final Executor OPEN_EXEC = Executors.newSingleThreadExecutor();

  private enum Tile {
    IDLE,
    OPENING,
    OPENED
  }

  private final Handler handler = new Handler(Looper.getMainLooper());
  private final Map<String, Tile> tiles = new HashMap<>();
  private final List<String> topOrder = new ArrayList<>();
  private final List<String> bottomOrder = new ArrayList<>();
  private boolean orderInitialized = false;
  private volatile boolean active = true;

  public CarHiddenGatesScreen(@NonNull CarContext carContext) {
    super(carContext);
    getLifecycle()
      .addObserver(
        new DefaultLifecycleObserver() {
          @Override
          public void onDestroy(@NonNull LifecycleOwner owner) {
            active = false;
            handler.removeCallbacksAndMessages(null);
          }
        }
      );
  }

  @NonNull
  @Override
  public Template onGetTemplate() {
    return buildTemplate();
  }

  @NonNull
  private Template buildTemplate() {
    CarGateModel.GateSplit split = CarGateModel.loadSplit(getCarContext());
    if (split.totalCount() == 0) {
      return new MessageTemplate.Builder("No gates yet.")
        .setTitle("Hidden gates")
        .setIcon(CarHudArtwork.hiddenVaultCard(0))
        .setHeaderAction(Action.BACK)
        .build();
    }

    Map<String, CarGateModel.GateEntry> byId = new HashMap<>();
    for (CarGateModel.GateEntry g : split.hidden) byId.put(g.id, g);
    for (CarGateModel.GateEntry g : split.visible) byId.put(g.id, g);

    Set<String> hiddenIds = new LinkedHashSet<>();
    for (CarGateModel.GateEntry g : split.hidden) hiddenIds.add(g.id);

    if (!orderInitialized) {
      orderInitialized = true;
      for (CarGateModel.GateEntry g : split.hidden) topOrder.add(g.id);
      for (CarGateModel.GateEntry g : split.visible) bottomOrder.add(g.id);
    } else {
      // Keep any newly synced gates in the bottom list without disturbing existing order.
      for (CarGateModel.GateEntry g : split.visible) {
        if (!topOrder.contains(g.id) && !bottomOrder.contains(g.id)) {
          bottomOrder.add(g.id);
        }
      }
      for (CarGateModel.GateEntry g : split.hidden) {
        if (!topOrder.contains(g.id) && !bottomOrder.contains(g.id)) {
          topOrder.add(g.id);
        }
      }
    }

    List<CarGateModel.GateEntry> topGates = new ArrayList<>();
    for (String id : topOrder) {
      CarGateModel.GateEntry g = byId.get(id);
      if (g != null && hiddenIds.contains(id)) topGates.add(g);
    }

    List<CarGateModel.GateEntry> bottomGates = new ArrayList<>();
    for (String id : bottomOrder) {
      CarGateModel.GateEntry g = byId.get(id);
      if (g != null) bottomGates.add(g);
    }
    // Any gate that was unhidden from top moves cleanly into bottom so user can re-toggle if desired.
    for (String id : topOrder) {
      CarGateModel.GateEntry g = byId.get(id);
      if (g != null && !hiddenIds.contains(id)) bottomGates.add(g);
    }

    int hiddenCount = hiddenIds.size();
    String title = hiddenCount > 0 ? "Hidden (" + hiddenCount + ")" : "Hide gates";
    ActionStrip strip = hiddenCount > 0 ? makeStrip() : null;

    boolean supportsRowAction = getCarContext().getCarAppApiLevel() >= 6;
    if (supportsRowAction) {
      try {
        return buildListTemplate(title, strip, topGates, bottomGates, hiddenIds, true);
      } catch (RuntimeException e) {
        Log.w(TAG, "hidden list with row actions failed, falling back to toggles", e);
      }
    }
    return buildListTemplate(title, strip, topGates, bottomGates, hiddenIds, false);
  }

  @NonNull
  private Template buildListTemplate(
    @NonNull String title,
    @Nullable ActionStrip strip,
    @NonNull List<CarGateModel.GateEntry> topGates,
    @NonNull List<CarGateModel.GateEntry> bottomGates,
    @NonNull Set<String> hiddenIds,
    boolean allowRowAction
  ) {
    ListTemplate.Builder b =
      new ListTemplate.Builder()
        .setTitle(title)
        .setHeaderAction(Action.BACK);
    if (strip != null) {
      b.setActionStrip(strip);
    }

    if (!topGates.isEmpty() && !bottomGates.isEmpty()) {
      ItemList.Builder hiddenList = new ItemList.Builder();
      for (CarGateModel.GateEntry gate : topGates) {
        hiddenList.addItem(
          allowRowAction ? hiddenOpenableRow(gate) : toggleHideRow(gate, true)
        );
      }
      b.addSectionedList(
        SectionedItemList.create(hiddenList.build(), "Hidden (" + topGates.size() + ")")
      );

      ItemList.Builder hidePicker = new ItemList.Builder();
      for (CarGateModel.GateEntry gate : bottomGates) {
        hidePicker.addItem(toggleHideRow(gate, hiddenIds.contains(gate.id)));
      }
      b.addSectionedList(SectionedItemList.create(hidePicker.build(), "Hide from home"));
    } else if (!topGates.isEmpty()) {
      ItemList.Builder hiddenList = new ItemList.Builder();
      for (CarGateModel.GateEntry gate : topGates) {
        hiddenList.addItem(
          allowRowAction ? hiddenOpenableRow(gate) : toggleHideRow(gate, true)
        );
      }
      b.setSingleList(hiddenList.build());
    } else {
      ItemList.Builder hidePicker = new ItemList.Builder();
      for (CarGateModel.GateEntry gate : bottomGates) {
        hidePicker.addItem(toggleHideRow(gate, hiddenIds.contains(gate.id)));
      }
      b.setSingleList(hidePicker.build());
    }

    return b.build();
  }

  @NonNull
  private ActionStrip makeStrip() {
    return new ActionStrip.Builder()
      .addAction(
        new Action.Builder()
          .setTitle("Show all")
          .setIcon(CarHudArtwork.showAllIcon())
          .setOnClickListener(this::onShowAll)
          .build()
      )
      .build();
  }

  /** Hidden gate row: tap row to open directly; tap right-side eye button to unhide. */
  @NonNull
  private Row hiddenOpenableRow(@NonNull CarGateModel.GateEntry gate) {
    Tile tile = tileOf(gate.id);
    String title = CarGateModel.truncateName(gate.name, CarGateModel.NAME_MAX_LIST);

    CarHudArtwork.CardStyle style;
    CharSequence subtitle;
    if (tile == Tile.OPENING) {
      style = CarHudArtwork.CardStyle.OPENING;
      subtitle = CarGateModel.colored("Opening...", CarHudArtwork.HUD_CYAN);
    } else if (tile == Tile.OPENED) {
      style = CarHudArtwork.CardStyle.OPENED;
      subtitle = CarGateModel.colored("Opened", CarHudArtwork.HUD_EMERALD);
    } else {
      style = CarHudArtwork.CardStyle.HIDDEN;
      subtitle = CarGateModel.colored("Tap to open", CarHudArtwork.HUD_MUTED);
    }

    Action unhideAction =
      new Action.Builder()
        .setIcon(CarHudArtwork.rowUnhideIcon())
        .setOnClickListener(() -> onSetHidden(gate.id, false))
        .build();

    Row.Builder row =
      new Row.Builder()
        .setTitle(title)
        .addText(subtitle)
        .setImage(CarHudArtwork.gateCard(style), Row.IMAGE_TYPE_LARGE)
        .addAction(unhideAction);
    if (tile == Tile.IDLE) {
      row.setOnClickListener(() -> onOpenGate(gate.id));
    }
    return row.build();
  }

  /** Multi-select toggle row: switch ON = hidden from home, OFF = shown on home. */
  @NonNull
  private Row toggleHideRow(@NonNull CarGateModel.GateEntry gate, boolean isHidden) {
    String title = CarGateModel.truncateName(gate.name, CarGateModel.NAME_MAX_LIST);
    CarHudArtwork.CardStyle style =
      isHidden ? CarHudArtwork.CardStyle.WILL_HIDE : CarHudArtwork.CardStyle.IDLE;
    CharSequence subtitle =
      isHidden
        ? CarGateModel.colored("Hidden from home", CarHudArtwork.HUD_CYAN)
        : CarGateModel.colored("On home", CarHudArtwork.HUD_MUTED);

    return new Row.Builder()
      .setTitle(title)
      .addText(subtitle)
      .setImage(CarHudArtwork.gateCard(style), Row.IMAGE_TYPE_LARGE)
      .setToggle(
        new Toggle.Builder(checked -> onSetHidden(gate.id, checked))
          .setChecked(isHidden)
          .build()
      )
      .build();
  }

  private Tile tileOf(@NonNull String gateId) {
    synchronized (tiles) {
      Tile found = tiles.get(gateId);
      return found == null ? Tile.IDLE : found;
    }
  }

  private void onSetHidden(@NonNull String gateId, boolean hide) {
    CarContext ctx = getCarContext();
    if (hide) {
      KeepAlivePrefs.hideCarGates(ctx, Collections.singleton(gateId));
    } else {
      KeepAlivePrefs.unhideCarGates(ctx, Collections.singleton(gateId));
    }
    setResult(Boolean.TRUE);
    invalidate();
  }

  private void onShowAll() {
    CarContext ctx = getCarContext();
    KeepAlivePrefs.clearCarHiddenGates(ctx);
    CarToast.makeText(ctx, "All gates shown", CarToast.LENGTH_SHORT).show();
    setResult(Boolean.TRUE);
    getScreenManager().pop();
  }

  private void onOpenGate(@NonNull String gateId) {
    synchronized (tiles) {
      Tile cur = tiles.get(gateId);
      if (cur != null && cur != Tile.IDLE) return;
      tiles.put(gateId, Tile.OPENING);
    }
    invalidate();
    OPEN_EXEC.execute(
      () -> {
        String error = PalGateNativeOpen.openManual(getCarContext(), gateId);
        handler.post(() -> onOpenFinished(gateId, error));
      }
    );
  }

  private void onOpenFinished(@NonNull String gateId, @Nullable String error) {
    if (!active) return;
    if (error == null) {
      synchronized (tiles) {
        tiles.put(gateId, Tile.OPENED);
      }
      invalidate();
      handler.postDelayed(
        () -> {
          if (!active) return;
          synchronized (tiles) {
            tiles.remove(gateId);
          }
          invalidate();
        },
        RESTORE_MS
      );
    } else {
      synchronized (tiles) {
        tiles.remove(gateId);
      }
      invalidate();
      CarToast.makeText(
          getCarContext(),
          CarGateModel.shortError(error),
          CarToast.LENGTH_LONG
        )
        .show();
    }
  }
}
