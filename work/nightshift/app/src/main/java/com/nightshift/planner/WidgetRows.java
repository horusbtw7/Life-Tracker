package com.nightshift.planner;

import android.content.Intent;
import android.appwidget.AppWidgetManager;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;
import org.json.JSONObject;
import org.json.JSONException;
import java.time.ZonedDateTime;
import java.util.Collections;
import java.util.List;

public final class WidgetRows extends RemoteViewsService {
    @Override public RemoteViewsFactory onGetViewFactory(Intent intent) {
        final int id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        return new RemoteViewsFactory() {
            private volatile List<WidgetAgenda.Row> rows = Collections.emptyList();
            private volatile JSONObject settings=new JSONObject();
            public void onCreate() { onDataSetChanged(); }
            public void onDataSetChanged() {
                try {
                    settings=WidgetConfiguration.options(WidgetRows.this,id);
                    JSONObject state=WidgetConfiguration.planner(WidgetRows.this,settings.optInt("mask",63));
                    WidgetAgenda.Agenda agenda = WidgetAgenda.rows(state, ZonedDateTime.now(), settings.optInt("mask",63),
                            Reminders.storage(WidgetRows.this).getBoolean("clock12", false),settings);
                    rows = agenda.rows;
                    long identity = android.os.Binder.clearCallingIdentity();
                    try {
                        PlannerWidget.scheduleCountdown(WidgetRows.this, id, agenda.nextRefresh);
                    } finally {
                        android.os.Binder.restoreCallingIdentity(identity);
                    }
                } catch (Exception e) {
                    android.util.Log.w("Nightshift", "Could not read widget schedule", e);
                    rows = Collections.singletonList(new WidgetAgenda.Row("Open Horus 0.1% to view your planner","schedule","",""));
                }
            }
            public void onDestroy() {}
            public int getCount() { return rows.size(); }
            public RemoteViews getViewAt(int i) {
                List<WidgetAgenda.Row> current = rows;
                if (i < 0 || i >= current.size()) return null;
                RemoteViews row = new RemoteViews(getPackageName(), R.layout.widget_row);
                WidgetAgenda.Row item=current.get(i);
                android.text.SpannableString text=new android.text.SpannableString(item.line);
                if("cs2".equals(item.section)){
                    int begin=item.line.indexOf(" · ")+3;
                    for(int k=begin;k<Math.min(begin+5,text.length());k++){
                        char result=text.charAt(k);
                        if(result!='W'&&result!='L')break;
                        text.setSpan(new android.text.style.BackgroundColorSpan(result=='W'?0xff00ff00:0xffff0000),k,k+1,33);
                        text.setSpan(new android.text.style.ForegroundColorSpan(0xff000000),k,k+1,33);
                    }
                }
                row.setTextViewText(R.id.widget_line,text);
                row.setTextColor(R.id.widget_line,settings.optBoolean("darkText")?0xff111b20:0xfff5f8fa);
                row.setTextViewTextSize(R.id.widget_line,android.util.TypedValue.COMPLEX_UNIT_SP,settings.optInt("size",14));
                int pad=Math.round(getResources().getDisplayMetrics().density*settings.optInt("spacing",3));
                row.setViewPadding(R.id.widget_line,0,pad,0,pad);
                row.setOnClickFillInIntent(R.id.widget_line,new Intent().putExtra("section",item.section)
                        .putExtra("record",item.id).putExtra("day",item.date));
                return row;
            }
            public RemoteViews getLoadingView() { return null; }
            public int getViewTypeCount() { return 1; }
            public long getItemId(int i) { return i; }
            public boolean hasStableIds() { return false; }
        };
    }
}
