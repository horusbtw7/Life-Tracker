package com.nightshift.planner;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.util.ArrayDeque;
import java.util.LinkedHashMap;
import java.util.UUID;

public final class SleepAlarmService extends Service {
    static final String CHANNEL = "nightshift_sleep_alarms";
    static final String DISMISS = "com.nightshift.planner.DISMISS_ALARM";
    static final String TEST = "com.nightshift.planner.TEST_WAKE_ALARM";
    private static final String TEST_ID = "nightshift-wake-test";
    private static final int NOTIFICATION_ID = 3158;
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static SleepAlarmService current;

    private String session;
    private final LinkedHashMap<String, String> ringing = new LinkedHashMap<>();
    private final ArrayDeque<Uri> sources = new ArrayDeque<>();
    private final AudioAttributes attributes = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
    private final Runnable timeout = this::finishRinging;
    private MediaPlayer player;
    private long rampStart;
    private final Runnable ramp = new Runnable() {
        @Override public void run() {
            if (player == null) return;
            long elapsed = android.os.SystemClock.elapsedRealtime() - rampStart;
            float progress = Math.min(1f, elapsed / 60_000f);
            float gain = 0.08f + 0.92f * progress;
            player.setVolume(gain, gain);
            if (progress < 1f) MAIN.postDelayed(this, 250);
        }
    };
    private AudioFocusRequest focus;

