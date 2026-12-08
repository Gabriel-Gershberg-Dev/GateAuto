package com.gateauto.app.car;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;

import androidx.annotation.NonNull;
import androidx.car.app.model.CarColor;
import androidx.car.app.model.CarIcon;
import androidx.core.graphics.drawable.IconCompat;

import java.util.HashMap;
import java.util.Map;

/**
 * Glass gate pods for Android Auto, in the GateAuto icon's palette.
 *
 * <p>A round teal-to-navy glass pod holding the logo's barrier. Drawn as
 * full-color bitmaps so the host cannot retint them.
 */
final class CarHudArtwork {
  private static final int CARD = 320;
  private static final float POD_R = 136f;
  private static final int GLYPH = 192;

  private static final int BRAND_TEAL = 0xFF3AA99C;
  private static final int BRAND_MINT = 0xFF6EDDB8;
  private static final int BRAND_SUCCESS = 0xFF4AD89A;
  private static final int BRAND_INK = 0xFFF2F7F5;
  private static final int BRAND_PIN = 0xFFE8A33A;

  static final CarColor HUD_CYAN = CarColor.createCustom(0xFF1F8A7E, BRAND_MINT);
  static final CarColor HUD_EMERALD = CarColor.createCustom(0xFF0F9F6E, BRAND_SUCCESS);
  static final CarColor HUD_MUTED = CarColor.createCustom(0xFF4E5F5C, 0xFF9BB0AB);
  static final CarColor PRIMARY_BTN_BG = CarColor.createCustom(0xFF1A4A47, 0xFF1F6F68);

  enum CardStyle {
    IDLE,
    OPENING,
    OPENED,
    HIDDEN,
    WILL_HIDE
  }

  private static final Map<String, Bitmap> CACHE = new HashMap<>();

  private CarHudArtwork() {}

  @NonNull
  static CarIcon gateCard(@NonNull CardStyle style) {
    return iconOf(cached("card:" + style.name(), () -> drawGlassCard(style, 0)));
  }

  @NonNull
  static CarIcon hiddenVaultCard(int hiddenCount) {
    int clamped = Math.max(0, Math.min(hiddenCount, 10));
    return iconOf(
      cached("card:vault:" + clamped, () -> drawVaultGlassCard(clamped))
    );
  }

  @NonNull
  static CarIcon layoutIcon(boolean currentlyList) {
    return iconOf(
      cached(
        "glyph:layout:" + currentlyList,
        () -> currentlyList ? drawGridGlyph() : drawListGlyph()
      )
    );
  }

  @NonNull
  static CarIcon hiddenActionIcon(int hiddenCount) {
    int clamped = Math.max(0, Math.min(hiddenCount, 10));
    return iconOf(
      cached("glyph:hidden:" + clamped, () -> drawHiddenActionGlyph(clamped))
    );
  }

  @NonNull
  static CarIcon showAllIcon() {
    return iconOf(cached("glyph:showall", CarHudArtwork::drawOpenEyeGlyph));
  }

  @NonNull
  static CarIcon rowUnhideIcon() {
    return iconOf(cached("glyph:rowunhide", CarHudArtwork::drawOpenEyeGlyph));
  }

  private interface BitmapSupplier {
    Bitmap create();
  }

  @NonNull
  private static synchronized Bitmap cached(
    @NonNull String key,
    @NonNull BitmapSupplier supplier
  ) {
    Bitmap existing = CACHE.get(key);
    if (existing != null && !existing.isRecycled()) {
      return existing;
    }
    Bitmap created = supplier.create();
    CACHE.put(key, created);
    return created;
  }

  @NonNull
  private static CarIcon iconOf(@NonNull Bitmap bmp) {
    return new CarIcon.Builder(IconCompat.createWithBitmap(bmp)).build();
  }

