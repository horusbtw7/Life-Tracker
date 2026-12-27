package com.nightshift.planner;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.URL;
import java.net.URLEncoder;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.net.ssl.HttpsURLConnection;

/** Network parser and snapshot helper for YouTube @handle tracking. */
final class YouTubeData {
    static final int MAX_SNAPSHOTS = 180;
    private static final int MAX_RESPONSE = 2_500_000;

    static final class ResponseError extends IOException {
        final int status;
        ResponseError(int status, String message) { super(message); this.status = status; }
    }

    static String normalizeHandle(String raw) {
        if (raw == null) return "";
        String input = raw.trim();
        if (input.isEmpty()) return "";
        if (input.matches("^@?[A-Za-z0-9._-]{3,30}$")) {
            return "@" + (input.startsWith("@") ? input.substring(1) : input).toLowerCase(Locale.ROOT);
        }
        try {
            String candidate = input.matches("(?i)^https?://.*") ? input : "https://" + input;
            URL url = new URL(candidate);
            String host = url.getHost().toLowerCase(Locale.ROOT);
            if (!host.equals("youtube.com") && !host.equals("www.youtube.com") && !host.equals("m.youtube.com")) return "";
            if (url.getUserInfo() != null) return "";
            Matcher m = Pattern.compile("^/@([A-Za-z0-9._-]{3,30})(?:/|$)").matcher(url.getPath());
            if (m.find()) return "@" + m.group(1).toLowerCase(Locale.ROOT);
        } catch (Exception ignored) { }
        return "";
    }

