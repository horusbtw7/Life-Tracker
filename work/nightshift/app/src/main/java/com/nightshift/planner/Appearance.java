package com.nightshift.planner;

import android.app.Activity;
import android.content.Context;
import android.graphics.Color;
import android.view.View;
import android.view.Window;

final class Appearance {
    private Appearance() {}

    static boolean isNight(Context context) {
        return Reminders.storage(context).getBoolean("nightTheme", false);
    }

    static int applyBars(Activity activity, boolean night) {
        int background = night ? Color.rgb(17,27,32) : Color.rgb(247,246,241);
        Window window = activity.getWindow();
        window.setStatusBarColor(background);
        window.setNavigationBarColor(background);
        View decor = window.getDecorView();
        int flags = decor.getSystemUiVisibility();
        int lightIconsBackground = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        decor.setSystemUiVisibility(night ? flags & ~lightIconsBackground : flags | lightIconsBackground);
        return background;
    }
}
