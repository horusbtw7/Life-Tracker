package com.nightshift.planner;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public final class ReminderReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        if (SleepAlarmService.DISMISS.equals(intent.getAction())) {
            SleepAlarmService.dismiss(intent.getStringExtra("session"));
            return;
        }
        if (SleepAlarmService.TEST.equals(intent.getAction())) {
            SleepAlarmService.deliverTest(context, intent.getLongExtra("due", 0));
            return;
        }
        if(Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction()) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(intent.getAction()))
            FaceitService.sync(context);
        Reminders.refresh(context, Reminders.WAKE_CLOCK.equals(intent.getAction()));
    }
}
