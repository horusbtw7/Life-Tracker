package com.nightshift.planner;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicBoolean;

/** Runs on the JVM with android.jar on the classpath. A stale choice never reaches Android services. */
public final class SoundSelectionTest {
    public static void main(String[] args) throws InterruptedException {
        Reminders.Sound reminder = Reminders.Sound.REMINDER;
        Reminders.Sound alarm = Reminders.Sound.ALARM;
        long first = Reminders.beginSoundChoice(reminder);
        long alarmImport = Reminders.beginSoundChoice(alarm);
        CountDownLatch newerSelected = new CountDownLatch(1);
        AtomicBoolean rejected = new AtomicBoolean();
        Thread slowImport = new Thread(() -> {
            try { newerSelected.await(); }
            catch (InterruptedException error) { throw new AssertionError(error); }
            rejected.set(!Reminders.changeSound(null, reminder, first, null, "Old song", null));
        });
        slowImport.start();
        long second = Reminders.beginSoundChoice(reminder);
        newerSelected.countDown();
        slowImport.join();
        if (Reminders.currentChoice(reminder, first) || !Reminders.currentChoice(reminder, second) || !rejected.get()) {
            throw new AssertionError("A superseded import was allowed to update the reminder sound");
        }
        if (!Reminders.currentChoice(alarm, alarmImport)) throw new AssertionError("Reminder change cancelled alarm import");
        long newerAlarm = Reminders.beginSoundChoice(alarm);
        if (Reminders.changeSound(null, alarm, alarmImport, null, "Old alarm", null)
                || !Reminders.currentChoice(alarm, newerAlarm) || !Reminders.currentChoice(reminder, second)) {
            throw new AssertionError("Newest alarm and reminder selections must be independent");
        }
        System.out.println("Passed concurrent alarm and reminder sound-choice regression checks.");
    }
}