  @NonNull
  private static Bitmap drawGlassCard(@NonNull CardStyle style, int badgeCount) {
    Bitmap bmp = Bitmap.createBitmap(CARD, CARD, Bitmap.Config.ARGB_8888);
    Canvas c = new Canvas(bmp);
    float cx = CARD / 2f;
    float cy = CARD / 2f;

    int glassA;
    int glassB;
    int rim;
    boolean strongRim = false;
    boolean raised = false;
    boolean waves = false;
    boolean muted = false;
    switch (style) {
      case OPENING:
        glassA = 0xFF146568;
        glassB = 0xFF173049;
        rim = BRAND_MINT;
        strongRim = true;
        waves = true;
        break;
      case OPENED:
        glassA = 0xFF146050;
        glassB = 0xFF142D3C;
        rim = BRAND_SUCCESS;
        strongRim = true;
        raised = true;
        break;
      case HIDDEN:
        glassA = 0xFF2B3B45;
        glassB = 0xFF18222E;
        rim = 0xFF6F8794;
        muted = true;
        break;
      case WILL_HIDE:
        glassA = 0xFF105759;
        glassB = 0xFF14293E;
        rim = BRAND_MINT;
        strongRim = true;
        break;
      case IDLE:
      default:
        glassA = 0xFF105759;
        glassB = 0xFF14293E;
        rim = BRAND_TEAL;
        break;
    }

    drawBrandPod(c, cx, cy, POD_R, glassA, glassB, rim, strongRim);
    if (waves) {
      drawSignalWaves(c, cx + 6f, cy - 34f, BRAND_MINT);
    }
    drawBrandBarrier(c, cx, cy + 14f, raised, muted);

    if (style == CardStyle.HIDDEN) {
      drawMiniEyeSlashBadge(c, cx + 98f, cy + 98f, 28f);
    } else if (style == CardStyle.WILL_HIDE) {
      drawCheckOrb(c, cx + 98f, cy + 98f, 28f);
    } else if (badgeCount > 0) {
      drawCountBadge(c, cx + 100f, cy - 100f, 30f, badgeCount);
    }
    return bmp;
  }

  @NonNull
  private static Bitmap drawVaultGlassCard(int count) {
    Bitmap bmp = Bitmap.createBitmap(CARD, CARD, Bitmap.Config.ARGB_8888);
    Canvas c = new Canvas(bmp);
    float cx = CARD / 2f;
    float cy = CARD / 2f;
    drawBrandPod(c, cx, cy, POD_R, 0xFF2B3B45, 0xFF18222E, 0xFF6F8794, false);
    drawCenterEyeSlash(c, cx, cy, 0xFFC9D6DE, 0xFFF2F7F5);
    if (count > 0) {
      drawCountBadge(c, cx + 100f, cy - 100f, 30f, count);
    }
    return bmp;
  }

