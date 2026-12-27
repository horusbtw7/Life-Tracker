package com.nightshift.planner;

import java.time.ZonedDateTime;
import java.time.ZoneId;
import java.time.LocalDate;
import java.util.HashSet;

public final class ScheduleTest {
    private static int checks;
    private static final ZoneId LOCAL = ZoneId.of("Asia/Almaty");
    private static final ZoneId NEW_YORK = ZoneId.of("America/New_York");

    private static long instant(String stamp) {
        return ZonedDateTime.parse(stamp).toInstant().toEpochMilli();
    }
    private static void check(String label, long expected, long actual) {
        if (expected != actual) throw new AssertionError(label + " expected " + expected + " but got " + actual);
        checks++;
    }

    public static void main(String[] args) {
        Schedule friday = new Schedule("08:00", "", 1 << 5);
        long fri = instant("2026-11-20T08:00+05:00");
        long nextFri = instant("2026-11-27T08:00+05:00");
        check("upcoming weekday", fri, friday.nextAtOrAfter(fri - 3600000, LOCAL, ""));
        check("same minute on save", fri, friday.pending(-1, fri + 59000, LOCAL, ""));
        check("no repeat after delivery", nextFri, friday.pending(-1, fri + 10, LOCAL, "2026-11-20"));
        check("new past reminder waits", nextFri, friday.pending(-1, fri + 60000, LOCAL, ""));
        check("late alarm after restart", fri, friday.pending(fri, fri + 300000, LOCAL, ""));
        check("ring at scheduled minute", 1, Schedule.shouldRing(fri, fri) ? 1 : 0);
        check("ring after short delivery delay", 1, Schedule.shouldRing(fri, fri + 59000) ? 1 : 0);
        check("report missed instead of ringing ten minutes late", 0,
                Schedule.shouldRing(fri, fri + 600000) ? 1 : 0);
        check("never ring before due", 0, Schedule.shouldRing(fri, fri - 1) ? 1 : 0);
        check("stale alarm skipped", nextFri, friday.pending(fri, fri + Schedule.LATE_WINDOW + 1, LOCAL, ""));
        check("long shutdown catches only recent occurrence", nextFri, friday.pending(fri, nextFri + 900000, LOCAL, ""));
        Schedule sun = new Schedule("08:00", "", 1);
        check("Sunday = 0", instant("2026-11-22T08:00+05:00"), sun.nextAtOrAfter(fri, LOCAL, ""));
        check("no repeating days", -1, new Schedule("08:00", "", 0).pending(-1, fri, LOCAL, ""));
        HashSet<LocalDate> skipped = new HashSet<>();
        LocalDate fridayDate = LocalDate.parse("2026-11-20");
        for (int week = 0; week < 30; week++) skipped.add(fridayDate.plusWeeks(week));
        Schedule manyOverrides = new Schedule("08:00", "", 1 << 5, skipped);
        long afterOverrides = fridayDate.plusWeeks(30).atTime(8, 0).atZone(LOCAL).toInstant().toEpochMilli();
        check("thirty consecutive excluded weeks", afterOverrides, manyOverrides.pending(fri, fri, LOCAL, ""));
        check("override cancels a pending late alert", afterOverrides, manyOverrides.pending(fri, fri + 300000, LOCAL, ""));
        Schedule task = new Schedule("08:00", "2026-11-20", 0);
        check("one-time task", fri, task.pending(-1, fri - 60000, LOCAL, ""));
        check("past task not resurrected", -1, task.pending(-1, fri + 60000, LOCAL, ""));
        check("delivered one-time task", -1, task.pending(fri, fri, LOCAL, "2026-11-20"));
        long changedZone = instant("2026-11-20T08:00-05:00");
        check("recompute local time after travel", changedZone, task.pending(-1, fri, NEW_YORK, ""));
        Schedule spring = new Schedule("02:30", "", 1);
        long spring0300 = instant("2027-03-14T03:00-04:00");
        check("DST skipped hour", spring0300 + 1800000, spring.nextAtOrAfter(spring0300, NEW_YORK, ""));
        Schedule fall = new Schedule("01:30", "", 1);
        long first0130 = instant("2026-11-01T01:30-04:00");
        check("DST fold once at first time", first0130, fall.pending(-1, first0130 - 1, NEW_YORK, ""));
        check("DST fold never duplicates", instant("2026-11-08T01:30-05:00"),
                fall.pending(-1, first0130 + 3600000, NEW_YORK, "2026-11-01"));
        Schedule alternating = new Schedule("08:00", "", 0,
                java.util.Collections.singleton(LocalDate.parse("2027-03-14")), 2, "2027-03-12", "2027-03-18");
        long start = instant("2027-03-12T08:00-05:00");
        long end = instant("2027-03-18T08:00-04:00");
        check("interval obeys anchor", start, alternating.nextAtOrAfter(start - 864000000L, NEW_YORK, ""));
        check("taken dose and DST respect local calendar", instant("2027-03-16T08:00-04:00"),
                alternating.nextAtOrAfter(start + 1, NEW_YORK, ""));
        check("interval includes end date", end, alternating.nextAtOrAfter(end - 86400000L, NEW_YORK, ""));
        check("no occurrence after end", -1, alternating.nextAtOrAfter(end + 1, NEW_YORK, ""));
        check("delivered last dose cannot repeat", -1, alternating.pending(end,end,NEW_YORK,"2027-03-18"));
        Schedule boundedWeek = new Schedule("23:59","",1 << 5, java.util.Collections.emptySet(),0,"2026-11-20","2026-11-20");
        long lastMinute = instant("2026-11-20T23:59+05:00");
        check("bounded weekly includes only Friday night",lastMinute,boundedWeek.pending(-1,fri - 864000000L,LOCAL,""));
        check("delayed reminder never fires after course ends",-1,boundedWeek.pending(lastMinute,lastMinute + 60000,LOCAL,""));
        Schedule fortnight = new Schedule("09:00","",0,java.util.Collections.emptySet(),14,"2028-02-15","");
        check("fortnightly retains anchor on leap day",instant("2028-02-29T09:00+05:00"),
                fortnight.nextAtOrAfter(instant("2028-02-28T09:00+05:00"),LOCAL,""));
        check("legacy unbounded key preserved",1,friday.key().equals("08:00/32") ? 1 : 0);
        check("changing bounds or cadence changes stored key",1,
                !boundedWeek.key().equals(new Schedule("23:59","",1<<5).key()) &&
                !fortnight.key().equals(new Schedule("09:00","",0,java.util.Collections.emptySet(),7,"2028-02-15","").key()) ? 1 : 0);
        System.out.println("Passed " + checks + " native scheduling checks.");
    }
}
