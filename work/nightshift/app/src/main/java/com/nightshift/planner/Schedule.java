package com.nightshift.planner;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.Collections;
import java.util.Set;

/** A reminder in the user's current wall-clock time zone. Sunday is bit zero. */
final class Schedule {
    static final long NONE = -1L;
    static final long LATE_WINDOW = 6L * 60L * 60L * 1000L;
    static final long RING_WINDOW = 10L * 60L * 1000L;
    private final LocalTime time;
    private final LocalDate date;
    private final int days;
    private final Set<LocalDate> excludedDates;
    private final int intervalDays;
    private final LocalDate startDate;
    private final LocalDate endDate;

    Schedule(String time, String date, int days) {
        this(time, date, days, Collections.emptySet());
    }

    Schedule(String time, String date, int days, Set<LocalDate> excludedDates) {
        this(time, date, days, excludedDates, 0, "", "");
    }

    Schedule(String time, String date, int days, Set<LocalDate> excludedDates,
             int intervalDays, String start, String end) {
        if (!time.matches("(?:[01][0-9]|2[0-3]):[0-5][0-9]")) {
            throw new IllegalArgumentException("Invalid reminder time");
        }
        this.time = LocalTime.parse(time);
        this.date = date.isEmpty() ? null : LocalDate.parse(date);
        this.days = days & 127;
        this.excludedDates = excludedDates;
        this.intervalDays = intervalDays;
        this.startDate = start.isEmpty() ? null : LocalDate.parse(start);
        this.endDate = end.isEmpty() ? null : LocalDate.parse(end);
        if (intervalDays < 0 || (intervalDays > 0 && startDate == null)
                || (startDate != null && endDate != null && endDate.isBefore(startDate))) {
            throw new IllegalArgumentException("Invalid recurrence dates or interval");
        }
    }

    String key() {
        String base = time + "/" + (date == null ? Integer.toString(days) : date.toString());
        if (intervalDays == 0 && startDate == null && endDate == null) return base;
        return base + "/" + intervalDays + "/" + startDate + "/" + endDate;
    }

    static boolean shouldRing(long occurrence, long now) {
        return occurrence >= 0 && occurrence <= now && now - occurrence < RING_WINDOW;
    }

    long nextAtOrAfter(long boundary, ZoneId zone, String lastDate) {
        LocalDate first = Instant.ofEpochMilli(boundary).atZone(zone).toLocalDate();
        if (date != null) {
            if (date.isBefore(first) || date.toString().equals(lastDate)) return NONE;
            long instant = date.atTime(time).atZone(zone).toInstant().toEpochMilli();
            return instant >= boundary ? instant : NONE;
        }
        if (intervalDays == 0 && days == 0) return NONE;
        if (startDate != null && first.isBefore(startDate)) first = startDate;
        if (intervalDays > 0) {
            long remainder = (first.toEpochDay() - startDate.toEpochDay()) % intervalDays;
            if (remainder > 0) first = first.plusDays(intervalDays - remainder);
        }
        int stride = intervalDays > 0 ? intervalDays : 1;
        for (LocalDate day = first; endDate == null || !day.isAfter(endDate); day = day.plusDays(stride)) {
            int bit = 1 << (day.getDayOfWeek().getValue() % 7);
            if ((intervalDays == 0 && (days & bit) == 0) || excludedDates.contains(day) || day.toString().equals(lastDate)) continue;
            long instant = day.atTime(time).atZone(zone).toInstant().toEpochMilli();
            if (instant >= boundary) return instant;
        }
        return NONE;
    }

    /** Re-evaluate a delayed alarm against a bounded catch-up window. */
    long pending(long previouslyScheduled, long now, ZoneId zone, String lastDate) {
        if (endDate != null && Instant.ofEpochMilli(now).atZone(zone).toLocalDate().isAfter(endDate)) return NONE;
        long thisMinute = Math.floorDiv(now, 60000L) * 60000L;
        long boundary = previouslyScheduled >= 0 && previouslyScheduled <= now
                ? Math.max(previouslyScheduled, now - LATE_WINDOW) : thisMinute;
        return nextAtOrAfter(boundary, zone, lastDate);
    }
}
