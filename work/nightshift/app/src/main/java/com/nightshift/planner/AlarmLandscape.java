package com.nightshift.planner;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RadialGradient;
import android.graphics.Shader;
import android.view.View;

/** Resolution-independent artwork for the ringing screen. */
final class AlarmLandscape extends View {
    static final int DAWN_TOP = 0xff173c48, DUSK_TOP = 0xff121a37;
    static final int DAWN_FRONT = 0xff16383a, DUSK_FRONT = 0xff22263d;
    private final boolean night;
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path ridge = new Path(), foothills = new Path(), moon = new Path();
    private LinearGradient sky;
    private RadialGradient glow;
    private float sunX, sunY, radius;
    private static final float[] STARS = {.12f,.23f,.30f,.16f,.84f,.12f,.17f,.48f,.56f,.09f,.91f,.36f,.58f,.50f,.37f,.42f};

    AlarmLandscape(Context context, boolean night) {
        super(context);
        this.night = night;
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    @Override protected void onSizeChanged(int w, int h, int oldW, int oldH) {
        if (w <= 0 || h <= 0) return;
        int[] palette = night ? new int[]{DUSK_TOP, 0xff494263, 0xffbd8297}
                : new int[]{DAWN_TOP, 0xff477176, 0xfff5ba8a};
        sky = new LinearGradient(0, 0, 0, h * .80f, palette, new float[]{0,.64f,1}, Shader.TileMode.CLAMP);
        sunX = w * .72f;
        sunY = h * .55f;
        radius = Math.min(w, h) * .095f;
        glow = new RadialGradient(sunX, sunY, radius * 3, night ? 0x36f1cded : 0x70ffd2a0,
                night ? 0x00f1cded : 0x00ffd2a0, Shader.TileMode.CLAMP);
        moon.reset();
        moon.addCircle(sunX, sunY, radius, Path.Direction.CW);
        Path shadow = new Path();
        shadow.addCircle(sunX + .48f * radius, sunY - .30f * radius, radius * .92f, Path.Direction.CW);
        moon.op(shadow, Path.Op.DIFFERENCE);
        ridge.reset();
        ridge.moveTo(0, h * .71f);
        ridge.cubicTo(w * .18f, h * .65f, w * .24f, h * .62f, w * .43f, h * .68f);
        ridge.cubicTo(w * .68f, h * .76f, w * .82f, h * .60f, w, h * .66f);
        ridge.lineTo(w, h); ridge.lineTo(0, h); ridge.close();
        foothills.reset();
        foothills.moveTo(0, h * .77f);
        foothills.cubicTo(w * .24f, h * .66f, w * .48f, h * .82f, w * .69f, h * .77f);
        foothills.cubicTo(w * .83f, h * .74f, w * .91f, h * .71f, w, h * .73f);
        foothills.lineTo(w, h); foothills.lineTo(0, h); foothills.close();
    }

    @Override protected void onDraw(Canvas c) {
        paint.setColor(0xffffffff);
        paint.setShader(sky);
        c.drawRect(0, 0, getWidth(), getHeight(), paint);
        paint.setShader(glow);
        c.drawCircle(sunX, sunY, radius * 3, paint);
        paint.setShader(null);
        if (night) {
            paint.setColor(0x9ce6dedc);
            for (int i = 0; i < STARS.length; i += 2) {
                c.drawCircle(getWidth() * STARS[i], getHeight() * STARS[i + 1], radius * .025f, paint);
            }
            paint.setColor(0xfff5dfe6);
            c.drawPath(moon, paint);
        } else {
            paint.setColor(0xffffd7a7);
            c.drawCircle(sunX, sunY, radius, paint);
        }
        paint.setColor(night ? 0xff46405a : 0xff476665);
        c.drawPath(ridge, paint);
        paint.setColor(night ? DUSK_FRONT : DAWN_FRONT);
        c.drawPath(foothills, paint);
    }
}
