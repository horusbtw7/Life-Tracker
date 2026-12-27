package qa;

import android.app.Activity;
import org.json.JSONObject;
import org.json.JSONArray;
import android.app.Instrumentation;
import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import android.content.SharedPreferences;
import android.graphics.Rect;
import android.os.SystemClock;
import android.view.MotionEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import java.util.Arrays;
import java.util.Scanner;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

public final class PlannerChecks extends Instrumentation {
    private Bundle options;
    public void onCreate(Bundle args) {
        super.onCreate(args);
        options = args;
        start();
    }
    private WebView find(View view) {
        if (view instanceof WebView) return (WebView)view;
        if (view instanceof ViewGroup) {
            ViewGroup group = (ViewGroup)view;
            for (int i=0; i<group.getChildCount(); i++) {
                WebView match = find(group.getChildAt(i));
                if(match!=null) return match;
            }
        }
        return null;
    }
    String evaluate(Activity activity,String script) throws Exception {
        CountDownLatch latch = new CountDownLatch(1);
        AtomicReference<String> result = new AtomicReference<>();
        runOnMainSync(()->find(activity.getWindow().getDecorView()).evaluateJavascript(script, value->{
            result.set(value); latch.countDown();
        }));
        if(!latch.await(12,TimeUnit.SECONDS)) throw new IllegalStateException("WebView timeout");
        return result.get();
    }
    private AccessibilityNodeInfo locate(AccessibilityNodeInfo n,String value) {
        if(n==null)return null;
        if(value.endsWith(".png") && n.getContentDescription()!=null && n.getContentDescription().toString().startsWith(value+","))return n;
        if(value.contentEquals(n.getText()==null?"":n.getText()) ||
           value.contentEquals(n.getContentDescription()==null?"":n.getContentDescription()))return n;
        for(int i=0;i<n.getChildCount();i++) {
            AccessibilityNodeInfo found=locate(n.getChild(i),value);
            if(found!=null)return found;
        }
        return null;
    }
    boolean click(String label) {
        AccessibilityNodeInfo node=locate(getUiAutomation().getRootInActiveWindow(),label);
        if(node==null)return false;
        if(label.endsWith(".wav")) {
            for(AccessibilityNodeInfo p=node;p!=null;p=p.getParent()) {
                if("com.android.documentsui:id/item_root".equals(p.getViewIdResourceName())){node=p;break;}
            }
        }
        if(node.isClickable() && node.performAction(AccessibilityNodeInfo.ACTION_CLICK))return true;
        Rect rect=new Rect();node.getBoundsInScreen(rect);
        if(rect.isEmpty())return false;
        long now=SystemClock.uptimeMillis();
        for(int action:new int[]{MotionEvent.ACTION_DOWN,MotionEvent.ACTION_UP}){
            MotionEvent e=MotionEvent.obtain(now,SystemClock.uptimeMillis(),action,rect.centerX(),rect.centerY(),0);
            e.setSource(android.view.InputDevice.SOURCE_TOUCHSCREEN);
            getUiAutomation().injectInputEvent(e,true);e.recycle();SystemClock.sleep(60);
        }
        return true;
    }
    private void chooseDocument(String file) throws Exception {
        boolean drawer=false;
        for(int i=0;i<32;i++){
            Thread.sleep(400);
            if(click(file)){
                Thread.sleep(850);
                AccessibilityNodeInfo root=getUiAutomation().getRootInActiveWindow();
                if(root!=null && !"com.android.documentsui".contentEquals(root.getPackageName()))return;
                continue;
            }
            if(!drawer && click("Show roots")){drawer=true;continue;}
            if(drawer && click("Downloads"))drawer=false;
        }
        throw new IllegalStateException("File missing from DocumentsUI: "+file);
    }
    private void waitName(SharedPreferences p,String key,String name) throws Exception {
        for(int i=0;i<40;i++){if(name.equals(p.getString(key,"")))return; Thread.sleep(250);}
        throw new IllegalStateException(key+" expected "+name+" got "+p.getString(key,""));
    }
    private String sounds(Activity activity) throws Exception {
        SharedPreferences p=getTargetContext().getSharedPreferences("planner",0);
        evaluate(activity,"document.querySelector('#settings').click(); document.querySelector('[data-alarm-sound=song]').click()");
        chooseDocument("Sunrise-QA.wav");waitName(p,"alarmSoundName","Sunrise-QA.wav");
        String alarm=p.getString("alarmSoundUri","");
        if(alarm.isEmpty())throw new IllegalStateException("Missing alarm sound URI");
        Thread.sleep(400);
        evaluate(activity,"document.querySelector('[data-sound=tone]').click()");
        boolean chosen=false;
        for(int i=0;i<20;i++){Thread.sleep(350);if(click("Adara")){chosen=true;break;}}
        if(!chosen || !click("OK"))throw new IllegalStateException("System tone picker failed");
        waitName(p,"soundName","Adara");
        if(!alarm.equals(p.getString("alarmSoundUri","")))throw new IllegalStateException("Alarm changed after tone");
        Thread.sleep(400);
        evaluate(activity,"document.querySelector('[data-sound=song]').click()");
        chooseDocument("Notice-QA.wav");waitName(p,"soundName","Notice-QA.wav");
        String notification=p.getString("soundUri","");
        if(!alarm.equals(p.getString("alarmSoundUri","")) || alarm.equals(notification) || notification.isEmpty())throw new IllegalStateException("Target sounds changed together");
        return "PASS alarm song "+alarm+"; notification changed to Adara then independent song "+notification;
    }
    private void importLegacySound(String file,String name) throws Exception {
        android.content.Context context=getTargetContext();
        android.content.ContentResolver resolver=context.getContentResolver();
        android.content.ContentValues meta=new android.content.ContentValues();
        meta.put("_display_name",file);
        meta.put("mime_type","audio/wav");
        meta.put("relative_path","Music/UpgradeFixture/"+System.nanoTime()+"/");
        android.net.Uri source=resolver.insert(android.provider.MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,meta);
        if(source==null)throw new IllegalStateException("Could not create QA music fixture");
        try(java.io.InputStream in=getContext().getAssets().open(file);java.io.OutputStream out=resolver.openOutputStream(source)){
            byte[] buf=new byte[8192];int count;
            while((count=in.read(buf))!=-1)out.write(buf,0,count);
        }
        ClassLoader loader=context.getClassLoader();
        Class<?> sound=loader.loadClass("com.nightshift.planner.Reminders$Sound");
        Object target=java.lang.Enum.valueOf((Class)sound,name);
        java.lang.reflect.Method begin=loader.loadClass("com.nightshift.planner.Reminders").getDeclaredMethod("beginSoundChoice",sound);
        begin.setAccessible(true);
        long token=(Long)begin.invoke(null,target);
        java.lang.reflect.Method ingest=loader.loadClass("com.nightshift.planner.SongImport").getDeclaredMethod(
            "fromDocument",android.content.Context.class,android.net.Uri.class,sound,long.class);
        ingest.setAccessible(true);
        if(!file.equals(ingest.invoke(null,context,source,target,token)))throw new IllegalStateException("Actual v1.3 audio importer did not save "+file);
    }
    private String release15(Activity activity) throws Exception {
        android.content.Context context = activity;
        String smoke = evaluate(activity, "(function(){document.querySelector('#settings').click();let clock=document.querySelector('#clock-format');clock.value='12';clock.dispatchEvent(new Event('change',{bubbles:true}));let ramp=document.querySelector('#alarm-ramp');if(!ramp.checked)ramp.click();let status=JSON.parse(Phone.status());if(!Phone.clock12()||!status.alarmRamp||Phone.setAlarmVolume(status.alarmVolume)!==status.alarmVolume)throw Error('bridge');document.querySelector('[data-close]').click();let s=JSON.parse(Phone.read()||'null')||Planner.initial();s.subscriptions=[{id:'qa',name:'Widget countdown QA',start:new Date().toISOString().slice(0,10),duration:1,unit:'month'}];return Phone.save(JSON.stringify(s),JSON.stringify([...Planner.rules(s),...Medicine.rules(s)]));})()");
        if (!"true".equals(smoke)) throw new AssertionError("Clock, ramp, volume and state bridge failed: "+smoke);
        for (String slot : new String[]{"background","sleep"}) {
            evaluate(activity,"Phone.choosePicture('"+slot+"')");
            boolean applied=false;
            for(int i=0;i<150;i++) {
                Thread.sleep(200);
                if("true".equals(evaluate(activity, "document.documentElement.classList.contains('custom-"+slot+"') && Phone.picture('"+slot+"').startsWith('data:image/jpeg;base64,')"))){applied=true;break;}
            }
            if(!applied)throw new IllegalStateException("Image not applied: "+slot);
        }
        android.appwidget.AppWidgetManager manager=android.appwidget.AppWidgetManager.getInstance(context);
        android.appwidget.AppWidgetHost host=new android.appwidget.AppWidgetHost(context,39102);
        int id=host.allocateAppWidgetId();
        try {
            android.content.ComponentName component=new android.content.ComponentName(context,"com.nightshift.planner.PlannerWidget");
            if(!manager.bindAppWidgetIdIfAllowed(id,component)) throw new IllegalStateException("QA host lacks binding permission");
            Intent setup=new Intent().setClassName(context,"com.nightshift.planner.WidgetConfiguration")
                .putExtra(android.appwidget.AppWidgetManager.EXTRA_APPWIDGET_ID,id).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            Activity config=startActivitySync(setup);
            runOnMainSync(()->{
                for(int i=0;i<4;i++)((android.widget.CheckBox)config.findViewById(1000+i)).setChecked(false);
                android.widget.LinearLayout form=(android.widget.LinearLayout)config.findViewById(1000).getParent();
                form.getChildAt(form.getChildCount()-1).performClick();
            });
            int saved=context.getSharedPreferences("planner",0).getInt("widgetSections."+id,0);
            if(saved!=16)throw new IllegalStateException("Configuration mask was "+saved);
            runOnMainSync(()->{
                host.startListening();
                activity.setContentView(host.createView(activity,id,manager.getAppWidgetInfo(id)));
            });
            for(int i=0;i<50;i++){
                Thread.sleep(200);
                if(locatePrefix(getUiAutomation().getRootInActiveWindow(),"Widget countdown QA"))return "PASS both Android document pickers and image imports, native volume, ramp preference, 12h preference, real widget binding, content selection and countdown row";
            }
            throw new IllegalStateException("Hosted widget row missing");
        } finally {
            runOnMainSync(()->{host.stopListening();host.deleteHost();});
        }
    }
    private void collectText(View view,StringBuilder text){
        if(view instanceof android.widget.TextView)text.append(((android.widget.TextView)view).getText()).append("|");
        if(view instanceof ViewGroup){ViewGroup group=(ViewGroup)view;for(int i=0;i<group.getChildCount();i++)collectText(group.getChildAt(i),text);}
    }
    private String notes17(Activity activity) throws Exception {
        String saved=evaluate(activity,"(function(){const s=Planner.initial(),d=new Date(Date.now()+60000),time=[d.getHours(),d.getMinutes()].map(n=>String(n).padStart(2,'0')).join(':');s.medicines=[{id:'m',name:'Note test',note:'During meals · Custom text',days:[0,1,2,3,4,5,6],remind:true,doses:[{id:'dose17',pills:'1',time}]}];return Phone.save(JSON.stringify(s),JSON.stringify(Medicine.rules(s)))})()");
        if(!"true".equals(saved)) throw new IllegalStateException("Fixture not scheduled");
        android.appwidget.AppWidgetHost host=new android.appwidget.AppWidgetHost(activity,39117);
        android.appwidget.AppWidgetManager manager=android.appwidget.AppWidgetManager.getInstance(activity);
        int id=host.allocateAppWidgetId();
        try {
            if(!manager.bindAppWidgetIdIfAllowed(id,new android.content.ComponentName(activity,"com.nightshift.planner.PlannerWidget")))throw new IllegalStateException("Widget binding failed");
            Intent configIntent=new Intent().setClassName(activity,"com.nightshift.planner.WidgetConfiguration")
                .putExtra(android.appwidget.AppWidgetManager.EXTRA_APPWIDGET_ID,id).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            Activity config=startActivitySync(configIntent);
            runOnMainSync(()->{
                for(int i=0;i<5;i++)((android.widget.CheckBox)config.findViewById(1000+i)).setChecked(i==3);
                android.widget.LinearLayout form=(android.widget.LinearLayout)config.findViewById(1000).getParent();
                form.getChildAt(form.getChildCount()-1).performClick();
            });
            runOnMainSync(()->{host.startListening();activity.setContentView(host.createView(activity,id,manager.getAppWidgetInfo(id)));});
            boolean widget=false,notification=false;
            StringBuilder visibleText=new StringBuilder();
            android.app.NotificationManager nm=activity.getSystemService(android.app.NotificationManager.class);
            for(int i=0;i<90;i++){
                Thread.sleep(1000);
                if(!widget){
                    runOnMainSync(()->{visibleText.setLength(0);collectText(activity.getWindow().getDecorView(),visibleText);});
                    widget=visibleText.toString().contains("During meals · Custom text");
                }
                for(android.service.notification.StatusBarNotification n:nm.getActiveNotifications()){
                    if(!"medicine-dose17".equals(n.getTag()))continue;
                    Bundle extras=n.getNotification().extras;
                    String text="Scheduled dose · 1 pill · During meals · Custom text";
                    notification=text.contentEquals(extras.getCharSequence(android.app.Notification.EXTRA_TEXT,"")) && text.contentEquals(extras.getCharSequence(android.app.Notification.EXTRA_BIG_TEXT,""));
                }
                if(notification&&widget)return "PASS scheduled Android notification, expanded notification, and hosted medicine widget all displayed the saved note";
            }
            throw new IllegalStateException("widget="+widget+", notification="+notification+", rows="+visibleText);
        }finally{runOnMainSync(()->{host.stopListening();host.deleteHost();});}
    }
    private boolean locatePrefix(AccessibilityNodeInfo node,String prefix){
        if(node==null)return false;
        if(node.getText()!=null && node.getText().toString().startsWith(prefix))return true;
        for(int i=0;i<node.getChildCount();i++)if(locatePrefix(node.getChild(i),prefix))return true;
        return false;
    }
    private String extras114(Activity activity)throws Exception{
        String result=evaluate(activity,"(()=>{const q=s=>document.querySelector(s);Phone.csChange('remove','donk666');q('#settings').click();q('[aria-label=Violet]').click();q('[data-close]').click();q('[data-tab=workout]').click();q('[data-fit-new]').click();q('#fit-title').value='Evening lifts';q('#fit-time').value='21:00';q('#fit-repeat').value='interval';q('#fit-repeat').dispatchEvent(new Event('change',{bubbles:true}));q('#fit-alert').checked=true;q('#fit-form .primary').click();q('[data-tab=cs2]').click();q('[data-cs-add]').click();q('#cs-name').value='https://www.faceit.com/en/players/donk666/cs2/history';q('#cs-player .primary').click();return JSON.stringify([q('[data-profile]').innerText,JSON.parse(Phone.read()).hue,JSON.parse(Phone.read()).workouts.at(-1).title])})()");
        if(result==null||!result.contains("donk666")||!result.contains("267")||!result.contains("Evening lifts"))throw new Exception("Android UI "+result);
        if(!getTargetContext().getSharedPreferences("planner",0).getString("rules","").contains("workout-"))throw new Exception("no reminder");
        ClassLoader loader=activity.getClassLoader();
        Class<?> model=loader.loadClass("com.nightshift.planner.FaceitData");
        java.lang.reflect.Method parse=model.getDeclaredMethod("parse",org.json.JSONObject.class);
        java.lang.reflect.Method update=model.getDeclaredMethod("update",org.json.JSONObject.class,org.json.JSONArray.class,long.class);
        parse.setAccessible(true);update.setAccessible(true);
        long now=System.currentTimeMillis();
        org.json.JSONObject stats=new org.json.JSONObject().put("Match Id","1-example123").put("Match Finished At",now).put("Result","1").put("Map","de_mirage").put("Final Score","16 / 14").put("Kills","23").put("Deaths","16").put("K/D Ratio","1.44").put("K/R Ratio","0.77").put("ADR","110").put("FACEIT Rating","1.68");
        org.json.JSONObject data=new org.json.JSONObject().put("items",new org.json.JSONArray().put(new org.json.JSONObject().put("stats",stats)));
        org.json.JSONArray rows=(org.json.JSONArray)parse.invoke(null,data);
        org.json.JSONObject player=new org.json.JSONObject().put("alerts",true);
        if(((org.json.JSONArray)update.invoke(null,player,rows,now)).length()!=0)throw new Exception("baseline");
        stats.put("Match Id","1-new").put("Match Finished At",now+1);
        rows=(org.json.JSONArray)parse.invoke(null,data);
        if(((org.json.JSONArray)update.invoke(null,player,rows,now+2)).length()!=1||((org.json.JSONArray)update.invoke(null,player,rows,now+3)).length()!=0)throw new Exception("duplicate");
        player.put("alerts",false);stats.put("Match Id","1-muted");
        if(((org.json.JSONArray)update.invoke(null,player,parse.invoke(null,data),now+4)).length()!=0)throw new Exception("muting");
        Class<?> svc=loader.loadClass("com.nightshift.planner.FaceitService");
        Class<?> source=loader.loadClass("com.nightshift.planner.FaceitData$PageSource");
        java.lang.reflect.Method pages=model.getDeclaredMethod("loadPages",long.class,source);
        pages.setAccessible(true);
        int[] calls={0};
        Object api=java.lang.reflect.Proxy.newProxyInstance(loader,new Class<?>[]{source},(proxy,method,args)->{
            int n=calls[0]++;
            if((Long)args[0]!=now-259200000L||(Long)args[1]!=(n==0?now:now-20*3600000L-1)||n>1)throw new Exception("cursor");
            JSONArray items=new JSONArray();
            for(int j=n==0?1:20;j<=(n==0?20:25);j++){
                JSONObject one=new JSONObject(stats.toString()).put("Match Id","recent"+j).put("Match Finished At",now-j*3600000L).put("Headshots %","51%");
                one.remove("FACEIT Rating");
                items.put(new JSONObject().put("stats",one));
            }
            if(n==1)items.put(new JSONObject().put("stats",new JSONObject(stats.toString()).put("Match Finished At",now-259200001L)));
            return new JSONObject().put("items",items);
        });
        JSONArray history=(JSONArray)pages.invoke(null,now,api);
        if(calls[0]!=2||history.length()!=25||!history.getJSONObject(0).getString("hs").equals("51"))throw new Exception("history "+history.length());
        java.lang.reflect.Method next=svc.getDeclaredMethod("nextBoard",JSONArray.class,long.class);
        java.lang.reflect.Method merge=svc.getDeclaredMethod("mergeBoard",JSONArray.class,String.class,JSONObject.class,long.class);
        next.setAccessible(true);merge.setAccessible(true);
        JSONObject active=new JSONObject().put("profile",new JSONObject().put("id","target")).put("matches",history);
        JSONObject neighbor=new JSONObject().put("profile",new JSONObject().put("id","other")).put("matches",new JSONArray(history.toString()));
        JSONArray profiles=new JSONArray().put(active).put(neighbor);
        JSONObject teammate=new JSONObject().put("player_id","other").put("player_stats",new JSONObject().put("Rating","0.82"));
        JSONObject wanted=new JSONObject().put("player_id","target").put("player_stats",new JSONObject().put("faceit_rating",new JSONObject().put("value","1,63")).put("Penta Kills","1"));
        JSONObject team=new JSONObject().put("players",new JSONArray().put(teammate).put(wanted));
        JSONObject round=new JSONObject().put("teams",new JSONArray().put(team)).put("round_stats",new JSONObject().put("Map","de_mirage"));
        JSONObject board=new JSONObject().put("rounds",new JSONArray().put(round));
        if(!"recent1".equals(next.invoke(null,profiles,now)))throw new Exception("board order");
        JSONArray reload=new JSONArray(history.toString());
        history.getJSONObject(0).put("enteredRating","1.00");
        merge.invoke(null,profiles,"recent1",board,now);
        if(!"0.82".equals(neighbor.getJSONArray("matches").getJSONObject(0).getString("rating"))||history.getJSONObject(0).has("enteredRating"))throw new Exception("wrong player");
        update.invoke(null,active,reload,now);
        JSONObject first=reload.getJSONObject(0);
        if(!first.getString("rating").equals("1.63")||!first.getString("aces").equals("1")||!"recent2".equals(next.invoke(null,profiles,now)))throw new Exception("rating cache");
        round.getJSONObject("round_stats").put("Map","de_nuke");
        merge.invoke(null,profiles,"recent2",board,now);
        if(!reload.getJSONObject(1).getString("rating").isEmpty()||!"recent3".equals(next.invoke(null,profiles,now)))throw new Exception("wrong map");
        java.lang.reflect.Method notify=svc.getDeclaredMethod("notifyResult",String.class,org.json.JSONObject.class);
        notify.setAccessible(true);
        // Use the test app's local service instance with an isolated, offline preference fixture.
        SharedPreferences cs=activity.getSharedPreferences("cs2",0);
        String original=cs.getString("players","[]");
        try{
            reload.put(new JSONObject(reload.getJSONObject(0).toString()).put("id","stale").put("finished",now-8*86400000L));
            active.put("name","donk666").put("uid","fake");
            cs.edit().putString("players",new JSONArray().put(active).toString()).commit();
            String screen=evaluate(activity,"(()=>{const q=s=>document.querySelector(s);window.openTracker();q('[data-layout=day]').click();const count=document.querySelectorAll('.cs-day .open-match').length;q('[data-profile]').click();const matches=document.querySelectorAll('.cs-detail .open-match').length;const rating=q('.cs-detail .official').textContent;q('[data-close]').click();const saved=Phone.csChange('ratings',JSON.stringify({name:'donk666',entries:[{id:'recent2',rating:'1.82'}]}));return [count,matches,rating,JSON.parse(Phone.csState()).players[0].matches[1].enteredRating,saved].join('|')})()");
            if(screen==null||!screen.contains("23|25|1.63|1.82|"))throw new Exception("on-device windows and ratings "+screen);
        }finally{cs.edit().putString("players",original).commit();}
        cs.edit().putString("token","fixture-only").putLong("retry",now+120000).apply();
        runOnMainSync(()->activity.startForegroundService(new Intent().setClass(activity,svc)));
        Thread.sleep(11500);
        android.app.NotificationManager nm=activity.getSystemService(android.app.NotificationManager.class);
        boolean watch=false;
        for(android.service.notification.StatusBarNotification n:nm.getActiveNotifications())if(n.getId()==184441)watch=true;
        if(!watch)throw new Exception("monitor did not start "+evaluate(activity,"Phone.csState()"));
        Object testService=svc.getConstructor().newInstance();
        java.lang.reflect.Method attach=android.content.ContextWrapper.class.getDeclaredMethod("attachBaseContext",android.content.Context.class);
        attach.setAccessible(true);attach.invoke(testService,activity);
        notify.invoke(testService,"donk666",rows.getJSONObject(0));
        cs.edit().remove("token").remove("retry").apply();
        activity.stopService(new Intent().setClass(activity,svc));
        Thread.sleep(500);
        boolean sent=false;
        for(android.service.notification.StatusBarNotification n:nm.getActiveNotifications()){
            if("donk666:1-new".equals(n.getTag())){
                String text=n.getNotification().extras.getString(android.app.Notification.EXTRA_BIG_TEXT);
                sent=text.contains("mirage")&&text.contains("1.44")&&text.contains("Rating 1.68")&&!text.contains("K/R")&&!text.contains("ADR")&&text.contains("16 / 14")&&n.getNotification().contentIntent!=null;
            }
        }
        if(!sent)throw new Exception("result notification missing");
        android.appwidget.AppWidgetHost host=new android.appwidget.AppWidgetHost(activity,39118);
        android.appwidget.AppWidgetManager manager=android.appwidget.AppWidgetManager.getInstance(activity);
        int id=host.allocateAppWidgetId();
        try{
            if(!manager.bindAppWidgetIdIfAllowed(id,new android.content.ComponentName(activity,"com.nightshift.planner.PlannerWidget")))throw new Exception("widget bind");
            Activity config=startActivitySync(new Intent().setClassName(activity,"com.nightshift.planner.WidgetConfiguration").putExtra(android.appwidget.AppWidgetManager.EXTRA_APPWIDGET_ID,id).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            for(int n=0;n<50;n++){if("true".equals(evaluate(config,"!!document.querySelector('#widget-form')")))break;Thread.sleep(150);}
            evaluate(config,"document.querySelectorAll('[data-preset-mask]')[4].click();document.querySelector('[name=title]').value='Training';document.querySelector('[name=opacity]').value=65;document.querySelector('[data-bg]').click()");
            Thread.sleep(300);
            String text=evaluate(config,"document.querySelector('#widget-sample').innerText");
            if(!text.contains("Evening lifts")||text.contains("Bedtime"))throw new Exception("preview "+text);
            evaluate(config,"document.querySelector('#widget-form .primary').click()");
            Thread.sleep(450);
            AtomicReference<android.appwidget.AppWidgetHostView> hosted=new AtomicReference<>();
            runOnMainSync(()->{
                host.startListening();
                hosted.set(host.createView(activity,id,manager.getAppWidgetInfo(id)));
                activity.addContentView(hosted.get(),new ViewGroup.LayoutParams(-1,-1));
            });
            StringBuilder lines=new StringBuilder();
            for(int n=0;n<22;n++){
                Thread.sleep(450);
                runOnMainSync(()->{lines.setLength(0);collectText(activity.getWindow().getDecorView(),lines);});
                if(lines.toString().contains("Evening lifts")&&lines.toString().contains("Training")&&!lines.toString().contains("Bedtime")){
                    runOnMainSync(()->{
                        android.widget.ListView lv=hosted.get().findViewById(activity.getResources().getIdentifier("widget_list","id",activity.getPackageName()));
                        lv.performItemClick(lv.getChildAt(0),0,lv.getItemIdAtPosition(0));
                    });
                    Thread.sleep(800);
                    String clicked=evaluate(activity,"document.querySelector('#fit-session')?.innerText");
                    if(clicked==null||!clicked.contains("Finish workout"))throw new Exception("Widget tap failed "+clicked);
                    return "PASS Android 24h and 72h views, rating import, 72h pages, scoreboard ratings by player and map, cache, workout reminder, donk666 link, monitor, simulated rating notification, deduplication, mute, preset, filtered widget and workout tap";
                }
            }
            throw new Exception("widget "+lines);
        }finally{runOnMainSync(()->{host.stopListening();host.deleteHost();});}
    }
    @Override public void onStart() {
        Bundle report=new Bundle();
        try {
            String name=options.getString("suite");
            if("extras114".equals(name))getTargetContext().getSharedPreferences("cs2",0).edit().remove("token").remove("retry").apply();
            if(!Arrays.asList("seed","upgrade","reminders","sounds","theme","recurrence","legacy14","release15","gallery16","alarm16","notes17","lockedAlarm","testWake111","editorAlarm112","extras114").contains(name)) throw new IllegalArgumentException();
            Intent open=new Intent().setClassName("com.nightshift.planner","com.nightshift.planner.MainActivity").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            Activity activity=startActivitySync(open);
            for(int i=0;i<80;i++) {
                if ("true".equals(evaluate(activity,"Boolean(document.querySelector('[data-tab]'))"))) break;
                Thread.sleep(150);
            }
            if("extras114".equals(name)){
                report.putString("details",extras114(activity));finish(Activity.RESULT_OK,report);return;
            }
            if("notes17".equals(name)){
                report.putString("details",notes17(activity));finish(Activity.RESULT_OK,report);return;
            }
            if ("gallery16".equals(name) || "alarm16".equals(name)) {
                GalleryChecks checks = new GalleryChecks(this,activity);
                String message = name.equals("gallery16") ? checks.gallery() : checks.alarm();
                report.putString("details",message);
                finish(Activity.RESULT_OK,report);return;
            }
            if("release15".equals(name)){
                String message=release15(activity);
                report.putString("details",message);
                finish(Activity.RESULT_OK,report);return;
            }
            if("sounds".equals(name)){
                report.putString("details",sounds(activity));finish(Activity.RESULT_OK,report);return;
            }
            if("legacy14".equals(name)){
                importLegacySound("Sunrise-QA.wav","ALARM");
                importLegacySound("Notice-QA.wav","REMINDER");
            }
            if("recurrence".equals(name)){
                SharedPreferences p=getTargetContext().getSharedPreferences("planner",0);
                report.putString("details",p.getString("occurrences","{}"));finish(Activity.RESULT_OK,report);return;
            }
            String script;
            try(Scanner stream=new Scanner(getContext().getAssets().open(name + ".js"),"UTF-8")) {
                script=stream.useDelimiter("\\A").next();
            }
            String result=evaluate(activity,"(function(){try{"+script+"}catch(e){return 'FAIL '+e.message+' '+e.stack}})()");
            report.putString("details",result);
            finish(result.contains("PASS ") ? Activity.RESULT_OK : Activity.RESULT_CANCELED,report);
        } catch(Exception error) {report.putString("details",error.toString());finish(Activity.RESULT_CANCELED,report);}
    }
}
