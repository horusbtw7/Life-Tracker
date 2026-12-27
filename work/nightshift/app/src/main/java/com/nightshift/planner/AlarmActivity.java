package com.nightshift.planner;

import android.app.Activity;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.graphics.Typeface;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Space;
import android.widget.TextClock;
import android.widget.TextView;

import java.lang.ref.WeakReference;

public final class AlarmActivity extends Activity {
    private static WeakReference<AlarmActivity> visible = new WeakReference<>(null);
    private TextView title;

    @Override protected void onCreate(Bundle saved) {
        boolean night = Appearance.isNight(this);
        if (night) setTheme(android.R.style.Theme_Material_NoActionBar);
        super.onCreate(saved);
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                    | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        }
        setVolumeControlStream(AudioManager.STREAM_ALARM);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
        getWindow().setNavigationBarColor(night ? AlarmLandscape.DUSK_FRONT : AlarmLandscape.DAWN_FRONT);
        FrameLayout screen = new FrameLayout(this);
        Bitmap photo = PlannerPictures.bitmap(this, "alarm");
        if (photo == null) {
            screen.addView(new AlarmLandscape(this, night));
        } else {
            ImageView backdrop = new ImageView(this);
            backdrop.setScaleType(ImageView.ScaleType.CENTER_CROP);
            backdrop.setImageBitmap(photo);
            int blur = Reminders.storage(this).getInt("alarmBlur", 0);
            if (Build.VERSION.SDK_INT >= 31 && blur > 0) {
                backdrop.setRenderEffect(android.graphics.RenderEffect.createBlurEffect(
                        dp(blur), dp(blur), android.graphics.Shader.TileMode.CLAMP));
            }
            backdrop.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
            screen.addView(backdrop);
            View shade = new View(this);
            shade.setBackground(new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
                    new int[]{0xb5101b24, 0x99101b24, 0x6b101b24, 0xc9101b24}));
            screen.addView(shade);
        }

        // Keep the action accessible in landscape and at large system font scales.
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        screen.addView(scroll);
        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER_HORIZONTAL);
        content.setPadding(dp(24), dp(18), dp(24), dp(30));
        scroll.addView(content);
        content.addView(new Space(this), new LinearLayout.LayoutParams(1, 0, .47f));

        TextClock clock = new TextClock(this);
        String clockFormat = Reminders.storage(this).getBoolean("clock12", false) ? "h:mm a" : "HH:mm";
        clock.setFormat12Hour(clockFormat);
        clock.setFormat24Hour(clockFormat);
        clock.setGravity(Gravity.CENTER);
        clock.setSingleLine(true);
        clock.setTextColor(Color.WHITE);
        clock.setTypeface(Typeface.create("sans-serif-light", Typeface.NORMAL));
        clock.setAutoSizeTextTypeUniformWithConfiguration(24, 76, 1, TypedValue.COMPLEX_UNIT_SP);
        clock.setShadowLayer(dp(3), 0, dp(1), 0x66081418);
        int clockHeight = Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP,
                98, getResources().getDisplayMetrics()));
        content.addView(clock, new LinearLayout.LayoutParams(-1, clockHeight));

        title = new TextView(this);
        title.setGravity(Gravity.CENTER);
        title.setTextSize(23);
        title.setTextColor(Color.WHITE);
        title.setShadowLayer(dp(3), 0, dp(1), 0x99081418);
        title.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        title.setPadding(0, dp(3), 0, dp(18));
        content.addView(title, new LinearLayout.LayoutParams(-1, -2));
        content.addView(new Space(this), new LinearLayout.LayoutParams(1, 0, 1f));

        Button dismiss = new Button(this);
        dismiss.setText("Dismiss alarm");
        dismiss.setAllCaps(false);
        dismiss.setTextSize(17);
        dismiss.setTextColor(0xff172c2e);
        dismiss.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        dismiss.setMinHeight(dp(56));
        dismiss.setMinWidth(dp(216));
        dismiss.setPadding(dp(30), dp(10), dp(30), dp(10));
        GradientDrawable pill = new GradientDrawable();
        pill.setColor(0xfffff3df);
        pill.setCornerRadius(dp(36));
        dismiss.setBackgroundTintList(null);
        dismiss.setBackground(new RippleDrawable(ColorStateList.valueOf(0x44234044), pill, null));
        dismiss.setOnClickListener(view -> SleepAlarmService.dismiss(getIntent().getStringExtra("session")));
        content.addView(dismiss, new LinearLayout.LayoutParams(-2, -2));
        setContentView(screen);
    }

    private int dp(float value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
    @Override protected void onStart() {
        super.onStart();
        visible = new WeakReference<>(this);
        refreshOpenScreen();
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        refreshOpenScreen();
    }

    @Override protected void onStop() {
        if (visible.get() == this) visible.clear();
        super.onStop();
    }

    static void refreshOpenScreen() {
        AlarmActivity screen = visible.get();
        if (screen == null) return;
        String text = SleepAlarmService.activeTitle(screen.getIntent().getStringExtra("session"));
        if (text == null) screen.finishAndRemoveTask();
        else screen.title.setText(text);
    }
}


