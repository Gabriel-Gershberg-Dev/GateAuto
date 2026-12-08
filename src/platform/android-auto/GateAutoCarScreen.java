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
import androidx.car.app.model.GridItem;
import androidx.car.app.model.GridTemplate;
import androidx.car.app.model.ItemList;
import androidx.car.app.model.ListTemplate;
import androidx.car.app.model.MessageTemplate;
import androidx.car.app.model.Row;
import androidx.car.app.model.Template;
import androidx.lifecycle.DefaultLifecycleObserver;
import androidx.lifecycle.LifecycleOwner;

import com.gateauto.app.keepalive.KeepAlivePrefs;
import com.gateauto.app.keepalive.PalGateNativeOpen;

import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;

/**
 * Modern frosted-glass Android Auto home: GridTemplate (large glass cards on API 7+) or
 * ListTemplate. Header ActionStrip holds the unified Hidden / Hide screen and Grid/List
 * layout switch.
 */
public class GateAutoCarScreen extends Screen {
  private static final String TAG = "GateAutoCar";
  private static final String TITLE = "GateAuto";
  private static final long RESTORE_MS = 1800L;
  private static final Executor OPEN_EXEC = Executors.newSingleThreadExecutor();

  private enum Tile {
    IDLE,
    OPENING,
    OPENED
  }

  private final Handler handler = new Handler(Looper.getMainLooper());
  private final Map<String, Tile> tiles = new HashMap<>();
  private volatile boolean active = true;
  private Template lastTemplate;

