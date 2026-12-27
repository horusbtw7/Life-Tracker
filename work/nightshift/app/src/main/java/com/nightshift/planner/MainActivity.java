package com.nightshift.planner;

import android.Manifest;
import android.app.Activity;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.media.Ringtone;
import android.media.AudioManager;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String INDEX = "file:///android_asset/index.html";
    private static final int POST = 101, TONE = 102, SONG = 103, ALARM_TONE = 104, ALARM_SONG = 105;
    private static final int BACKGROUND_PICTURE = 106, SLEEP_PICTURE = 107, ALARM_PICTURE = 108;
    private static final java.util.concurrent.ExecutorService images = java.util.concurrent.Executors.newSingleThreadExecutor();
    private WebView web;
    private boolean pendingTest;
    private boolean pageReady;
    private String draftSlot;
    private byte[] draftBytes;
    private long draftGeneration;


    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        pendingTest = saved != null && saved.getBoolean("pendingTest");
        int paper = Appearance.applyBars(this, Appearance.isNight(this));
        Reminders.makeChannel(this);
        FaceitService.channels(this);
        web = new WebView(this);
        web.setBackgroundColor(paper);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView view, String url) {
                if (INDEX.equals(url)) {
                    pageReady = true;
                    openPlannerIntent();
                    announceDraft();
                }
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !INDEX.equals(request.getUrl().toString());
            }
        });
        web.setWebChromeClient(new WebChromeClient());
        web.addJavascriptInterface(new PhoneBridge(), "Phone");
        setContentView(web);
        web.loadUrl(INDEX);
    }

    @Override protected void onNewIntent(Intent intent){
        super.onNewIntent(intent);
        setIntent(intent);
        openPlannerIntent();
    }
    private void openPlannerIntent(){
        if(pageReady && "com.nightshift.planner.WIDGET".equals(getIntent().getAction())){
            Intent intent=getIntent();
            intent.setAction(null);
            String section=intent.getStringExtra("section");
            String record=intent.getStringExtra("record");
            String day=intent.getStringExtra("day");
            web.evaluateJavascript("window.openWidget && window.openWidget("+JSONObject.quote(section)+","
                    +JSONObject.quote(record)+","+JSONObject.quote(day)+")",null);
        }
        if(pageReady && "com.nightshift.planner.CS2".equals(getIntent().getAction())){
            getIntent().setAction(null);
            web.evaluateJavascript("window.openTracker && window.openTracker()",null);
        }
    }
    public final class PhoneBridge {
        @JavascriptInterface public String widgetList(){return WidgetConfiguration.list(MainActivity.this);}
        @JavascriptInterface public void editWidget(int id){
            runOnUiThread(()->startActivity(new Intent(MainActivity.this,WidgetConfiguration.class)
                .putExtra(android.appwidget.AppWidgetManager.EXTRA_APPWIDGET_ID,id)));
        }
        @JavascriptInterface public void barColor(String rgb){
            if(!rgb.matches("rgb[(][0-9]+, [0-9]+, [0-9]+[)]"))return;
            String[] parts=rgb.substring(4,rgb.length()-1).split(", ");
            int color=Color.rgb(Integer.parseInt(parts[0]),Integer.parseInt(parts[1]),Integer.parseInt(parts[2]));
            runOnUiThread(()->{getWindow().setStatusBarColor(color);getWindow().setNavigationBarColor(color);});
        }
        @JavascriptInterface public String csState(){return FaceitService.state(MainActivity.this);}
        @JavascriptInterface public long csVersion(){return FaceitService.version();}
        @JavascriptInterface public String csChange(String op,String value){
            return FaceitService.change(MainActivity.this,op,value);
        }
        @JavascriptInterface public String ytState(){return YouTubeService.state(MainActivity.this);}
        @JavascriptInterface public long ytVersion(){return YouTubeService.version();}
        @JavascriptInterface public String ytChange(String op,String value){
            return YouTubeService.change(MainActivity.this,op,value);
        }
        @JavascriptInterface public void ytLink(String handle){
            String normalized=YouTubeData.normalizeHandle(handle);
            if(normalized.isEmpty())return;
            String url="https://www.youtube.com/"+normalized;
            runOnUiThread(()->{
                try{startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(url)));}
                catch(ActivityNotFoundException e){message("No browser available.");}
            });
        }
        @JavascriptInterface public void csPermission(){
            runOnUiThread(()->askToNotify(FaceitService.ALERT));
        }
        @JavascriptInterface public void faceitLink(String kind,String id){
            String url;
            if("studio".equals(kind))url="https://developers.faceit.com/";
            else if("profile".equals(kind)&&id.matches("[a-zA-Z0-9_-]{1,32}"))url="https://www.faceit.com/en/players/"+id+"/cs2/history";
            else if("match".equals(kind)&&id.matches("[a-zA-Z0-9_-]{1,80}"))url="https://www.faceit.com/en/cs2/room/"+id;
            else return;
            runOnUiThread(()->{
                try{startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(url)));}
                catch(ActivityNotFoundException e){message("No browser available.");}
            });
        }

        @JavascriptInterface public boolean isNightTheme() {
            return Appearance.isNight(MainActivity.this);
        }
        @JavascriptInterface public boolean setNightTheme(boolean night) {
            boolean saved = Reminders.storage(MainActivity.this).edit().putBoolean("nightTheme", night).commit();
            runOnUiThread(() -> {
                int background = Appearance.applyBars(MainActivity.this, night);
                if (web != null) web.setBackgroundColor(background);
            });
            return saved;
        }
        @JavascriptInterface public String picture(String slot) { return PlannerPictures.read(MainActivity.this, slot, false); }
        @JavascriptInterface public String originalPicture(String slot) { return PlannerPictures.read(MainActivity.this, slot, true); }
        @JavascriptInterface public String pictureFrame(String slot) { return PlannerPictures.frame(MainActivity.this, slot); }
        @JavascriptInterface public String draftPicture(String slot) {
            synchronized (MainActivity.this) {
                return slot != null && slot.equals(draftSlot) ? PlannerPictures.dataUrl(draftBytes) : "";
            }
        }
        @JavascriptInterface public void cancelPicture(String slot) { discardDraft(slot); }
        @JavascriptInterface public void choosePicture(String slot) {
            if (PlannerPictures.valid(slot)) runOnUiThread(() -> openGallery(slot));
        }
        @JavascriptInterface public boolean applyPicture(String slot, String jpegUrl, String frame) {
            synchronized (MainActivity.this) {
                byte[] draft = slot != null && slot.equals(draftSlot) ? draftBytes : null;
                if (!PlannerPictures.apply(MainActivity.this,slot,draft,jpegUrl,frame)) return false;
                discardDraft(slot);
            }
            runOnUiThread(() -> pictureChanged(slot));
            return true;
        }
        @JavascriptInterface public void clearPicture(String slot) {
            if (!PlannerPictures.valid(slot)) return;
            discardDraft(slot);
            PlannerPictures.clear(MainActivity.this,slot);
            runOnUiThread(() -> pictureChanged(slot));
        }
        @JavascriptInterface public boolean clock12() { return Reminders.storage(MainActivity.this).getBoolean("clock12",false); }
        @JavascriptInterface public boolean setClock12(boolean value) {
            boolean ok = Reminders.storage(MainActivity.this).edit().putBoolean("clock12",value).commit();
            if (ok) PlannerWidget.refresh(MainActivity.this);
            return ok;
        }
        @JavascriptInterface public boolean setAlarmRamp(boolean value) {
            return Reminders.storage(MainActivity.this).edit().putBoolean("alarmRamp",value).commit();
        }
        @JavascriptInterface public void chooseTime(String token, int hour, int minute, boolean optional) {
            if (!token.matches("[0-9]+") || hour < 0 || hour > 23 || minute < 0 || minute > 59) return;
            runOnUiThread(() -> {
                android.app.TimePickerDialog dialog = new android.app.TimePickerDialog(MainActivity.this,
                        (view,h,m) -> returnTime(token,String.format(java.util.Locale.ROOT,"%02d:%02d",h,m)),
                        hour,minute,!clock12());
                if (optional) dialog.setButton(android.content.DialogInterface.BUTTON_NEUTRAL, "Clear",
                        (android.content.DialogInterface.OnClickListener) (ignored,which) -> returnTime(token,""));
                dialog.show();
            });
        }
        @JavascriptInterface public String read() {
            return Reminders.storage(MainActivity.this).getString("state", "");
        }
        @JavascriptInterface public boolean save(String state, String rules) {
            return Reminders.save(MainActivity.this, state, rules);
        }
        @JavascriptInterface public String status() {
            String sound = Reminders.storage(MainActivity.this).getString("soundName", "System default");
            AudioManager audio = getSystemService(AudioManager.class);
            return "{\"allowed\":" + Reminders.allowed(MainActivity.this) + ",\"exact\":"
                    + Reminders.exact(MainActivity.this) + ",\"bedtimeAllowed\":"
                    + Reminders.channelAllowed(MainActivity.this, Reminders.BEDTIME_CHANNEL) + ",\"alarmAllowed\":" + SleepAlarmService.allowed(MainActivity.this)
                    + ",\"nextWakeAlarm\":" + Reminders.storage(MainActivity.this).getLong("nextWakeAlarm", 0)
                    + ",\"notifVolume\":" + audio.getStreamVolume(AudioManager.STREAM_NOTIFICATION)
                    + ",\"notifVolumeMax\":" + audio.getStreamMaxVolume(AudioManager.STREAM_NOTIFICATION)
                    + ",\"alarmVolume\":" + audio.getStreamVolume(AudioManager.STREAM_ALARM)
                    + ",\"alarmVolumeMin\":" + (Build.VERSION.SDK_INT >= 28 ? audio.getStreamMinVolume(AudioManager.STREAM_ALARM) : 0)
                    + ",\"alarmVolumeMax\":" + audio.getStreamMaxVolume(AudioManager.STREAM_ALARM)
                    + ",\"alarmRamp\":" + Reminders.storage(MainActivity.this).getBoolean("alarmRamp",false)
                    + ",\"volumeFixed\":" + audio.isVolumeFixed() + ",\"soundName\":" + JSONObject.quote(sound)
                    + ",\"alarmSoundName\":" + JSONObject.quote(Reminders.alarmSoundName(Reminders.storage(MainActivity.this))) + "}";
        }
        @JavascriptInterface public int setNotificationVolume(int requested) {
            return setVolume(AudioManager.STREAM_NOTIFICATION, requested);
        }
        @JavascriptInterface public int setAlarmVolume(int requested) {
            return setVolume(AudioManager.STREAM_ALARM, requested);
        }
        private int setVolume(int stream, int requested) {
            AudioManager audio = getSystemService(AudioManager.class);
            String label = stream == AudioManager.STREAM_ALARM ? "alarm" : "notification";
            if (audio.isVolumeFixed()) {
                runOnUiThread(() -> message("This phone has fixed " + label + " volume."));
                return -1;
            }
            try {
                int min = Build.VERSION.SDK_INT >= 28 ? audio.getStreamMinVolume(stream) : 0;
                int target = Math.max(min, Math.min(requested, audio.getStreamMaxVolume(stream)));
                audio.setStreamVolume(stream, target, 0);
                int actual = audio.getStreamVolume(stream);
                if (actual != target) runOnUiThread(() -> message("Android kept " + label + " volume at " + actual
                        + ". Check your phone’s Sound settings."));
                return actual;
            } catch (SecurityException blocked) {
                runOnUiThread(() -> message("Android blocked this change. Check your phone’s Sound settings."));
            } catch (RuntimeException unavailable) {
                runOnUiThread(() -> message("Couldn’t change " + label + " volume. Open the phone’s Sound settings."));
            }
            return -1;
        }
        @JavascriptInterface public void requestNotifications() {
            runOnUiThread(() -> askToNotify(Reminders.channelId(MainActivity.this)));
        }
        @JavascriptInterface public void requestAlarmNotifications() {
            runOnUiThread(() -> askToNotify(SleepAlarmService.CHANNEL));
        }
        @JavascriptInterface public void testWakeAlarm() {
            runOnUiThread(() -> {
                if (!SleepAlarmService.allowed(MainActivity.this)) {
                    askToNotify(SleepAlarmService.CHANNEL);
                    return;
                }
                AudioManager audio = getSystemService(AudioManager.class);
                if (audio.getStreamVolume(AudioManager.STREAM_ALARM) == 0) {
                    message("Raise the alarm volume before testing.");
                    return;
                }
                message(SleepAlarmService.scheduleTest(MainActivity.this)
                        ? "Test alarm in 20 seconds. You can lock your phone now."
                        : "Allow precise timing to schedule the test alarm.");
            });
        }
        @JavascriptInterface public int alarmBlur() {
            return Build.VERSION.SDK_INT < 31 ? -1 : Reminders.storage(MainActivity.this).getInt("alarmBlur", 0);
        }
        @JavascriptInterface public boolean setAlarmBlur(int radius) {
            return Build.VERSION.SDK_INT >= 31 && Reminders.storage(MainActivity.this).edit()
                    .putInt("alarmBlur", Math.max(0, Math.min(30, radius))).commit();
        }
        @JavascriptInterface public void requestExact() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= 31 && !Reminders.exact(MainActivity.this)) {
                    launchSettings(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                            Uri.parse("package:" + getPackageName())));
                } else refreshUI();
            });
        }
        @JavascriptInterface public void testNotification() {
            runOnUiThread(() -> {
                pendingTest = true;
                if (Reminders.allowed(MainActivity.this)) sendPendingTest();
                else askToNotify();
            });
        }
        @JavascriptInterface public void pickTone() { runOnUiThread(() -> MainActivity.this.pickTone(Reminders.Sound.REMINDER)); }
        @JavascriptInterface public void testBedtimeChime() {
            runOnUiThread(() -> Reminders.showBedtime(MainActivity.this, "test-bedtime", "Bedtime chime", "This is your bedtime reminder sound."));
        }
        @JavascriptInterface public void requestBedtimeNotifications() {
            runOnUiThread(() -> {
                if (!getSystemService(NotificationManager.class).areNotificationsEnabled()) {
                    askToNotify();
                } else if (!Reminders.channelAllowed(MainActivity.this, Reminders.BEDTIME_CHANNEL)) {
                    launchSettings(new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                            .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName())
                            .putExtra(Settings.EXTRA_CHANNEL_ID, Reminders.BEDTIME_CHANNEL));
                } else refreshUI();
            });
        }
        @JavascriptInterface public void pickSong() { runOnUiThread(() -> MainActivity.this.pickSong(SONG)); }
        @JavascriptInterface public void pickAlarmTone() { runOnUiThread(() -> MainActivity.this.pickTone(Reminders.Sound.ALARM)); }
        @JavascriptInterface public void pickAlarmSong() { runOnUiThread(() -> MainActivity.this.pickSong(ALARM_SONG)); }
    }

    private synchronized void discardDraft(String slot) {
        if (slot != null && slot.equals(draftSlot)) {
            draftSlot = null;
            draftBytes = null;
            draftGeneration++;
        }
    }

    private synchronized void announceDraft() {
        if (pageReady && web != null && draftBytes != null)
            web.evaluateJavascript("window.onPictureDraft && window.onPictureDraft(" + JSONObject.quote(draftSlot) + ")",null);
    }

    private void openGallery(String slot) {
        int request = "sleep".equals(slot) ? SLEEP_PICTURE : "alarm".equals(slot) ? ALARM_PICTURE : BACKGROUND_PICTURE;
        if (Build.VERSION.SDK_INT >= 33) {
            Intent photoPicker = new Intent(android.provider.MediaStore.ACTION_PICK_IMAGES).setType("image/*");
            try { startActivityForResult(photoPicker,request); return; }
            catch (ActivityNotFoundException ignored) { /* Try the installed gallery. */ }
        }
        Intent gallery = new Intent(Intent.ACTION_PICK).setDataAndType(
                android.provider.MediaStore.Images.Media.EXTERNAL_CONTENT_URI, "image/*")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try { startActivityForResult(gallery,request); }
        catch (ActivityNotFoundException missing) { message("The photo gallery is unavailable."); }
    }

    private void pickTone(Reminders.Sound target) {
        boolean alarm = target == Reminders.Sound.ALARM;
        Uri system = alarm ? Settings.System.DEFAULT_ALARM_ALERT_URI : Settings.System.DEFAULT_NOTIFICATION_URI;
        Uri existing;
        if (alarm) {
            String chosen = Reminders.alarmSoundUri(Reminders.storage(this));
            existing = chosen.isEmpty() ? system : Uri.parse(chosen);
        } else {
            NotificationChannel channel = getSystemService(NotificationManager.class)
                    .getNotificationChannel(Reminders.channelId(this));
            existing = channel != null ? channel.getSound() : system;
        }
        Intent pick = new Intent(RingtoneManager.ACTION_RINGTONE_PICKER)
                .putExtra(RingtoneManager.EXTRA_RINGTONE_TYPE, alarm ? RingtoneManager.TYPE_ALARM : RingtoneManager.TYPE_NOTIFICATION)
                .putExtra(RingtoneManager.EXTRA_RINGTONE_TITLE, target.label)
                .putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_DEFAULT, true)
                .putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_SILENT, false)
                .putExtra(RingtoneManager.EXTRA_RINGTONE_DEFAULT_URI, system)
                .putExtra(RingtoneManager.EXTRA_RINGTONE_EXISTING_URI, existing);
        try { startActivityForResult(pick, alarm ? ALARM_TONE : TONE); }
        catch (ActivityNotFoundException error) { message("The system sound picker is unavailable."); }
    }

    private void pickSong(int request) {
        Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType("audio/*").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try { startActivityForResult(pick, request); }
        catch (ActivityNotFoundException error) { message("The audio file picker is unavailable."); }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (result != RESULT_OK || data == null) { refreshUI(); return; }
        if (request == BACKGROUND_PICTURE || request == SLEEP_PICTURE || request == ALARM_PICTURE) {
            String slot = request == SLEEP_PICTURE ? "sleep" : request == ALARM_PICTURE ? "alarm" : "background";
            Uri uri = data.getData();
            if (uri == null || !"content".equals(uri.getScheme())) {
                message("Choose a picture from your gallery.");
                return;
            }
            final long generation;
            synchronized (this) {
                draftSlot = slot;
                draftBytes = null;
                generation = ++draftGeneration;
            }
            images.execute(() -> {
                try {
                    byte[] source = PlannerPictures.importPhoto(getApplicationContext(),uri);
                    runOnUiThread(() -> {
                        synchronized (MainActivity.this) {
                            if (generation != draftGeneration || web == null) return;
                            draftBytes = source;
                            announceDraft();
                        }
                    });
                } catch (Exception failed) {
                    runOnUiThread(() -> {
                        synchronized (MainActivity.this) {
                            if (generation != draftGeneration) return;
                            discardDraft(slot);
                        }
                        message("Couldn’t import that picture. Choose another image.");
                    });
                }
            });
            return;
        }
        Reminders.Sound target = request == ALARM_TONE || request == ALARM_SONG
                ? Reminders.Sound.ALARM : Reminders.Sound.REMINDER;
        if (request == TONE || request == ALARM_TONE) {
            Uri uri = data.getParcelableExtra(RingtoneManager.EXTRA_RINGTONE_PICKED_URI);
            if (uri == null) { refreshUI(); return; }
            long token = Reminders.beginSoundChoice(target);
            try {
                Ringtone tone = RingtoneManager.getRingtone(this, uri);
                String name = tone != null ? tone.getTitle(this) : "System tone";
                if (RingtoneManager.isDefault(uri)) name = target == Reminders.Sound.ALARM ? "System alarm default" : "System default";
                if (Reminders.changeSound(this, target, token, uri, name, null)) message(target.label + " set to " + name + ".");
            } catch (RuntimeException error) { message("Couldn’t set that sound. Choose another tone."); }
        }
        if ((request == SONG || request == ALARM_SONG) && data.getData() != null) {
            Uri selected = data.getData();
            long token = Reminders.beginSoundChoice(target);
            message(target == Reminders.Sound.ALARM ? "Importing your sleep alarm sound…" : "Importing your reminder sound…");
            new Thread(() -> {
                try {
                    String name = SongImport.fromDocument(getApplicationContext(), selected, target, token);
                    runOnUiThread(() -> {
                        if (name != null && Reminders.currentChoice(target, token)) message(target.label + " set to " + name + ".");
                    });
                } catch (Exception error) {
                    android.util.Log.w("Nightshift", "Audio import failed", error);
                    runOnUiThread(() -> {
                        if (Reminders.currentChoice(target, token)) message("Couldn’t import that song. Choose a playable audio file.");
                    });
                }
            }, "nightshift-audio-import").start();
        }
    }

    private void askToNotify() { askToNotify(Reminders.channelId(this)); }

    private void askToNotify(String id) {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            boolean asked = Reminders.storage(this).getBoolean("asked", false);
            if (!asked || shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)) {
                Reminders.storage(this).edit().putBoolean("asked", true).apply();
                requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, POST);
                return;
            }
        }
        NotificationManager manager = getSystemService(NotificationManager.class);
        NotificationChannel channel = manager.getNotificationChannel(id);
        if (manager.areNotificationsEnabled() && channel != null
                && channel.getImportance() == NotificationManager.IMPORTANCE_NONE) {
            launchSettings(new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName())
                    .putExtra(Settings.EXTRA_CHANNEL_ID, channel.getId()));
        } else if (!Reminders.channelAllowed(this, id)) {
            launchSettings(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
        } else refreshUI();
    }

    private void launchSettings(Intent intent) {
        try { startActivity(intent); }
        catch (ActivityNotFoundException absent) {
            try { startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:" + getPackageName()))); }
            catch (ActivityNotFoundException missing) { message("Open Horus 0.1% in your phone’s app settings."); }
        }
    }

    private void sendPendingTest() {
        if (pendingTest && Reminders.allowed(this)) {
            pendingTest = false;
            Reminders.show(this, "nightshift.test", "Horus 0.1% test reminder", "Your planner reminders are on.");
        }
    }

    private void returnTime(String token,String time) {
        if (web != null) web.evaluateJavascript("window.onPlannerTime && window.onPlannerTime("
                + JSONObject.quote(token) + "," + JSONObject.quote(time) + ")",null);
    }

    private void pictureChanged(String slot) {
        if (web != null) web.evaluateJavascript("window.onPlannerPicture && window.onPlannerPicture("
                + JSONObject.quote(slot) + ")",null);
    }

    private void refreshUI() {
        if (web != null) web.evaluateJavascript("if(window.onPhoneResume)window.onPhoneResume()", null);
    }

    private void message(String text) {
        if (web == null) return;
        web.evaluateJavascript("typeof window.onPhoneMessage === 'function' && "
                + "(window.onPhoneMessage(" + JSONObject.quote(text) + "),true)", handled -> {
                    if (!"true".equals(handled) && !isFinishing()) Toast.makeText(this, text, Toast.LENGTH_LONG).show();
                });
        refreshUI();
    }

    @Override protected void onResume() {
        super.onResume();
        FaceitService.sync(this);
        Reminders.refresh(this);
        Reminders.pruneChannels(this);
        sendPendingTest();
        refreshUI();
    }

    @Override public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request, permissions, results);
        if (request == POST) {
            sendPendingTest();
            if (!Reminders.allowed(this)) pendingTest = false;
            refreshUI();
        }
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        state.putBoolean("pendingTest", pendingTest);
    }

    @Override public void onBackPressed() {
        web.evaluateJavascript("typeof window.handleBack === 'function' && !!window.handleBack()", handled -> {
            if (!"true".equals(handled) && !isFinishing()) super.onBackPressed();
        });
    }

    @Override protected void onDestroy() {
        if (web != null) {
            web.removeJavascriptInterface("Phone");
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
