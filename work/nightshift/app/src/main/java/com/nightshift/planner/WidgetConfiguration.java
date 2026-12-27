package com.nightshift.planner;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import org.json.JSONArray;
import org.json.JSONObject;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;

public final class WidgetConfiguration extends Activity {
    private WebView web;
    private int id;
    static String key(int id){return "widgetOptions."+id;}
    static JSONObject options(Context c,int id){
        android.content.SharedPreferences p=Reminders.storage(c);
        boolean fresh=!p.contains(PlannerWidget.key(id));
        try{
            JSONObject settings=new JSONObject(p.getString(key(fresh?0:id),"{}"));
            settings.put("mask",fresh?settings.optInt("mask",63):PlannerWidget.selection(c,id));
            return settings;
        }catch(Exception e){return new JSONObject();}
    }
    static JSONObject planner(Context c,int mask)throws Exception{
        JSONObject state=new JSONObject(Reminders.storage(c).getString("state","{}"));
        if((mask&64)!=0)state.put("csPlayers",new JSONArray(c.getSharedPreferences("cs2",MODE_PRIVATE).getString("players","[]")));
        return state;
    }
    static String title(JSONObject options){
        String name=options.optString("title").trim();
        String date=ZonedDateTime.now().format(DateTimeFormatter.ofPattern("EEE, MMM d"));
        return name.isEmpty()?date:name+(options.optBoolean("date",true)?" · "+date:"");
    }
    static String list(Context c){
        JSONArray items=new JSONArray();
        try{
            AppWidgetManager mgr=AppWidgetManager.getInstance(c);
            for(Class<?> type:PlannerWidget.PROVIDERS){
                for(int i:mgr.getAppWidgetIds(new android.content.ComponentName(c,type))){
                    JSONObject o=options(c,i);
                    String name=o.optString("title").trim();
                    if(name.isEmpty()){
                        int mask=o.optInt("mask");
                        if(Integer.bitCount(mask)==1)name=PlannerWidget.SECTIONS[Integer.numberOfTrailingZeros(mask)];
                        else name=o.optBoolean("upcoming")?"Up next":"Daily plan";
                    }
                    items.put(new JSONObject().put("id",i).put("label",name+" · "+(type==PlannerWidget.class?"Standard":type.getSimpleName())));
                }
            }
        }catch(Exception ignored){}
        return items.toString();
    }
    @Override protected void onCreate(Bundle saved){
        super.onCreate(saved);
        setResult(RESULT_CANCELED);
        id=getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,-1);
        if(id!=0){
            android.appwidget.AppWidgetProviderInfo info=AppWidgetManager.getInstance(this).getAppWidgetInfo(id);
            if(info==null||!PlannerWidget.owns(this,info.provider)){finish();return;}
        }
        web=new WebView(this);
        web.setBackgroundColor(Appearance.applyBars(this,Appearance.isNight(this)));
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setBlockNetworkLoads(true);
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v,android.webkit.WebResourceRequest r){return true;}
        });
        web.addJavascriptInterface(new Editor(),"Widget");
        setContentView(web);
        web.loadUrl("file:///android_asset/widget.html");
    }
    public final class Editor {
        @JavascriptInterface public String read(){
            try{
                JSONObject state=planner(WidgetConfiguration.this,64);
                // The editor only needs names and identifiers for profile filters.
                JSONArray players=state.getJSONArray("csPlayers"),profiles=new JSONArray();
                for(int i=0;i<players.length();i++)profiles.put(new JSONObject().put("name",players.getJSONObject(i).getString("name")));
                return new JSONObject().put("settings",options(WidgetConfiguration.this,id))
                    .put("night",Appearance.isNight(WidgetConfiguration.this)).put("id",id)
                    .put("state",state.put("csPlayers",profiles)).toString();
            }catch(Exception e){return "{}";}
        }
        @JavascriptInterface public String preview(String raw){
            try{
                JSONObject settings=new JSONObject(raw);
                WidgetAgenda.Agenda a=WidgetAgenda.rows(planner(WidgetConfiguration.this,settings.getInt("mask")),ZonedDateTime.now(),
                    settings.getInt("mask"),Reminders.storage(WidgetConfiguration.this).getBoolean("clock12",false),settings);
                JSONArray cs=new JSONArray();
                for(WidgetAgenda.Row row:a.rows)cs.put("cs2".equals(row.section));
                return new JSONObject().put("title",title(settings)).put("rows",new JSONArray(a.lines)).put("cs",cs).toString();
            }catch(Exception e){return "{}";}
        }
        @JavascriptInterface public boolean save(String raw){
            try{
                JSONObject settings=new JSONObject(raw);
                int mask=settings.getInt("mask");
                if(mask<=0||mask>127)return false;
                if(!Reminders.storage(WidgetConfiguration.this).edit().putInt(PlannerWidget.key(id),mask)
                       .putString(key(id),settings.toString()).commit())return false;
                runOnUiThread(()->{
                    if(id!=0)PlannerWidget.update(WidgetConfiguration.this,AppWidgetManager.getInstance(WidgetConfiguration.this),id);
                    setResult(RESULT_OK,new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,id));
                    finish();
                });
                return true;
            }catch(Exception e){return false;}
        }
        @JavascriptInterface public void cancel(){runOnUiThread(()->finish());}
    }
    @Override protected void onDestroy(){
        if(web!=null){web.removeJavascriptInterface("Widget");web.destroy();}
        super.onDestroy();
    }
}