  public GateAutoCarScreen(@NonNull CarContext carContext) {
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
  static String truncateName(String name, int max) {
    return CarGateModel.truncateName(name, max);
  }

  @NonNull
  @Override
  public Template onGetTemplate() {
    try {
      lastTemplate = buildTemplate();
      return lastTemplate;
    } catch (RuntimeException e) {
      Log.e(TAG, "onGetTemplate failed", e);
      if (lastTemplate != null) return lastTemplate;
      try {
        Template fallback = buildSafeGridIfGatesExist();
        if (fallback != null) {
          lastTemplate = fallback;
          return fallback;
        }
      } catch (RuntimeException e2) {
        Log.e(TAG, "safe grid fallback failed", e2);
      }
      return new MessageTemplate.Builder(
          "Could not load gates. Open GateAuto on the phone and try again."
        )
        .setTitle(TITLE)
        .setHeaderAction(Action.APP_ICON)
        .build();
    }
  }

  @NonNull
  private Template buildTemplate() {
    boolean listLayout = KeepAlivePrefs.isCarListLayout(getCarContext());
    CarGateModel.GateSplit split = CarGateModel.loadSplit(getCarContext());
    int hiddenCount = split.hidden.size();
    ActionStrip fullStrip = makeStrip(hiddenCount, listLayout, true);
    ActionStrip hiddenOnly = makeStrip(hiddenCount, listLayout, false);

    if (split.totalCount() == 0) {
      return emptyTemplate();
    }

    if (split.visible.isEmpty()) {
      try {
        return allHiddenTemplate(hiddenCount, fullStrip);
      } catch (RuntimeException e) {
        Log.w(TAG, "all-hidden template with layout switch failed", e);
        return allHiddenTemplate(hiddenCount, hiddenOnly);
      }
    }

    Template built = tryHome(listLayout, split, fullStrip);
    if (built != null) return built;
    built = tryHome(listLayout, split, hiddenOnly);
    if (built != null) return built;
    built = tryHome(!listLayout, split, fullStrip);
    if (built != null) return built;
    built = tryHome(!listLayout, split, hiddenOnly);
    if (built != null) return built;
    return gridTemplate(split, hiddenOnly);
  }

  @Nullable
  private Template tryHome(
    boolean list,
    CarGateModel.GateSplit split,
    ActionStrip strip
  ) {
    try {
      return list ? listTemplate(split, strip) : gridTemplate(split, strip);
    } catch (RuntimeException e) {
      Log.w(TAG, (list ? "list" : "grid") + " template failed", e);
      return null;
    }
  }

  @Nullable
  private Template buildSafeGridIfGatesExist() {
    CarGateModel.GateSplit split = CarGateModel.loadSplit(getCarContext());
    if (split.visible.isEmpty()) return null;
    return gridTemplate(split, makeStrip(split.hidden.size(), false, false));
  }

  @NonNull
  private Template emptyTemplate() {
    return new MessageTemplate.Builder(
        "No gates yet. Open GateAuto on your phone, link PalGate, then come back."
      )
      .setTitle(TITLE)
      .setIcon(CarHudArtwork.gateCard(CarHudArtwork.CardStyle.IDLE))
      .setHeaderAction(Action.APP_ICON)
      .build();
  }

  @NonNull
  private Template allHiddenTemplate(int hiddenCount, ActionStrip strip) {
    String msg =
      hiddenCount == 1
        ? "Your gate is hidden. Open Hidden to use or restore it."
        : "All " + hiddenCount + " gates are hidden. Open Hidden to use or restore them.";
    Action openHidden =
      new Action.Builder()
        .setTitle("Hidden (" + hiddenCount + ")")
        .setFlags(Action.FLAG_PRIMARY)
        .setBackgroundColor(CarHudArtwork.PRIMARY_BTN_BG)
        .setOnClickListener(this::onOpenHiddenList)
        .build();
    Action showAll =
      new Action.Builder()
        .setTitle("Show all")
        .setOnClickListener(this::onShowAllHidden)
        .build();
    return new MessageTemplate.Builder(msg)
      .setTitle(TITLE)
      .setIcon(CarHudArtwork.hiddenVaultCard(hiddenCount))
      .setHeaderAction(Action.APP_ICON)
      .setActionStrip(strip)
      .addAction(openHidden)
      .addAction(showAll)
      .build();
  }

  @NonNull
  private Template listTemplate(CarGateModel.GateSplit split, ActionStrip strip) {
    ItemList.Builder list = new ItemList.Builder();
    for (CarGateModel.GateEntry gate : split.visible) {
      list.addItem(gateRow(gate));
    }
    return new ListTemplate.Builder()
      .setTitle(TITLE)
      .setHeaderAction(Action.APP_ICON)
      .setActionStrip(strip)
      .setSingleList(list.build())
      .build();
  }

  @NonNull
  private Template gridTemplate(CarGateModel.GateSplit split, ActionStrip strip) {
    ItemList.Builder grid = new ItemList.Builder();
    for (CarGateModel.GateEntry gate : split.visible) {
      grid.addItem(gateItem(gate));
    }
    GridTemplate.Builder b =
      new GridTemplate.Builder()
        .setTitle(TITLE)
        .setHeaderAction(Action.APP_ICON)
        .setSingleList(grid.build());
    if (getCarContext().getCarAppApiLevel() >= 7) {
      try {
        b.setItemSize(GridTemplate.ITEM_SIZE_LARGE);
      } catch (RuntimeException ignored) {
      }
    }
    if (strip != null) b.setActionStrip(strip);
    return b.build();
  }

  @NonNull
  private ActionStrip makeStrip(int hiddenCount, boolean listLayout, boolean includeLayout) {
    ActionStrip.Builder b = new ActionStrip.Builder().addAction(hiddenAction(hiddenCount));
    if (includeLayout) b.addAction(layoutAction(listLayout));
    return b.build();
  }

  @NonNull
  private Action hiddenAction(int hiddenCount) {
    String label = hiddenCount > 0 ? "Hidden (" + hiddenCount + ")" : "Hidden";
    return new Action.Builder()
      .setTitle(label)
      .setIcon(CarHudArtwork.hiddenActionIcon(hiddenCount))
      .setOnClickListener(this::onOpenHiddenList)
      .build();
  }

  @NonNull
  private Action layoutAction(boolean listLayout) {
    return new Action.Builder()
      .setIcon(CarHudArtwork.layoutIcon(listLayout))
      .setOnClickListener(this::onToggleLayout)
      .build();
  }

  @NonNull
  private GridItem gateItem(@NonNull CarGateModel.GateEntry gate) {
    Tile tile = tileOf(gate.id);
    String title = CarGateModel.truncateName(gate.name, CarGateModel.NAME_MAX_GRID);
    CarHudArtwork.CardStyle style;
    CharSequence status = null;
    if (tile == Tile.OPENING) {
      // Keep the gate card visible with active radar glow instead of setLoading(true)
      // which hides the icon until opening completes.
      style = CarHudArtwork.CardStyle.OPENING;
      status = CarGateModel.colored("Opening...", CarHudArtwork.HUD_CYAN);
    } else if (tile == Tile.OPENED) {
      style = CarHudArtwork.CardStyle.OPENED;
      status = CarGateModel.colored("Opened", CarHudArtwork.HUD_EMERALD);
    } else {
      style = CarHudArtwork.CardStyle.IDLE;
    }

    GridItem.Builder item =
      new GridItem.Builder()
        .setTitle(title)
        .setImage(CarHudArtwork.gateCard(style), GridItem.IMAGE_TYPE_LARGE);
    if (status != null) {
      item.setText(status);
    }
    if (tile == Tile.IDLE) {
      item.setOnClickListener(() -> onOpenGate(gate.id));
    }
    return item.build();
  }

  @NonNull
  private Row gateRow(@NonNull CarGateModel.GateEntry gate) {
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
      style = CarHudArtwork.CardStyle.IDLE;
      subtitle = CarGateModel.colored("Tap to open", CarHudArtwork.HUD_MUTED);
    }
    Row.Builder row =
      new Row.Builder()
        .setTitle(title)
        .addText(subtitle)
        .setImage(CarHudArtwork.gateCard(style), Row.IMAGE_TYPE_LARGE);
    if (tile == Tile.IDLE) {
      row.setOnClickListener(() -> onOpenGate(gate.id));
    }
    return row.build();
  }

  private Tile tileOf(String gateId) {
    synchronized (tiles) {
      Tile found = tiles.get(gateId);
      return found == null ? Tile.IDLE : found;
    }
  }

  private void onOpenHiddenList() {
    getScreenManager()
      .pushForResult(
        new CarHiddenGatesScreen(getCarContext()),
        result -> invalidate()
      );
  }

  private void onShowAllHidden() {
    CarContext ctx = getCarContext();
    KeepAlivePrefs.clearCarHiddenGates(ctx);
    CarToast.makeText(ctx, "All gates shown", CarToast.LENGTH_SHORT).show();
    invalidate();
  }

  private void onToggleLayout() {
    CarContext ctx = getCarContext();
    boolean nextList = !KeepAlivePrefs.isCarListLayout(ctx);
    KeepAlivePrefs.setCarListLayout(ctx, nextList);
    CarToast.makeText(ctx, nextList ? "List" : "Grid", CarToast.LENGTH_SHORT).show();
    invalidate();
  }

  private void onOpenGate(String gateId) {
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

  private void onOpenFinished(String gateId, @Nullable String error) {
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