    private static String httpGet(String urlString, String accept) throws IOException {
        HttpsURLConnection c = (HttpsURLConnection) new URL(urlString).openConnection();
        c.setConnectTimeout(9000);
        c.setReadTimeout(12000);
        c.setInstanceFollowRedirects(true);
        c.setUseCaches(false);
        c.setRequestProperty("Accept", accept);
        c.setRequestProperty("Accept-Language", "en-US,en;q=0.9");
        try {
            int code = c.getResponseCode();
            if (code != 200) throw new ResponseError(code, "HTTP " + code);
            StringBuilder body = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(c.getInputStream(), "UTF-8"))) {
                char[] buf = new char[4096];
                int n;
                while ((n = reader.read(buf)) != -1) {
                    if (body.length() + n > MAX_RESPONSE) break;
                    body.append(buf, 0, n);
                }
            }
            return body.toString();
        } finally {
            c.disconnect();
        }
    }

    static JSONObject fetchWithApiKey(String handle, String apiKey) throws Exception {
        String clean = handle.startsWith("@") ? handle.substring(1) : handle;
        String url = "https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&forHandle="
                + URLEncoder.encode(clean, "UTF-8") + "&key=" + URLEncoder.encode(apiKey.trim(), "UTF-8");
        String body = httpGet(url, "application/json");
        JSONObject json = new JSONObject(body);
        return parseApiResponse(handle, json);
    }

    static JSONObject parseApiResponse(String handle, JSONObject json) throws JSONException, ResponseError {
        JSONArray items = json.optJSONArray("items");
        if (items == null || items.length() == 0) throw new ResponseError(404, "Channel not found for " + handle);
        JSONObject item = items.getJSONObject(0);
        JSONObject snippet = item.optJSONObject("snippet");
        JSONObject stats = item.optJSONObject("statistics");
        String title = snippet == null ? handle : snippet.optString("title", handle).trim();
        boolean hiddenSubs = stats != null && stats.optBoolean("hiddenSubscriberCount", false);
        long subs = (!hiddenSubs && stats != null && stats.has("subscriberCount")) ? parseLong(stats.optString("subscriberCount")) : -1;
        long views = (stats != null && stats.has("viewCount")) ? parseLong(stats.optString("viewCount")) : -1;
        long videos = (stats != null && stats.has("videoCount")) ? parseLong(stats.optString("videoCount")) : -1;
        return new JSONObject()
                .put("channelId", item.optString("id", ""))
                .put("title", title.isEmpty() ? handle : title)
                .put("handle", normalizeHandle(snippet != null ? snippet.optString("customUrl", handle) : handle))
                .put("subs", subs)
                .put("subsDisplay", "")
                .put("views", views)
                .put("videos", videos)
                .put("source", "api");
    }

    static JSONObject fetchPublic(String handle) throws Exception {
        String clean = handle.startsWith("@") ? handle.substring(1) : handle;
        String url = "https://www.youtube.com/@" + URLEncoder.encode(clean, "UTF-8");
        String html = httpGet(url, "text/html,application/xhtml+xml");
        return parsePublicHtml(handle, html);
    }

    static JSONObject parsePublicHtml(String handle, String html) throws JSONException, ResponseError {
        if (html == null || html.isEmpty()) throw new ResponseError(502, "Empty response from YouTube.");
        // Do not attempt to bypass consent or anti-bot gates.
        if (html.contains("consent.youtube.com") || html.contains("g-recaptcha") || html.contains("unusual traffic")) {
            throw new ResponseError(403, "YouTube requested verification. Add a YouTube Data API v3 key for reliable live stats.");
        }
        String title = firstMatch(html, "\"channelMetadataRenderer\"\\s*:\\s*\\{\\s*\"title\"\\s*:\\s*\"([^\"]{1,160})\"");
        if (title.isEmpty()) title = firstMatch(html, "<meta\\s+property=\"og:title\"\\s+content=\"([^\"]{1,160})\"");
        if (title.isEmpty()) title = handle;
        title = unescapeBasic(title);

        String channelId = firstMatch(html, "\"channelId\"\\s*:\\s*\"(UC[A-Za-z0-9_-]{20,26})\"");
        if (channelId.isEmpty()) channelId = firstMatch(html, "\"externalId\"\\s*:\\s*\"(UC[A-Za-z0-9_-]{20,26})\"");

        String subsText = firstMatch(html, "([0-9][0-9.,]*\\s*[KMBkmb]?)\\s+subscribers");
        if (subsText.isEmpty()) subsText = firstMatch(html, "\"subscriberCountText\"\\s*:\\s*\\{[^}]*?\"simpleText\"\\s*:\\s*\"([0-9][0-9.,]*\\s*[KMBkmb]?)\\s+subscriber");
        long subs = parseCompact(subsText);

        String viewsText = firstMatch(html, "\"viewCountText\"\\s*:\\s*\"([0-9,]+)\\s+views?\"");
        if (viewsText.isEmpty()) viewsText = firstMatch(html, "([0-9,]+)\\s+views");
        long views = parseLong(viewsText);

        String videosText = firstMatch(html, "([0-9][0-9.,]*\\s*[KMBkmb]?)\\s+videos?");
        long videos = parseCompact(videosText);

        if (subs < 0 && views < 0 && videos < 0 && channelId.isEmpty()) {
            throw new ResponseError(404, "Could not read public stats for " + handle + ". Add a YouTube Data API v3 key.");
        }
        return new JSONObject()
                .put("channelId", channelId)
                .put("title", title)
                .put("handle", handle)
                .put("subs", subs)
                .put("subsDisplay", subsText.trim())
                .put("views", views)
                .put("videos", videos)
                .put("source", "public");
    }

    static long parseLong(String raw) {
        if (raw == null) return -1;
        String digits = raw.replaceAll("[^0-9]", "");
        if (digits.isEmpty()) return -1;
        try { return Long.parseLong(digits); } catch (NumberFormatException ignored) { return -1; }
    }

    static long parseCompact(String raw) {
        if (raw == null) return -1;
        String s = raw.trim().replace(",", "");
        Matcher m = Pattern.compile("^([0-9]+(?:\\.[0-9]+)?)\\s*([KMBkmb]?)$").matcher(s);
        if (!m.matches()) return -1;
        double base = Double.parseDouble(m.group(1));
        String suffix = m.group(2).toUpperCase(Locale.ROOT);
        double mult = suffix.equals("K") ? 1_000 : suffix.equals("M") ? 1_000_000 : suffix.equals("B") ? 1_000_000_000 : 1;
        return Math.round(base * mult);
    }

    private static String firstMatch(String text, String regex) {
        Matcher m = Pattern.compile(regex).matcher(text);
        return m.find() ? m.group(1) : "";
    }

    private static String unescapeBasic(String s) {
        return s.replace("\\u0026", "&").replace("\\\"", "\"").replace("&amp;", "&").replace("&quot;", "\"").replace("&#39;", "'").trim();
    }

    static void applyReading(JSONObject channel, JSONObject reading, long now) throws JSONException {
        String h = reading.optString("handle", "");
        if (!h.isEmpty()) channel.put("handle", h);
        channel.put("channelId", reading.optString("channelId", channel.optString("channelId", "")));
        channel.put("title", reading.optString("title", channel.optString("title", channel.optString("handle"))));
        long subs = reading.optLong("subs", -1);
        long views = reading.optLong("views", -1);
        long videos = reading.optLong("videos", -1);
        String subsDisplay = reading.optString("subsDisplay", "");
        String source = reading.optString("source", "public");

        if (subs >= 0) channel.put("subs", subs);
        channel.put("subsDisplay", subsDisplay);
        if (views >= 0) channel.put("views", views);
        if (videos >= 0) channel.put("videos", videos);
        channel.put("source", source);
        channel.put("checked", now);
        channel.remove("error");

        JSONArray snaps = channel.optJSONArray("snapshots");
        if (snaps == null) snaps = new JSONArray();
        JSONObject entry = new JSONObject()
                .put("t", now)
                .put("subs", subs >= 0 ? subs : channel.optLong("subs", -1))
                .put("views", views >= 0 ? views : channel.optLong("views", -1))
                .put("videos", videos >= 0 ? videos : channel.optLong("videos", -1))
                .put("source", source);
        if (snaps.length() > 0) {
            JSONObject last = snaps.getJSONObject(snaps.length() - 1);
            boolean sameVals = last.optLong("subs", -1) == entry.optLong("subs", -1)
                    && last.optLong("views", -1) == entry.optLong("views", -1)
                    && last.optLong("videos", -1) == entry.optLong("videos", -1);
            if (sameVals && now - last.optLong("t", 0) < 60_000L) {
                snaps.put(snaps.length() - 1, entry);
            } else {
                snaps.put(entry);
            }
        } else {
            snaps.put(entry);
        }
        while (snaps.length() > MAX_SNAPSHOTS) snaps.remove(0);
        channel.put("snapshots", snaps);
    }
}