  /** Round glass pod in the GateAuto tile gradient: teal into navy, one soft highlight. */
  private static void drawBrandPod(
    Canvas c,
    float cx,
    float cy,
    float r,
    int glassA,
    int glassB,
    int rim,
    boolean strongRim
  ) {
    Paint shadow = new Paint(Paint.ANTI_ALIAS_FLAG);
    shadow.setShader(
      new RadialGradient(
        cx,
        cy + 8f,
        r + 16f,
        new int[] { 0x66000000, 0x00000000 },
        new float[] { 0.82f, 1f },
        Shader.TileMode.CLAMP
      )
    );
    c.drawCircle(cx, cy + 8f, r + 16f, shadow);

    Path clip = new Path();
    clip.addCircle(cx, cy, r, Path.Direction.CW);
    c.save();
    c.clipPath(clip);
    RectF box = new RectF(cx - r, cy - r, cx + r, cy + r);

    Paint glass = new Paint(Paint.ANTI_ALIAS_FLAG);
    glass.setShader(
      new LinearGradient(box.left, box.top, box.right, box.bottom, glassA, glassB, Shader.TileMode.CLAMP)
    );
    c.drawRect(box, glass);

    Paint lift = new Paint(Paint.ANTI_ALIAS_FLAG);
    lift.setShader(
      new RadialGradient(
        cx,
        cy + r * 0.9f,
        r * 0.9f,
        new int[] { (rim & 0x00FFFFFF) | 0x26000000, 0x00000000 },
        new float[] { 0f, 1f },
        Shader.TileMode.CLAMP
      )
    );
    c.drawRect(box, lift);

    Paint highlight = new Paint(Paint.ANTI_ALIAS_FLAG);
    highlight.setShader(
      new LinearGradient(
        cx,
        cy - r,
        cx,
        cy - r * 0.05f,
        0x24FFFFFF,
        0x00FFFFFF,
        Shader.TileMode.CLAMP
      )
    );
    c.drawOval(new RectF(cx - r * 0.82f, cy - r * 0.96f, cx + r * 0.82f, cy + r * 0.02f), highlight);
    c.restore();

    Paint inner = new Paint(Paint.ANTI_ALIAS_FLAG);
    inner.setStyle(Paint.Style.STROKE);
    inner.setStrokeWidth(1.5f);
    inner.setColor(0x1FFFFFFF);
    c.drawCircle(cx, cy, r - 6f, inner);

    Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);
    ring.setStyle(Paint.Style.STROKE);
    ring.setStrokeWidth(strongRim ? 5f : 3.5f);
    ring.setColor(strongRim ? rim : (rim & 0x00FFFFFF) | 0xB3000000);
    c.drawCircle(cx, cy, r, ring);
  }

  /** The logo's barrier: two posts, a rounded striped arm on a pivot, a ground line. */
  private static void drawBrandBarrier(Canvas c, float cx, float cy, boolean raised, boolean muted) {
    int ink = muted ? 0xFFBFCBD2 : BRAND_INK;
    int stripe = muted ? 0xFF22303A : 0xFF0F3F45;
    int pin = muted ? 0xFF8E9BA3 : BRAND_PIN;

    Paint body = new Paint(Paint.ANTI_ALIAS_FLAG);
    body.setColor(ink);

    Paint ground = new Paint(Paint.ANTI_ALIAS_FLAG);
    ground.setStyle(Paint.Style.STROKE);
    ground.setStrokeCap(Paint.Cap.ROUND);
    ground.setStrokeWidth(6f);
    ground.setColor(ink);
    c.drawLine(cx - 92f, cy + 58f, cx + 92f, cy + 58f, ground);

    c.drawRoundRect(new RectF(cx - 90f, cy - 46f, cx - 48f, cy - 36f), 3f, 3f, body);
    c.drawRoundRect(new RectF(cx - 86f, cy - 36f, cx - 52f, cy + 58f), 3f, 3f, body);
    drawPin(c, cx - 69f, cy - 12f, 10f, pin, ink);

    c.drawRoundRect(new RectF(cx + 56f, cy - 2f, cx + 92f, cy + 8f), 3f, 3f, body);
    c.drawRoundRect(new RectF(cx + 60f, cy + 8f, cx + 88f, cy + 58f), 3f, 3f, body);

    float pivotX = cx - 34f;
    float pivotY = cy - 12f;
    c.drawRoundRect(new RectF(pivotX - 8f, pivotY, pivotX + 8f, cy + 58f), 3f, 3f, body);

    c.save();
    c.translate(pivotX, pivotY);
    if (raised) c.rotate(-34f);
    c.drawRoundRect(new RectF(-4f, -10f, 128f, 10f), 10f, 10f, body);
    Paint band = new Paint(Paint.ANTI_ALIAS_FLAG);
    band.setColor(stripe);
    for (int i = 0; i < 3; i++) {
      float x = 36f + i * 32f;
      Path p = new Path();
      p.moveTo(x + 4f, -7f);
      p.lineTo(x + 16f, -7f);
      p.lineTo(x + 10f, 7f);
      p.lineTo(x - 2f, 7f);
      p.close();
      c.drawPath(p, band);
    }
    c.restore();

    c.drawCircle(pivotX, pivotY, 12f, body);
    Paint hole = new Paint(Paint.ANTI_ALIAS_FLAG);
    hole.setColor(stripe);
    c.drawCircle(pivotX, pivotY, 4.5f, hole);
  }

  private static void drawPin(Canvas c, float x, float y, float r, int color, int hole) {
    Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
    p.setColor(color);
    Path drop = new Path();
    drop.addCircle(x, y, r, Path.Direction.CW);
    drop.moveTo(x - r * 0.86f, y + r * 0.5f);
    drop.lineTo(x, y + r * 2.1f);
    drop.lineTo(x + r * 0.86f, y + r * 0.5f);
    drop.close();
    c.drawPath(drop, p);
    Paint dot = new Paint(Paint.ANTI_ALIAS_FLAG);
    dot.setColor(hole);
    c.drawCircle(x, y, r * 0.42f, dot);
  }

  /** The logo's three signal arcs, shown while a gate is opening. */
  private static void drawSignalWaves(Canvas c, float x, float y, int color) {
    Paint wave = new Paint(Paint.ANTI_ALIAS_FLAG);
    wave.setStyle(Paint.Style.STROKE);
    wave.setStrokeCap(Paint.Cap.ROUND);
    wave.setStrokeWidth(8f);
    wave.setColor(color);
    float[] radii = { 14f, 30f, 46f };
    for (float rad : radii) {
      c.drawArc(new RectF(x - rad, y - rad, x + rad, y + rad), -140f, 100f, false, wave);
    }
  }

  private static void drawCheckOrb(Canvas c, float cx, float cy, float r) {
    Paint bg = new Paint(Paint.ANTI_ALIAS_FLAG);
    bg.setColor(BRAND_MINT);
    c.drawCircle(cx, cy, r, bg);

    Paint border = new Paint(Paint.ANTI_ALIAS_FLAG);
    border.setStyle(Paint.Style.STROKE);
    border.setStrokeWidth(5f);
    border.setColor(0xFF0D2A33);
    c.drawCircle(cx, cy, r + 1.5f, border);

    Paint check = new Paint(Paint.ANTI_ALIAS_FLAG);
    check.setStyle(Paint.Style.STROKE);
    check.setStrokeWidth(8f);
    check.setStrokeCap(Paint.Cap.ROUND);
    check.setStrokeJoin(Paint.Join.ROUND);
    check.setColor(0xFF0D3D42);
    Path p = new Path();
    p.moveTo(cx - r * 0.42f, cy + r * 0.02f);
    p.lineTo(cx - r * 0.10f, cy + r * 0.34f);
    p.lineTo(cx + r * 0.46f, cy - r * 0.30f);
    c.drawPath(p, check);
  }

  private static void drawMiniEyeSlashBadge(Canvas c, float cx, float cy, float r) {
    Paint bg = new Paint(Paint.ANTI_ALIAS_FLAG);
    bg.setColor(0xF0182530);
    c.drawCircle(cx, cy, r, bg);

    Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);
    ring.setStyle(Paint.Style.STROKE);
    ring.setStrokeWidth(3.8f);
    ring.setColor(0xFF8CB6D6);
    c.drawCircle(cx, cy, r - 1f, ring);

    Paint stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
    stroke.setStyle(Paint.Style.STROKE);
    stroke.setStrokeWidth(4.8f);
    stroke.setStrokeCap(Paint.Cap.ROUND);
    stroke.setColor(0xFFD6EAFA);
    c.drawArc(new RectF(cx - 17f, cy - 11f, cx + 17f, cy + 11f), 195f, 150f, false, stroke);
    c.drawArc(new RectF(cx - 17f, cy - 11f, cx + 17f, cy + 11f), 15f, 150f, false, stroke);
    c.drawLine(cx - 14f, cy - 14f, cx + 14f, cy + 14f, stroke);
  }

  private static void drawCenterEyeSlash(Canvas c, float cx, float cy, int start, int end) {
    Paint stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
    stroke.setStyle(Paint.Style.STROKE);
    stroke.setStrokeWidth(13f);
    stroke.setStrokeCap(Paint.Cap.ROUND);
    stroke.setShader(
      new LinearGradient(cx - 68f, cy - 48f, cx + 68f, cy + 48f, start, end, Shader.TileMode.CLAMP)
    );
    Path eye = new Path();
    eye.moveTo(cx - 72f, cy);
    eye.quadTo(cx, cy - 58f, cx + 72f, cy);
    eye.quadTo(cx, cy + 58f, cx - 72f, cy);
    c.drawPath(eye, stroke);

    Paint pupil = new Paint(Paint.ANTI_ALIAS_FLAG);
    pupil.setStyle(Paint.Style.FILL);
    pupil.setColor(end);
    c.drawCircle(cx, cy, 18f, pupil);

    Paint slashShadow = new Paint(Paint.ANTI_ALIAS_FLAG);
    slashShadow.setStyle(Paint.Style.STROKE);
    slashShadow.setStrokeWidth(24f);
    slashShadow.setStrokeCap(Paint.Cap.ROUND);
    slashShadow.setColor(0xFF1A2732);
    c.drawLine(cx - 56f, cy - 56f, cx + 56f, cy + 56f, slashShadow);

    c.drawLine(cx - 56f, cy - 56f, cx + 56f, cy + 56f, stroke);
  }

  private static void drawCountBadge(Canvas c, float cx, float cy, float r, int count) {
    Paint pill = new Paint(Paint.ANTI_ALIAS_FLAG);
    pill.setColor(BRAND_MINT);
    c.drawCircle(cx, cy, r, pill);

    Paint border = new Paint(Paint.ANTI_ALIAS_FLAG);
    border.setStyle(Paint.Style.STROKE);
    border.setStrokeWidth(5f);
    border.setColor(0xFF0D2A33);
    c.drawCircle(cx, cy, r + 1.5f, border);

    Paint text = new Paint(Paint.ANTI_ALIAS_FLAG);
    text.setColor(0xFF0D3D42);
    text.setTypeface(Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD));
    text.setTextAlign(Paint.Align.CENTER);
    String label = count > 9 ? "9+" : String.valueOf(count);
    text.setTextSize(count > 9 ? r * 0.96f : r * 1.18f);
    Paint.FontMetrics fm = text.getFontMetrics();
    float baseline = cy - (fm.ascent + fm.descent) / 2f;
    c.drawText(label, cx, baseline, text);
  }

  /** Four glowing glass tiles, 2×2. */
  @NonNull
  private static Bitmap drawGridGlyph() {
    Bitmap bmp = Bitmap.createBitmap(GLYPH, GLYPH, Bitmap.Config.ARGB_8888);
    Canvas c = new Canvas(bmp);
    Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
    fill.setShader(
      new LinearGradient(0f, 0f, GLYPH, GLYPH, BRAND_TEAL, 0xFFCFF3E6, Shader.TileMode.CLAMP)
    );
    float pad = 20f;
    float gap = 24f;
    float tile = (GLYPH - 2f * pad - gap) / 2f;
    float radius = 16f;
    for (int row = 0; row < 2; row++) {
      for (int col = 0; col < 2; col++) {
        float left = pad + col * (tile + gap);
        float top = pad + row * (tile + gap);
        c.drawRoundRect(new RectF(left, top, left + tile, top + tile), radius, radius, fill);
      }
    }
    return bmp;
  }

  /** Three sleek HUD bars with luminous indicator nodes. */
  @NonNull
  private static Bitmap drawListGlyph() {
    Bitmap bmp = Bitmap.createBitmap(GLYPH, GLYPH, Bitmap.Config.ARGB_8888);
    Canvas c = new Canvas(bmp);
    Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
    fill.setShader(
      new LinearGradient(0f, 0f, GLYPH, GLYPH, BRAND_TEAL, 0xFFCFF3E6, Shader.TileMode.CLAMP)
    );
    float padX = 18f;
    float padY = 26f;
    float gap = 24f;
    float barH = (GLYPH - 2f * padY - 2f * gap) / 3f;
    float radius = barH * 0.45f;
    for (int i = 0; i < 3; i++) {
      float top = padY + i * (barH + gap);
      float cy = top + barH / 2f;
      c.drawCircle(padX + barH / 2f, cy, barH * 0.44f, fill);
      c.drawRoundRect(
        new RectF(padX + barH + 14f, top + 3f, GLYPH - padX, top + barH - 3f),
        radius,
        radius,
        fill
      );
    }
    return bmp;
  }

  /** Eye-off glyph with optional live count pill for the unified Hidden action. */
  @NonNull
  private static Bitmap drawHiddenActionGlyph(int count) {
    Bitmap bmp = Bitmap.createBitmap(GLYPH, GLYPH, Bitmap.Config.ARGB_8888);
    Canvas c = new Canvas(bmp);
    float cx = count > 0 ? GLYPH * 0.44f : GLYPH / 2f;
    float cy = count > 0 ? GLYPH * 0.56f : GLYPH / 2f;

    Paint stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
    stroke.setStyle(Paint.Style.STROKE);
    stroke.setStrokeWidth(13f);
    stroke.setStrokeCap(Paint.Cap.ROUND);
    stroke.setColor(count > 0 ? 0xFFCFF3E6 : BRAND_MINT);

    Path eye = new Path();
    eye.moveTo(cx - 58f, cy);
    eye.quadTo(cx, cy - 46f, cx + 58f, cy);
    eye.quadTo(cx, cy + 46f, cx - 58f, cy);
    c.drawPath(eye, stroke);

    Paint pupil = new Paint(Paint.ANTI_ALIAS_FLAG);
    pupil.setColor(BRAND_TEAL);
    c.drawCircle(cx, cy, 14f, pupil);

    c.drawLine(cx - 44f, cy - 44f, cx + 44f, cy + 44f, stroke);

    if (count > 0) {
      drawCountBadge(c, GLYPH - 38f, 38f, 34f, count);
    }
    return bmp;
  }

  /** Open-eye icon for unhiding / showing gates. */
  @NonNull
  private static Bitmap drawOpenEyeGlyph() {
    Bitmap bmp = Bitmap.createBitmap(GLYPH, GLYPH, Bitmap.Config.ARGB_8888);
    Canvas c = new Canvas(bmp);
    float cx = GLYPH / 2f;
    float cy = GLYPH / 2f;
    Paint stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
    stroke.setStyle(Paint.Style.STROKE);
    stroke.setStrokeWidth(13f);
    stroke.setStrokeCap(Paint.Cap.ROUND);
    stroke.setColor(BRAND_MINT);

    Path eye = new Path();
    eye.moveTo(cx - 66f, cy);
    eye.quadTo(cx, cy - 52f, cx + 66f, cy);
    eye.quadTo(cx, cy + 52f, cx - 66f, cy);
    c.drawPath(eye, stroke);

    Paint pupil = new Paint(Paint.ANTI_ALIAS_FLAG);
    pupil.setColor(0xFFCFF3E6);
    c.drawCircle(cx, cy, 19f, pupil);

    Paint glint = new Paint(Paint.ANTI_ALIAS_FLAG);
    glint.setColor(0xFF0D2A33);
    c.drawCircle(cx + 6f, cy - 6f, 6f, glint);
    return bmp;
  }
}
