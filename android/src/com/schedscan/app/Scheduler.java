package com.schedscan.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

import java.util.Calendar;
import java.util.List;

/**
 * Keeps exactly two alarms set: the next class reminder (10 minutes before it starts) and the next moment
 * the widget's content changes (a class starting or ending, or midnight).
 */
final class Scheduler {
    private Scheduler() {}

    static final long LEAD_MS = 10 * 60 * 1000L;
    static final String ACTION_REMINDER = "com.schedscan.app.REMINDER";
    static final String ACTION_REFRESH = "com.schedscan.app.REFRESH";
    static final String ACTION_TERM_OVER = "com.schedscan.app.TERM_OVER";
    static final String EXTRA_INDEX = "meeting_index";
    static final String EXTRA_START = "start";

    static void scheduleAll(Context ctx) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        long now = System.currentTimeMillis();
        List<Schedule.Occurrence> occ = Schedule.occurrences(ctx, now, 14);

        // 1. Next reminder whose fire time is still ahead.
        PendingIntent reminder = null;
        long reminderAt = 0;
        for (Schedule.Occurrence o : occ) {
            if (o.start - LEAD_MS > now) {
                Intent i = new Intent(ctx, AlarmReceiver.class).setAction(ACTION_REMINDER)
                        .putExtra(EXTRA_INDEX, o.index).putExtra(EXTRA_START, o.start);
                reminder = PendingIntent.getBroadcast(ctx, 1, i, flags());
                reminderAt = o.start - LEAD_MS;
                break;
            }
        }
        if (reminder != null) setExact(am, reminderAt, reminder);
        else am.cancel(PendingIntent.getBroadcast(ctx, 1, new Intent(ctx, AlarmReceiver.class).setAction(ACTION_REMINDER), flags()));

        // 2. Next widget change: a class start or end, or the next midnight.
        Calendar mid = Calendar.getInstance();
        mid.setTimeInMillis(now);
        mid.add(Calendar.DAY_OF_MONTH, 1);
        mid.set(Calendar.HOUR_OF_DAY, 0); mid.set(Calendar.MINUTE, 0); mid.set(Calendar.SECOND, 5); mid.set(Calendar.MILLISECOND, 0);
        long next = mid.getTimeInMillis();
        for (Schedule.Occurrence o : occ) {
            if (o.start > now) next = Math.min(next, o.start);
            if (o.end > now) next = Math.min(next, o.end);
        }
        PendingIntent refresh = PendingIntent.getBroadcast(ctx, 2,
                new Intent(ctx, AlarmReceiver.class).setAction(ACTION_REFRESH), flags());
        setExact(am, next + 1000, refresh);

        // 3. "Term over, scan your new schedule": 9 AM the day after the term's last day (inexact is fine).
        long end = Schedule.termEnd(ctx);
        PendingIntent termOver = PendingIntent.getBroadcast(ctx, 3,
                new Intent(ctx, AlarmReceiver.class).setAction(ACTION_TERM_OVER), flags());
        if (end != Long.MAX_VALUE && !Schedule.isEmpty(ctx) && !AlarmReceiver.termNoticeShown(ctx, end)) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, Math.max(now + 60000L, end + 9 * 3600000L), termOver);
        } else {
            am.cancel(termOver);
        }
    }

    private static void setExact(AlarmManager am, long at, PendingIntent pi) {
        boolean exact = Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms();
        try {
            if (exact) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
            else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
        } catch (SecurityException e) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
        }
    }

    static int flags() {
        return PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
    }
}
