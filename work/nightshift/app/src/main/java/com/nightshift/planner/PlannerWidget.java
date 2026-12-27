package com.nightshift.planner;

import android.app.PendingIntent;
import android.app.AlarmManager;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.util.Log;
import android.widget.RemoteViews;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;

public class PlannerWidget extends AppWidgetProvider {
    private static final String COUNTDOWN = "com.nightshift.planner.COUNTDOWN";
    static void scheduleCountdown(Context context, int id, long at) {
        Intent tick = new Intent(context, PlannerWidget.class).setAction(COUNTDOWN)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
        PendingIntent pending = PendingIntent.getBroadcast(context, id, tick, PendingIntent.FLAG_IMMUTABLE);
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        if (at == Long.MAX_VALUE) { alarms.cancel(pending); return; }
        if (android.os.Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms()) {
            try { alarms.setExact(AlarmManager.RTC, at, pending); return; }
            catch (SecurityException revoked) { /* Permission can change while scheduling. */ }
        }
        alarms.set(AlarmManager.RTC, at, pending);
    }
    public static final class Wide extends PlannerWidget {}
    public static final class Tall extends PlannerWidget {}
    static final Class<?>[] PROVIDERS = {PlannerWidget.class, Wide.class, Tall.class};
    static boolean owns(Context context, ComponentName component) {
        for (Class<?> provider : PROVIDERS) if (new ComponentName(context, provider).equals(component)) return true;
        return false;
    }
    static final String[] SECTIONS = {"Sleep", "Routines", "Tasks", "Medicines", "Subscriptions", "Workouts", "CS2"};
    static String key(int id) { return "widgetSections." + id; }
    static int selection(Context context, int id) {
        return Reminders.storage(context).getInt(key(id), (1 << SECTIONS.length) - 1);
    }
    static void refreshResults(Context context){
        try{
            AppWidgetManager manager=AppWidgetManager.getInstance(context);
            for(Class<?> provider:PROVIDERS){
                for(int id:manager.getAppWidgetIds(new ComponentName(context,provider))){
                    if((selection(context,id)&64)!=0)manager.notifyAppWidgetViewDataChanged(id,R.id.widget_list);
                }
            }
        }catch(RuntimeException error){
            Log.w("Nightshift","Could not refresh CS2 widgets",error);
        }
    }
    public static void refresh(Context context) {
        try {
            AppWidgetManager manager = AppWidgetManager.getInstance(context);
            for (Class<?> provider : PROVIDERS) {
                int[] ids = manager.getAppWidgetIds(new ComponentName(context, provider));
                for (int id : ids) update(context, manager, id);
            }
        } catch (RuntimeException error) {
            Log.w("Nightshift", "Could not refresh planner widgets", error);
        }
    }
    static void update(Context context, AppWidgetManager manager, int id) {
        android.appwidget.AppWidgetProviderInfo info = manager.getAppWidgetInfo(id);
        if (info == null) return;
        RemoteViews views = new RemoteViews(context.getPackageName(), info.initialLayout);
        org.json.JSONObject options=WidgetConfiguration.options(context,id);
        String date=WidgetConfiguration.title(options);
        android.graphics.Bitmap backdrop=android.graphics.Bitmap.createBitmap(360,220,android.graphics.Bitmap.Config.ARGB_8888);
        android.graphics.Paint paint=new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        paint.setColor(android.graphics.Color.parseColor(options.optString("color","#1a2b39")));
        paint.setAlpha(Math.round(options.optInt("opacity",85)*2.55f));
        new android.graphics.Canvas(backdrop).drawRoundRect(0,0,360,220,21,21,paint);
        views.setImageViewBitmap(R.id.widget_backdrop,backdrop);
        int ink=options.optBoolean("darkText")?0xff111b20:0xffffffff;
        views.setTextColor(R.id.widget_date,ink);
        views.setTextColor(R.id.widget_edit,ink);
        views.setTextViewTextSize(R.id.widget_date,android.util.TypedValue.COMPLEX_UNIT_SP,options.optInt("size",14)+1);
        views.setTextViewText(R.id.widget_date, date);
        Intent launch = new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP);
        views.setOnClickPendingIntent(R.id.widget_date, PendingIntent.getActivity(context, id, launch, PendingIntent.FLAG_IMMUTABLE));
        Intent config = new Intent(context, WidgetConfiguration.class).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
        views.setOnClickPendingIntent(R.id.widget_edit, PendingIntent.getActivity(context, id, config,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        Intent adapter = new Intent(context, WidgetRows.class)
                .setData(Uri.parse("nightshift://widget/" + id)).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
        views.setRemoteAdapter(R.id.widget_list, adapter);
        launch.setAction("com.nightshift.planner.WIDGET");
        int flags = android.os.Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0;
        views.setPendingIntentTemplate(R.id.widget_list, PendingIntent.getActivity(context, id, launch, flags));
        manager.updateAppWidget(id, views);
        manager.notifyAppWidgetViewDataChanged(id, R.id.widget_list);
    }
    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) update(context, manager, id);
    }
    @Override public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        String action = intent.getAction();
        if (COUNTDOWN.equals(action)) {
            int id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
            AppWidgetManager manager = AppWidgetManager.getInstance(context);
            if (manager.getAppWidgetInfo(id) != null) manager.notifyAppWidgetViewDataChanged(id, R.id.widget_list);
        }
        if (Intent.ACTION_DATE_CHANGED.equals(action) || Intent.ACTION_TIME_CHANGED.equals(action)
                || Intent.ACTION_TIMEZONE_CHANGED.equals(action) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)
                || Intent.ACTION_BOOT_COMPLETED.equals(action)) refresh(context);
    }
    @Override public void onDeleted(Context context, int[] ids) {
        android.content.SharedPreferences.Editor editor = Reminders.storage(context).edit();
        for (int id : ids) {
            editor.remove(key(id)).remove(WidgetConfiguration.key(id));
            scheduleCountdown(context, id, Long.MAX_VALUE);
        }
        editor.apply();
    }
}
