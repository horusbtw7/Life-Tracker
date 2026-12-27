package com.nightshift.planner;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;

final class Reminders {
    private static final String DEFAULT_CHANNEL = "nightshift_reminders";
    static final String BEDTIME_CHANNEL = "nightshift_bedtime";
    private static final String TAG = "Nightshift";
    enum Sound {
        REMINDER("Reminder sound"), ALARM("Wake-up alarm sound");
        final String label;
        private long choice;
        Sound(String label) { this.label = label; }
    }

    static SharedPreferences storage(Context context) {
        return context.getSharedPreferences("planner", Context.MODE_PRIVATE);
    }

    static String channelId(Context context) {
        return storage(context).getString("channel", DEFAULT_CHANNEL);
    }

    static synchronized void makeChannel(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        SleepAlarmService.makeChannel(manager);
        if (manager.getNotificationChannel(BEDTIME_CHANNEL) == null) {
            NotificationChannel bedtime = new NotificationChannel(BEDTIME_CHANNEL, "Bedtime chimes",
                    NotificationManager.IMPORTANCE_DEFAULT);
            bedtime.setDescription("A short chime when a sleep period starts");
            Uri chime = Uri.parse("android.resource://" + context.getPackageName() + "/raw/bedtime_chime");
            bedtime.setSound(chime, new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            manager.createNotificationChannel(bedtime);
        }
        String id = channelId(context);
        String sound = storage(context).getString("soundUri", "");
        if (Build.VERSION.SDK_INT < 29 && !sound.isEmpty()) {
            Uri uri = Uri.parse(sound);
            if ((context.getPackageName() + ".sounds").equals(uri.getAuthority())) {
                context.grantUriPermission("com.android.systemui", uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                context.grantUriPermission("android", uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            }
        }
        if (manager.getNotificationChannel(id) != null) return;
        createChannel(manager, id, sound.isEmpty() ? null : Uri.parse(sound));
    }

    private static void createChannel(NotificationManager manager, String id, Uri sound) {
        NotificationChannel channel = new NotificationChannel(id, "Planner reminders",
                NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("Schedule, task and medicine reminders");
        if (sound != null) {
            channel.setSound(sound, new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
        }
        manager.createNotificationChannel(channel);
    }

    static synchronized long beginSoundChoice(Sound target) { return ++target.choice; }
    static synchronized boolean currentChoice(Sound target, long token) { return target.choice == token; }

    static String alarmSoundUri(SharedPreferences prefs) {
        return prefs.getString("alarmSoundUri", prefs.getString("soundUri", ""));
    }

    static String alarmSoundName(SharedPreferences prefs) {
        if (prefs.contains("alarmSoundName")) return prefs.getString("alarmSoundName", "System alarm default");
        String legacy = prefs.getString("soundUri", "");
        if (legacy.isEmpty()) return "System alarm default";
        if (android.provider.Settings.System.DEFAULT_NOTIFICATION_URI.toString().equals(legacy)) {
            return "System notification default";
        }
        return prefs.getString("soundName", "Previous reminder sound");
    }

    static synchronized boolean changeSound(Context context, Sound target, long token, Uri uri, String name, String hash) {
        if (!currentChoice(target, token)) return false;
        SharedPreferences prefs = storage(context);
        SharedPreferences.Editor edit = prefs.edit();
        if (hash != null) edit.putString("import." + hash, uri.toString());
        if (target == Sound.ALARM) {
            if (!edit.putString("alarmSoundUri", uri.toString()).putString("alarmSoundName", name).commit()) {
                throw new IllegalStateException("Cannot save sleep alarm sound");
            }
            return true;
        }
        // An upgraded install used the reminder sound for alarms. Snapshot that choice
        // before changing reminders for the first time, in the same preference commit.
        if (!prefs.contains("alarmSoundUri")) {
            edit.putString("alarmSoundUri", alarmSoundUri(prefs)).putString("alarmSoundName", alarmSoundName(prefs));
        }
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        String id = "nightshift_sound_" + java.util.UUID.randomUUID();
        createChannel(manager, id, uri);
        edit.putString("channel", id)
                .putString("soundUri", uri.toString()).putString("soundName", name);
        if (!edit.commit()) {
            manager.deleteNotificationChannel(id);
            throw new IllegalStateException("Cannot save sound");
        }
        pruneChannels(context);
        return true;
    }

    static synchronized void pruneChannels(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        java.util.Set<String> active = new java.util.HashSet<>();
        for (android.service.notification.StatusBarNotification item : manager.getActiveNotifications()) {
            active.add(item.getNotification().getChannelId());
        }
        active.add(channelId(context));
        for (NotificationChannel channel : manager.getNotificationChannels()) {
            String id = channel.getId();
            if ((id.equals(DEFAULT_CHANNEL) || id.startsWith("nightshift_sound_")) && !active.contains(id)) {
                manager.deleteNotificationChannel(id);
            }
        }
    }

    static boolean allowed(Context context) {
        return channelAllowed(context, channelId(context));
    }

    static boolean channelAllowed(Context context, String id) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        NotificationChannel channel = manager.getNotificationChannel(id);
        return (Build.VERSION.SDK_INT < 33 || context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED) && manager.areNotificationsEnabled()
                && (channel == null || channel.getImportance() != NotificationManager.IMPORTANCE_NONE);
    }

    static boolean exact(Context context) {
        return Build.VERSION.SDK_INT < 31 || context.getSystemService(AlarmManager.class).canScheduleExactAlarms();
    }

    static synchronized boolean save(Context context, String state, String rules) {
        try {
            new JSONObject(state);
            boolean saved = reconcile(context, state, rules, true);
            if (saved) PlannerWidget.refresh(context);
            return saved;
        } catch (RuntimeException | JSONException error) {
            Log.e(TAG, "Could not save planner", error);
            return false;
        }
    }

    static final String WAKE_CLOCK = "com.nightshift.planner.WAKE_CLOCK";
    static final String REMINDER_CLOCK = "com.nightshift.planner.REMINDER_CLOCK";

    static synchronized void refresh(Context context) { refresh(context, true); }

    static synchronized void refresh(Context context, boolean allowWake) {
        try {
            reconcile(context, null, storage(context).getString("rules", "[]"), allowWake);
        } catch (RuntimeException | JSONException error) {
            Log.e(TAG, "Could not refresh reminders", error);
        }
    }

    private static Schedule schedule(JSONObject rule) throws JSONException {
        String time = rule.getString("time");
        if (rule.has("date")) return new Schedule(time, rule.getString("date"), 0);
        int mask = 0;
        int interval = 0;
        if (rule.has("intervalDays")) {
            interval = rule.getInt("intervalDays");
            if (interval < 1) throw new JSONException("Invalid repeat interval");
        } else {
            JSONArray days = rule.getJSONArray("days");
            for (int i = 0; i < days.length(); i++) {
                int day = days.getInt(i);
                if (day < 0 || day > 6) throw new JSONException("Invalid weekday");
                mask |= 1 << day;
            }
        }
        HashSet<LocalDate> excluded = new HashSet<>();
        JSONArray dates = rule.optJSONArray("excludedDates");
        if (dates != null) {
            for (int i = 0; i < dates.length(); i++) excluded.add(LocalDate.parse(dates.getString(i)));
        }
        return new Schedule(time, "", mask, excluded, interval, rule.optString("startDate"), rule.optString("endDate"));
    }

    private static boolean reconcile(Context context, String state, String rawRules, boolean allowWake) throws JSONException {
        SharedPreferences prefs = storage(context);
        JSONArray rules = new JSONArray(rawRules);
        JSONObject previous = new JSONObject(prefs.getString("occurrences", "{}"));
        JSONObject current = new JSONObject();
        java.util.Map<String,String> editedRules = new java.util.HashMap<>();
        JSONArray previousRules = state == null ? null : new JSONArray(prefs.getString("rules", "[]"));
        List<JSONObject> due = new ArrayList<>();
        ZoneId zone = ZoneId.systemDefault();
        boolean sameZone = zone.getId().equals(prefs.getString("zone", ""));
        long now = System.currentTimeMillis();
        long first = Long.MAX_VALUE;
        long firstAlarm = Long.MAX_VALUE;
        java.util.Set<String> missedAlarms = new HashSet<>();
        boolean convertedBedtime = false;
        for (int i = 0; i < rules.length(); i++) {
            JSONObject rule = rules.getJSONObject(i);
            String id = rule.getString("id");
            // Android can deliver an old pending alarm immediately after an app update,
            // before the editor has opened or saved the new representation.
            if (id.startsWith("bed-") && rule.has("alarm")) {
                rule.remove("alarm");
                convertedBedtime = true;
            }
            if (state != null) editedRules.put(id, rule.toString());
            if (id.isEmpty() || current.has(id)) throw new JSONException("Missing or duplicate reminder ID");
            Schedule schedule = schedule(rule);
            String key = schedule.key();
            JSONObject old = previous.optJSONObject(id);
            boolean matches = old != null && key.equals(old.optString("key"));
            String last = matches ? old.optString("last") : "";
            long saved = matches && sameZone ? old.optLong("next", Schedule.NONE) : Schedule.NONE;
            long next = schedule.pending(saved, now, zone, last);
            boolean deferWake = !allowWake && rule.optBoolean("alarm") && exact(context)
                    && Schedule.shouldRing(next, now);
            if (next != Schedule.NONE && next <= now && !deferWake) {
                due.add(rule);
                if (rule.optBoolean("alarm") && !Schedule.shouldRing(next, now)) missedAlarms.add(id);
                last = Instant.ofEpochMilli(next).atZone(zone).toLocalDate().toString();
                next = schedule.nextAtOrAfter(now + 1, zone, last);
            }
            current.put(id, new JSONObject().put("key", key).put("last", last).put("next", next));
            if (next != Schedule.NONE) {
                if (rule.optBoolean("alarm")) firstAlarm = Math.min(next, firstAlarm);
                else first = Math.min(next, first);
            }
        }
        SharedPreferences.Editor edit = prefs.edit().putString("occurrences", current.toString())
                .putString("zone", zone.getId());
        if (state != null) edit.putString("state", state);
        if (convertedBedtime || state != null) edit.putString("rules", convertedBedtime ? rules.toString() : rawRules);
        if (!edit.commit()) return false;
        if (previousRules != null) {
            SleepAlarmService.checkEditedRules();
            NotificationManager notifications = context.getSystemService(NotificationManager.class);
            for (int i = 0; i < previousRules.length(); i++) {
                JSONObject prior = previousRules.getJSONObject(i);
                String id = prior.getString("id");
                if (!prior.toString().equals(editedRules.get(id))) notifications.cancel(id, 1);
            }
        }
        setNext(context, first, firstAlarm);
        makeChannel(context);
        for (JSONObject rule : due) {
            String id = rule.optString("id");
            String title = rule.optString("title", "Horus 0.1%");
            String body = rule.optString("body", "Your reminder is due.");
            if (id.startsWith("bed-")) {
                showBedtime(context, id, title, body);
                continue;
            }
            if (rule.optBoolean("alarm") && !missedAlarms.contains(id) && exact(context)
                    && SleepAlarmService.allowed(context) && SleepAlarmService.start(context, rule)) continue;
            if (missedAlarms.contains(id)) title = "Missed alarm · " + title;
            if (allowed(context)) show(context, id, title, body);
        }
        return true;
    }

    private static PendingIntent alarmIntent(Context context, int request, String action) {
        return PendingIntent.getBroadcast(context, request, new Intent(context, ReminderReceiver.class).setAction(action),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static void setNext(Context context, long first, long firstAlarm) {
        AlarmManager manager = context.getSystemService(AlarmManager.class);
        PendingIntent precise = alarmIntent(context, 1, REMINDER_CLOCK);
        PendingIntent backup = alarmIntent(context, 2, REMINDER_CLOCK);
        PendingIntent clock = alarmIntent(context, 3, WAKE_CLOCK);
        boolean exactAccess = exact(context);
        long scheduledWake = 0;
        if (firstAlarm != Long.MAX_VALUE && exactAccess) {
            try {
                manager.setAlarmClock(new AlarmManager.AlarmClockInfo(firstAlarm, openPlanner(context)), clock);
                scheduledWake = firstAlarm;
            } catch (SecurityException revokedWhileScheduling) {
                exactAccess = false;
            }
        } else manager.cancel(clock);
        storage(context).edit().putLong("nextWakeAlarm", scheduledWake).apply();
        // A clock delivery also handles ordinary reminders due at the same minute. Give it
        // priority over the inexact backup, which cannot always launch a foreground service.
        boolean sharedClock = exactAccess && first != Long.MAX_VALUE && first == firstAlarm;
        long ordinaryBackup = sharedClock ? Long.MAX_VALUE : first;
        long alarmBackup = firstAlarm == Long.MAX_VALUE || !exactAccess ? firstAlarm : firstAlarm + 60_000L;
        long firstBackup = Math.min(ordinaryBackup, alarmBackup);
        if (firstBackup != Long.MAX_VALUE) manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, firstBackup, backup);
        else manager.cancel(backup);
        if (first == Long.MAX_VALUE || sharedClock) {
            manager.cancel(precise);
            return;
        }
        if (exactAccess) {
            try {
                manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, first, precise);
                return;
            } catch (SecurityException revokedWhileScheduling) {
                Log.i(TAG, "Precise reminders unavailable");
            }
        }
        manager.cancel(precise);
    }

    static PendingIntent openPlanner(Context context) {
        Intent open = new Intent(context, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE
                | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    static void show(Context context, String id, String title, String body) {
        post(context, channelId(context), id, title, body);
    }

    static void showBedtime(Context context, String id, String title, String body) {
        if (channelAllowed(context, BEDTIME_CHANNEL)) post(context, BEDTIME_CHANNEL, id, title, body);
    }

    private static void post(Context context, String channel, String id, String title, String body) {
        Notification note = new Notification.Builder(context, channel)
                .setSmallIcon(R.drawable.ic_notification).setContentTitle(title).setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body)).setContentIntent(openPlanner(context))
                .setCategory(Notification.CATEGORY_REMINDER).setAutoCancel(true).build();
        try {
            context.getSystemService(NotificationManager.class).notify(id, 1, note);
        } catch (SecurityException revokedWhilePosting) {
            Log.i(TAG, "Notification permission unavailable");
        }
    }
}