    static void makeChannel(NotificationManager manager) {
        if (manager.getNotificationChannel(CHANNEL) != null) return;
        NotificationChannel channel = new NotificationChannel(CHANNEL, "Sleep alarms", NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("Ringing alarms with a Dismiss button");
        channel.setSound(null, null); // The alarm player loops on the phone's alarm stream.
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        manager.createNotificationChannel(channel);
    }

    static boolean allowed(Context context) { return Reminders.channelAllowed(context, CHANNEL); }

    static boolean scheduleTest(Context context) {
        if (!Reminders.exact(context)) return false;
        long due = System.currentTimeMillis() + 20_000;
        Intent intent = new Intent(context, ReminderReceiver.class).setAction(TEST).putExtra("due", due);
        PendingIntent delivery = PendingIntent.getBroadcast(context, 8, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        try {
            context.getSystemService(android.app.AlarmManager.class).setAlarmClock(
                    new android.app.AlarmManager.AlarmClockInfo(due, Reminders.openPlanner(context)), delivery);
            return true;
        } catch (SecurityException revoked) {
            return false;
        }
    }

    static void deliverTest(Context context, long due) {
        long late = System.currentTimeMillis() - due;
        if (late < 0 || late > 60_000 || !allowed(context) || current != null) return;
        try {
            start(context, new JSONObject().put("id", TEST_ID).put("title", "Test wake-up alarm"));
        } catch (JSONException invalid) {
            Log.w("Nightshift", "Could not prepare test alarm", invalid);
        }
    }

    static boolean start(Context context, JSONObject rule) {
        Intent start = new Intent(context, SleepAlarmService.class).putExtra("rule", rule.toString());
        try {
            return context.startForegroundService(start) != null;
        } catch (IllegalStateException | SecurityException denied) {
            Log.w("Nightshift", "Android restricted alarm playback", denied);
            return false;
        }
    }

    static void checkEditedRules() {
        MAIN.post(() -> {
            if (current != null) current.syncRules();
        });
    }

    static void dismiss(String token) {
        if (current != null && current.session.equals(token)) current.finishRinging();
    }

    static String activeTitle(String token) {
        return current != null && current.session.equals(token) && !current.ringing.isEmpty()
                ? current.title() : null;
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || intent.getStringExtra("rule") == null) {
            stopSelf(startId);
            return START_NOT_STICKY;
        }
        boolean first = ringing.isEmpty();
        if (first) session = UUID.randomUUID().toString();
        String raw = intent.getStringExtra("rule");
        String id;
        try {
            id = new JSONObject(raw).getString("id");
            if (!TEST_ID.equals(id) && ringing.remove(TEST_ID) != null) {
                MAIN.removeCallbacks(timeout);
                MAIN.postDelayed(timeout, Schedule.RING_WINDOW);
            }
            ringing.put(id, raw);
        } catch (JSONException corrupt) {
            stopSelf(startId);
            return START_NOT_STICKY;
        }
        current = this;
        try {
            startForeground(NOTIFICATION_ID, notification());
        } catch (IllegalStateException | SecurityException denied) {
            Log.w("Nightshift", "Android restricted foreground alarm", denied);
            if (Reminders.allowed(this)) Reminders.show(this, "missed.sleep", title(), "Your sleep alarm was due.");
            finishRinging();
            return START_NOT_STICKY;
        }
        if (!syncRules()) return START_NOT_STICKY;
        if (first) {
            startAudio();
            MAIN.postDelayed(timeout, TEST_ID.equals(id) ? 30_000 : Schedule.RING_WINDOW);
        }
        return START_NOT_STICKY;
    }

    private boolean syncRules() {
        try {
            JSONArray rules = new JSONArray(Reminders.storage(this).getString("rules", "[]"));
            java.util.Set<String> active = new java.util.HashSet<>();
            for (int i = 0; i < rules.length(); i++) {
                JSONObject rule = rules.getJSONObject(i);
                String id = rule.getString("id");
                if (rule.optBoolean("alarm") && rule.toString().equals(ringing.get(id))) active.add(id);
            }
            if (ringing.containsKey(TEST_ID)) active.add(TEST_ID);
            boolean changed = ringing.keySet().retainAll(active);
            if (!ringing.isEmpty() && allowed(this)) {
                if (changed) getSystemService(NotificationManager.class).notify(NOTIFICATION_ID, notification());
                AlarmActivity.refreshOpenScreen();
                return true;
            }
        } catch (JSONException badState) {
            Log.w("Nightshift", "Invalid saved alarm rules", badState);
        }
        finishRinging();
        return false;
    }

    private String title() {
        if (ringing.size() > 1) return ringing.size() + " sleep alarms";
        if (!ringing.isEmpty()) {
            try { return new JSONObject(ringing.values().iterator().next()).optString("title", "Sleep alarm"); }
            catch (JSONException ignored) { /* Fall back to the alarm label. */ }
        }
        return "Sleep alarm";
    }

    private Notification notification() {
        Uri occurrence = new Uri.Builder().scheme("nightshift").authority("alarm").appendPath(session).build();
        int flags = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent screen = PendingIntent.getActivity(this, 0, new Intent(this, AlarmActivity.class)
                .setData(occurrence).putExtra("session", session)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP), flags);
        PendingIntent dismiss = PendingIntent.getBroadcast(this, 0, new Intent(this, ReminderReceiver.class)
                .setAction(DISMISS).setData(occurrence).putExtra("session", session), flags);
        Notification.Builder note = new Notification.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_notification).setContentTitle(title()).setContentText("Dismiss to stop the alarm")
                .setCategory(Notification.CATEGORY_ALARM).setOngoing(true).setOnlyAlertOnce(true)
                .setVisibility(Notification.VISIBILITY_PUBLIC).setContentIntent(screen).setFullScreenIntent(screen, true)
                .addAction(new Notification.Action.Builder(null, "Dismiss", dismiss).build());
        if (Build.VERSION.SDK_INT >= 31) note.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        return note.build();
    }

    private void startAudio() {
        focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                .setAudioAttributes(attributes).build();
        getSystemService(AudioManager.class).requestAudioFocus(focus);
        String chosen = Reminders.alarmSoundUri(Reminders.storage(this));
        if (!chosen.isEmpty()) sources.add(Uri.parse(chosen));
        Uri systemAlarm = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        if (systemAlarm != null && !sources.contains(systemAlarm)) sources.add(systemAlarm);
        sources.add(Uri.parse("android.resource://" + getPackageName() + "/" + R.raw.alarm_fallback));
        tryNextSound();
    }

    private void tryNextSound() {
        releasePlayer();
        while (!sources.isEmpty()) {
            Uri uri = sources.removeFirst();
            try {
                MediaPlayer next = new MediaPlayer();
                player = next;
                next.setWakeMode(this, PowerManager.PARTIAL_WAKE_LOCK);
                next.setAudioAttributes(attributes);
                next.setDataSource(this, uri);
                next.setLooping(true);
                next.setOnPreparedListener(prepared -> {
                    if (player != prepared) return;
                    try {
                        if (Reminders.storage(this).getBoolean("alarmRamp", false)) {
                            rampStart = android.os.SystemClock.elapsedRealtime();
                            ramp.run();
                        }
                        prepared.start();
                    }
                    catch (IllegalStateException error) { tryNextSound(); }
                });
                next.setOnErrorListener((failed, what, extra) -> {
                    if (player == failed) tryNextSound();
                    return true;
                });
                next.prepareAsync();
                return;
            } catch (IOException | RuntimeException badSound) {
                Log.w("Nightshift", "Trying next alarm sound", badSound);
                releasePlayer();
            }
        }
        Log.w("Nightshift", "Alarm audio is unavailable");
    }

    private void releasePlayer() {
        MAIN.removeCallbacks(ramp);
        if (player == null) return;
        MediaPlayer old = player;
        player = null;
        old.setOnErrorListener(null);
        old.setOnPreparedListener(null);
        old.release();
    }

    private void stopAudio() {
        MAIN.removeCallbacks(timeout);
        releasePlayer();
        if (focus != null) {
            getSystemService(AudioManager.class).abandonAudioFocusRequest(focus);
            focus = null;
        }
        sources.clear();
    }

    private void finishRinging() {
        ringing.clear();
        if (current == this) current = null;
        stopAudio();
        stopForeground(STOP_FOREGROUND_REMOVE);
        AlarmActivity.refreshOpenScreen();
        stopSelf();
    }

    @Override public void onDestroy() {
        if (current == this) current = null;
        stopAudio();
        AlarmActivity.refreshOpenScreen();
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
