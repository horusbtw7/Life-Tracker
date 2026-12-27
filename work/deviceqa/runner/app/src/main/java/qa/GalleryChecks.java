package qa;

import android.app.Activity;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.service.notification.StatusBarNotification;
import java.io.File;
import java.io.FileOutputStream;

final class GalleryChecks {
    private final PlannerChecks runner;
    private final Activity activity;
    GalleryChecks(PlannerChecks runner, Activity activity) {
        this.runner = runner;
        this.activity = activity;
    }
    private String js(String script) throws Exception {
        return runner.evaluate(activity, script);
    }
    private void waitJs(String expression, String description) throws Exception {
        for (int i=0;i<100;i++) {
            if ("true".equals(js(expression))) return;
            Thread.sleep(300);
        }
        throw new IllegalStateException(description);
    }
    String gallery() throws Exception {
        js("document.querySelector('#settings').click()");
        for(String slot:new String[]{"background","sleep","alarm"}) {
            js("window.beforePicture=Phone.picture('"+slot+"');document.querySelector('[data-picture-choose="+slot+"]').click()");
            waitJs("!!document.querySelector('#picture-apply')", "Editor did not open for "+slot);
            if (!"true".equals(js("window.beforePicture===Phone.picture('"+slot+"')"))) throw new IllegalStateException("Applied before confirmation");
            js("var zoom=document.querySelector('#picture-zoom');zoom.value=1.5;zoom.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#picture-apply').click()");
            waitJs("!document.querySelector('#picture-apply') && Phone.picture('"+slot+"').startsWith('data:image/jpeg;base64,') && Phone.pictureFrame('"+slot+"')!=='{}'","Failed to save "+slot);
            js("window.savedCrop=Phone.picture('"+slot+"');document.querySelector('[data-picture-edit="+slot+"]').click()");
            waitJs("!!document.querySelector('#picture-cancel')", "Saved framing did not open");
            js("var angle=document.querySelector('#picture-rotation');angle.value=35;angle.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#picture-cancel').click()");
            waitJs("!document.querySelector('#picture-cancel') && window.savedCrop===Phone.picture('"+slot+"')","Cancel changed a saved crop");
        }
        return "PASS actual Android gallery opened all three framing destinations and stored confirmed crops";
    }

    String alarm() throws Exception {
        Context context=activity;
        android.content.SharedPreferences prefs=context.getSharedPreferences("planner",0);
        String rules=prefs.getString("rules","[]");
        String rule="{\"id\":\"wake-preview-qa\",\"title\":\"Wake up\",\"time\":\"07:00\",\"days\":[0,1,2,3,4,5,6],\"alarm\":true}";
        try {
            prefs.edit().putString("rules","["+rule+"]").commit();
            Intent ring=new Intent().setClassName(context,"com.nightshift.planner.SleepAlarmService").putExtra("rule",rule);
            context.startForegroundService(ring);
            NotificationManager nm=context.getSystemService(NotificationManager.class);
            boolean opened=false;
            for(int i=0;i<40 && !opened;i++){
                Thread.sleep(200);
                for(StatusBarNotification n:nm.getActiveNotifications()) if(n.getId()==3158){
                    n.getNotification().contentIntent.send();
                    opened=true;break;
                }
            }
            if(!opened)throw new IllegalStateException("No ringing notification");
            boolean visible=false;
            for(int i=0;i<30 && !visible;i++){
                Thread.sleep(200);
                android.view.accessibility.AccessibilityNodeInfo node=runner.getUiAutomation().getRootInActiveWindow();
                visible=node!=null&&!node.findAccessibilityNodeInfosByText("Dismiss alarm").isEmpty();
            }
            if(!visible)throw new IllegalStateException("Alarm dismissal button missing");
            Thread.sleep(400);
            Bitmap screenshot=runner.getUiAutomation().takeScreenshot();
            File path=new File(context.getExternalFilesDir(null),"ringing-screen.png");
            try(FileOutputStream file=new FileOutputStream(path)){screenshot.compress(Bitmap.CompressFormat.PNG,100,file);}
            screenshot.recycle();
            if(!runner.click("Dismiss alarm"))throw new IllegalStateException("Could not dismiss ringing screen");
            Thread.sleep(600);
            for(StatusBarNotification n:nm.getActiveNotifications())if(n.getId()==3158)throw new IllegalStateException("Ringing notification still active");
            return "PASS real ringing service and full-screen clock, dismissal stopped the alarm";
        } finally {prefs.edit().putString("rules",rules).commit();}
    }
}
