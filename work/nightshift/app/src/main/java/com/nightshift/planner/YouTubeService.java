package com.nightshift.planner;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Manages local storage and background refreshes for tracked YouTube @handles. */
final class YouTubeService {
    private static final ExecutorService WORKER = Executors.newSingleThreadExecutor();
    private static volatile boolean refreshing;
    private static volatile long revision;

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("youtube", Context.MODE_PRIVATE);
    }

    private static JSONArray channels(SharedPreferences p) throws JSONException {
        return new JSONArray(p.getString("channels", "[]"));
    }

    private static JSONObject find(JSONArray rows, String handle) throws JSONException {
        for (int i = 0; i < rows.length(); i++) {
            JSONObject ch = rows.getJSONObject(i);
            if (ch.optString("handle").equalsIgnoreCase(handle)) return ch;
        }
        return null;
    }

    static long version() { return revision; }

    static synchronized String state(Context c) {
        SharedPreferences p = prefs(c);
        try {
            return new JSONObject()
                    .put("channels", channels(p))
                    .put("hasApiKey", !p.getString("apiKey", "").isEmpty())
                    .put("refreshing", refreshing)
                    .put("message", p.getString("message", ""))
                    .toString();
        } catch (Exception bad) {
            return "{\"channels\":[],\"message\":\"Could not load YouTube channels.\"}";
        }
    }

    static synchronized String change(Context c, String op, String value) {
        SharedPreferences p = prefs(c);
        SharedPreferences.Editor edit = p.edit();
        try {
            JSONArray rows = channels(p);
            switch (op) {
                case "add": {
                    String handle = YouTubeData.normalizeHandle(value);
                    if (handle.isEmpty()) return "Enter a valid YouTube @handle (e.g. @horusbtw).";
                    if (find(rows, handle) != null) return "Already tracking " + handle + ".";
                    rows.put(new JSONObject()
                            .put("handle", handle)
                            .put("title", handle)
                            .put("subs", -1)
                            .put("views", -1)
                            .put("videos", -1)
                            .put("snapshots", new JSONArray()));
                    if (!edit.putString("channels", rows.toString()).remove("message").commit()) {
                        return "Could not save channel.";
                    }
                    revision++;
                    fetchAsync(c.getApplicationContext(), handle);
                    return "";
                }
                case "remove": {
                    String handle = YouTubeData.normalizeHandle(value);
                    for (int i = 0; i < rows.length(); i++) {
                        if (rows.getJSONObject(i).optString("handle").equalsIgnoreCase(handle)) {
                            rows.remove(i);
                            break;
                        }
                    }
                    if (!edit.putString("channels", rows.toString()).commit()) return "Could not remove channel.";
                    revision++;
                    return "";
                }
                case "refresh": {
                    String handle = YouTubeData.normalizeHandle(value);
                    if (handle.isEmpty() || find(rows, handle) == null) return "Channel not found.";
                    fetchAsync(c.getApplicationContext(), handle);
                    return "";
                }
                case "refreshAll": {
                    for (int i = 0; i < rows.length(); i++) {
                        fetchAsync(c.getApplicationContext(), rows.getJSONObject(i).optString("handle"));
                    }
                    return "";
                }
                case "setKey": {
                    String key = value == null ? "" : value.trim();
                    if (!key.matches("[!-~]{10,256}")) return "Paste a valid YouTube Data API v3 key.";
                    if (!edit.putString("apiKey", key).remove("message").commit()) return "Could not save API key.";
                    revision++;
                    return "";
                }
                case "clearKey": {
                    if (!edit.remove("apiKey").remove("message").commit()) return "Could not clear API key.";
                    revision++;
                    return "";
                }
                default:
                    return "Unknown action.";
            }
        } catch (Exception bad) {
            return "Could not update YouTube tracker.";
        }
    }

    private static void fetchAsync(Context app, String handle) {
        WORKER.execute(() -> {
            refreshing = true;
            revision++;
            try {
                SharedPreferences p = prefs(app);
                String apiKey = p.getString("apiKey", "");
                JSONObject reading;
                String error = null;
                try {
                    reading = apiKey.isEmpty()
                            ? YouTubeData.fetchPublic(handle)
                            : YouTubeData.fetchWithApiKey(handle, apiKey);
                } catch (YouTubeData.ResponseError ex) {
                    reading = null;
                    if (ex.status == 404) error = "Channel not found for " + handle + ".";
                    else if (ex.status == 429) error = "Rate limit reached. Try again later.";
                    else if (ex.status == 403 && !apiKey.isEmpty()) error = "API key rejected or quota exceeded.";
                    else if (ex.status == 403) error = ex.getMessage();
                    else if (ex.status == 400 && !apiKey.isEmpty()) error = "Invalid YouTube API key or handle.";
                    else error = ex.getMessage();
                } catch (Exception offline) {
                    reading = null;
                    error = "Could not reach YouTube · offline or timeout.";
                }
                synchronized (YouTubeService.class) {
                    JSONArray latest = channels(p);
                    JSONObject current = find(latest, handle);
                    if (current == null) return;
                    if (reading != null) YouTubeData.applyReading(current, reading, System.currentTimeMillis());
                    else current.put("error", error == null ? "Refresh failed." : error);
                    p.edit().putString("channels", latest.toString()).commit();
                }
            } catch (Exception ignored) {
            } finally {
                refreshing = false;
                revision++;
            }
        });
    }
}
