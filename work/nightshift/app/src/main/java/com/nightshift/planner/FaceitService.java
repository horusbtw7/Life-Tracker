package com.nightshift.planner;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.IBinder;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/** User-controlled monitoring on Android 13. All requests are serialized and rate limited. */
public final class FaceitService extends Service {
    static final String ALERT="cs2_results", WATCH="cs2_monitor";
    private static final int WATCH_ID=184441;
    private static volatile boolean running;
    private static volatile long revision;
    private final ScheduledExecutorService worker=Executors.newSingleThreadScheduledExecutor();

    private static SharedPreferences prefs(Context c){return c.getSharedPreferences("cs2",MODE_PRIVATE);}
    private static JSONArray players(SharedPreferences p)throws JSONException{
        return new JSONArray(p.getString("players","[]"));
    }
    private static boolean enabled(SharedPreferences p){
        return !p.getString("token","").isEmpty()&&!p.getBoolean("paused",false)&&!"[]".equals(p.getString("players","[]"));
    }
    static void channels(Context c){
        NotificationManager nm=c.getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(ALERT,"CS2 match results",NotificationManager.IMPORTANCE_HIGH));
        nm.createNotificationChannel(new NotificationChannel(WATCH,"CS2 tracker status",NotificationManager.IMPORTANCE_LOW));
    }
    static synchronized String state(Context c){
        SharedPreferences p=prefs(c);
        try{
            JSONArray rows=players(p);
            for(int i=0;i<rows.length();i++)rows.getJSONObject(i).remove("seen");
            return new JSONObject().put("players",rows).put("connected",p.contains("token"))
                    .put("running",running).put("paused",p.getBoolean("paused",false))
                    .put("seconds",p.getInt("seconds",60)).put("allowed",Reminders.channelAllowed(c,ALERT))
                    .put("message",p.getString("message","")).toString();
        }catch(Exception bad){return "{\"players\":[],\"message\":\"Could not load CS2 profiles.\"}";}
    }
    static long version(){return revision;}
    private static JSONObject find(JSONArray rows,String name)throws JSONException{
        for(int i=0;i<rows.length();i++)if(rows.getJSONObject(i).getString("name").equalsIgnoreCase(name))return rows.getJSONObject(i);
        return null;
    }
    static synchronized String change(Context c,String op,String value){
        SharedPreferences p=prefs(c);
        SharedPreferences.Editor edit=p.edit();
        try{
            JSONArray rows=players(p);
            JSONObject player=find(rows,value);
            switch(op){
                case "add": case "muteAdd":
                    if(!value.matches("[A-Za-z0-9_-]{1,32}"))return "Enter a FACEIT nickname.";
                    if(player!=null)return "Already tracking that player.";
                    rows.put(new JSONObject().put("name",value).put("alerts",op.equals("add")).put("uid",UUID.randomUUID().toString()));
                    break;
                case "remove":
                    for(int i=0;i<rows.length();i++)if(rows.getJSONObject(i)==player){rows.remove(i);break;}
                    break;
                case "ratings": case "rating":{
                    JSONObject request=new JSONObject(value);
                    player=find(rows,request.getString("name"));
                    JSONArray entries=op.equals("ratings")?request.getJSONArray("entries"):new JSONArray().put(request);
                    JSONArray matches=player==null?null:player.optJSONArray("matches");
                    long now=System.currentTimeMillis();
                    for(int j=0;j<entries.length();j++){
                        JSONObject entry=entries.getJSONObject(j);
                        String number=entry.getString("rating");
                        if(!number.isEmpty()&&!number.matches("[0-9][.][0-9]{2}"))return "Enter a rating like 1.47.";
                        boolean found=false;
                        if(matches!=null)for(int i=0;i<matches.length();i++){
                            JSONObject m=matches.getJSONObject(i);
                            if(!m.getString("id").equals(entry.getString("id")))continue;
                            if(m.optLong("finished")<now-3*FaceitData.DAY||m.optLong("finished")>now)break;
                            if(!m.optString("rating").isEmpty())return "An official rating is now available.";
                            if(op.equals("ratings")&&m.has("enteredRating"))return "This match already has a rating.";
                            if(number.isEmpty())m.remove("enteredRating");else m.put("enteredRating",number);
                            found=true;
                            break;
                        }
                        if(!found)return "This match is no longer in recent history.";
                    }
                    break;
                }
                case "toggle":
                    if(player==null)return "Player not found.";
                    player.put("alerts",!player.optBoolean("alerts")).put("since",System.currentTimeMillis());
                    break;
                case "disconnect": edit.remove("token").remove("message").remove("retry"); break;
                case "connect":
                    value=value.trim();
                    if(!value.matches("[!-~]{8,512}"))return "Paste a valid client-side key.";
                    edit.putString("token",value).remove("retry").putBoolean("paused",false).remove("message");
                    for(int i=0;i<rows.length();i++)rows.getJSONObject(i).remove("seen");
                    reset(rows);
                    break;
                case "pause": edit.putBoolean("paused",true);break;
                case "resume": edit.putBoolean("paused",false).remove("message");reset(rows);break;
                case "refresh": reset(rows);break;
                case "seconds":
                    int interval=Integer.parseInt(value);
                    if(interval!=30&&interval!=60&&interval!=120&&interval!=300)return "Choose an interval.";
                    edit.putInt("seconds",interval);
                    break;
                default:return "Unknown action.";
            }
            if(!edit.putString("players",rows.toString()).commit())return "Could not save CS2 settings.";
            revision++;
            sync(c);
            if(op.equals("rating")||op.equals("ratings")||op.equals("add")||op.equals("muteAdd")||op.equals("remove"))PlannerWidget.refreshResults(c);
            return "";
        }catch(Exception bad){return "Could not update CS2 profiles.";}
    }
    private static void reset(JSONArray rows)throws JSONException{
        for(int i=0;i<rows.length();i++)rows.getJSONObject(i).remove("attempt");
    }
    static synchronized void sync(Context c){
        Intent intent=new Intent(c,FaceitService.class);
        if(!enabled(prefs(c))){if(running)c.stopService(intent);return;}
        if(!running)try{c.startForegroundService(intent);}
        catch(RuntimeException blocked){
            prefs(c).edit().putString("message","Monitoring stopped. Open CS2 and resume tracking.").apply();revision++;
        }
    }
    @Override public IBinder onBind(Intent i){return null;}
    @Override public int onStartCommand(Intent i,int flags,int startId){
        if(!enabled(prefs(this))){stopSelf();return START_NOT_STICKY;}
        if(!running){
            channels(this);
            PendingIntent open=PendingIntent.getActivity(this,WATCH_ID,new Intent(this,MainActivity.class)
                    .setAction("com.nightshift.planner.CS2").addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),PendingIntent.FLAG_IMMUTABLE);
            startForeground(WATCH_ID,new Notification.Builder(this,WATCH).setSmallIcon(R.drawable.ic_notification)
                    .setContentTitle("Horus 0.1% · CS2").setContentText("Checking FACEIT results · Tap to manage")
                    .setContentIntent(open).setOngoing(true).setShowWhen(false).build());
            running=true;revision++;
            worker.scheduleWithFixedDelay(()->{try{poll();}catch(Exception failure){status("Could not check FACEIT. Retrying shortly.",60000);}},0,1100,TimeUnit.MILLISECONDS);
        }
        return START_STICKY;
    }
    @Override public void onDestroy(){
        worker.shutdownNow();running=false;revision++;super.onDestroy();
    }
    private synchronized void status(String message,long wait){
        prefs(this).edit().putString("message",message).putLong("retry",System.currentTimeMillis()+wait).apply();revision++;
    }
    private long next,boardAfter;
    private int historyChecks;

    // One scoreboard request covers every tracked player in the same match.
    static String nextBoard(JSONArray rows,long now)throws JSONException{
        String best="";
        long newest=now-3*FaceitData.DAY;
        for(int i=0;i<rows.length();i++){
            JSONObject player=rows.getJSONObject(i);
            JSONArray matches=player.optJSONArray("matches");
            if(matches==null||player.optJSONObject("profile")==null||player.has("error"))continue;
            for(int k=0;k<matches.length();k++){
                JSONObject m=matches.getJSONObject(k);
                long at=m.optLong("finished"),last=m.optLong("boardChecked");
                if(at>now||at<newest||!m.optString("rating").isEmpty())continue;
                if(last>0&&(last>=at+600000L||now-last<600000L))continue;
                best=m.getString("id");
                newest=at;
            }
        }
        return best;
    }
    static boolean mergeBoard(JSONArray rows,String match,JSONObject board,long now)throws JSONException{
        boolean changed=false;
        for(int i=0;i<rows.length();i++){
            JSONObject player=rows.getJSONObject(i),profile=player.optJSONObject("profile");
            JSONArray matches=player.optJSONArray("matches");
            if(matches==null||profile==null)continue;
            for(int k=0;k<matches.length();k++){
                JSONObject m=matches.getJSONObject(k);
                if(!match.equals(m.getString("id")))continue;
                JSONObject extra=board==null?null:FaceitData.playerDetails(board,profile.getString("id"),m.optString("map"));
                if(extra!=null)FaceitData.fillMissing(m,extra);
                if(!m.optString("rating").isEmpty())m.remove("enteredRating");
                m.put("boardChecked",now);
                changed=true;
            }
        }
        return changed;
    }
    private boolean checkBoard(SharedPreferences p,JSONArray rows,long now)throws JSONException{
        if(now<boardAfter)return false;
        String match=nextBoard(rows,now);
        if(match.isEmpty()){boardAfter=now+5000;return false;}
        String token=p.getString("token","");
        JSONObject board=null;
        boardAfter=now+2000;
        try{
            board=FaceitData.scoreboard(match,token);
        }catch(FaceitData.ResponseError ex){
            if(ex.status==429){status("FACEIT rate limit reached. Retrying automatically.",Math.max(30,ex.retry)*1000L);return true;}
            if(ex.status!=404){boardAfter=now+120000;return true;}
        }catch(Exception offline){boardAfter=now+60000;return true;}
        synchronized(FaceitService.class){
            if(worker.isShutdown()||!enabled(p)||!token.equals(p.getString("token","")))return true;
            JSONArray latest=players(p);
            try{
                if(!mergeBoard(latest,match,board,now))return true;
            }catch(JSONException unexpected){
                // Optional stats must never block normal player polling.
                mergeBoard(latest,match,null,now);
            }
            if(p.edit().putString("players",latest.toString()).commit()){
                revision++;
                PlannerWidget.refreshResults(this);
            }
        }
        return true;
    }
    private long lastVersion=-1;
    private void poll()throws Exception{
        SharedPreferences p=prefs(this);
        long now=System.currentTimeMillis();
        if(worker.isShutdown()||!enabled(p)||p.getLong("retry",0)>now)return;
        if(lastVersion==revision&&now<next&&now<boardAfter&&next-now<=300000)return;
        lastVersion=revision;
        long interval=p.getInt("seconds",60)*1000L;
        JSONArray rows=players(p);JSONObject target=null;
        next=now+interval;
        for(int i=0;i<rows.length();i++){
            JSONObject r=rows.getJSONObject(i);
            long attempt=r.optLong("attempt",0);
            long due=attempt>now?0:attempt+interval;
            if(due<next){target=r;next=due;}
        }
        boolean idle=target==null||next>now;
        if((idle||historyChecks>=8)&&checkBoard(p,rows,now)){historyChecks=0;return;}
        if(idle)return;
        historyChecks++;
        String name=target.getString("name"),token=p.getString("token","");
        JSONObject profile=target.optJSONObject("profile");
        JSONArray data=null;
        String error=null;
        try{
            if(profile==null)profile=FaceitData.resolve(name,token);
            data=FaceitData.history(profile.getString("id"),token);
        }catch(FaceitData.ResponseError ex){
            if(ex.status==401||ex.status==403){
                synchronized(FaceitService.class){
                    if(!token.equals(p.getString("token","")))return;
                    p.edit().putBoolean("paused",true).putString("message","FACEIT denied access. Check the client-side key, then reconnect.").apply();
                    revision++;stopSelf();
                }
                return;
            }
            if(ex.status==429){status("FACEIT rate limit reached. Retrying automatically.",Math.max(30,ex.retry)*1000L);return;}
            error=ex.status==404?"No CS2 profile or stats found. Check the nickname.":"FACEIT returned "+ex.status+". Retrying.";
        }catch(JSONException invalid){error="Could not read FACEIT stats. Retrying.";}
        catch(Exception offline){
            // A timeout for a single nickname must not starve later players.
            synchronized(FaceitService.class){
                if(worker.isShutdown()||!enabled(p)||!token.equals(p.getString("token","")))return;
                JSONArray latest=players(p);
                JSONObject failed=find(latest,name);
                if(failed!=null&&failed.getString("uid").equals(target.getString("uid"))){
                    failed.put("attempt",now).put("error","Connection failed · retrying");
                    p.edit().putString("players",latest.toString()).apply();
                    revision++;
                }
            }
            return;
        }
        // If a brand-new alerted match lacks both teams' scores, fetch its scoreboard once before notifying.
        if(error==null&&data!=null&&target.optBoolean("alerts")&&target.optJSONArray("seen")!=null&&profile!=null){
            long since=target.optLong("since",0);
            JSONArray seen=target.optJSONArray("seen");
            java.util.Set<String> seenIds=new java.util.HashSet<>();
            for(int i=0;i<seen.length();i++)seenIds.add(seen.getString(i));
            for(int i=0;i<data.length();i++){
                JSONObject m=data.getJSONObject(i);
                String mid=m.getString("id");
                if(!seenIds.contains(mid)&&m.optLong("finished")>=since&&!FaceitData.hasBothScores(m.optString("score"))){
                    try{
                        JSONObject board=FaceitData.scoreboard(mid,token);
                        JSONObject extra=FaceitData.playerDetails(board,profile.getString("id"),m.optString("map"));
                        if(extra!=null)FaceitData.fillMissing(m,extra);
                    }catch(Exception ignored){ /* Fall back gracefully without opponent score. */ }
                    break;
                }
            }
        }
        synchronized(FaceitService.class){
            if(worker.isShutdown()||!enabled(p)||!token.equals(p.getString("token","")))return;
            rows=players(p);
            JSONObject current=find(rows,name);
            if(current==null||!current.getString("uid").equals(target.getString("uid")))return;
            current.put("attempt",now);
            if(profile!=null)current.put("profile",profile);
            JSONArray old=current.optJSONArray("matches");
            String previous=old==null||old.length()==0?"":old.getJSONObject(0).toString();
            JSONArray fresh=null;
            if(error!=null)current.put("error",error);
            else fresh=FaceitData.update(current,data,System.currentTimeMillis());
            if(!p.edit().putString("players",rows.toString()).remove("message").commit())return;
            revision++;
            if(data!=null&&!previous.equals(data.length()>0?data.getJSONObject(0).toString():""))PlannerWidget.refreshResults(this);
            if(fresh!=null&&Reminders.channelAllowed(this,ALERT))
                for(int i=fresh.length()-1;i>=0;i--)notifyResult(name,fresh.getJSONObject(i));
        }
    }
    private void notifyResult(String name,JSONObject m)throws JSONException{
        String id=m.getString("id");
        String title=FaceitData.notificationTitle(name,m);
        String body=FaceitData.notificationBody(m);
        Uri room=Uri.parse("https://www.faceit.com/en/cs2/room/"+id);
        PendingIntent open=PendingIntent.getActivity(this,0,new Intent(Intent.ACTION_VIEW,room),PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder nb=new Notification.Builder(this,ALERT).setSmallIcon(R.drawable.ic_notification)
                .setContentTitle(title).setContentIntent(open)
                .setAutoCancel(true).setWhen(m.getLong("finished")).setShowWhen(true);
        if(!body.isEmpty())nb.setContentText(body);
        getSystemService(NotificationManager.class).notify(name.toLowerCase(Locale.ROOT)+":"+id,1,nb.build());
    }
}
