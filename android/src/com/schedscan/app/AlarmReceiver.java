package com.schedscan.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.os.Build;

/** Posts class reminders and keeps alarms and widgets current after alarms, reboots, updates and clock changes. */
public class AlarmReceiver extends BroadcastReceiver {
    static final String CHANNEL = "class_reminders";

    @Override
    public void onReceive(Context ctx, Intent intent) {
        if (Scheduler.ACTION_REMINDER.equals(intent.getAction())) {
            int index = intent.getIntExtra(Scheduler.EXTRA_INDEX, -1);
            long start = intent.getLongExtra(Scheduler.EXTRA_START, 0);
            // Ignore a reminder that arrives after its class already started (e.g. phone was off).
            if (index >= 0 && index < Schedule.meetings(ctx).length && System.currentTimeMillis() < start) {
                notifyClass(ctx, index, start);
            }
        }
        if (Scheduler.ACTION_TERM_OVER.equals(intent.getAction())) {
            long end = Schedule.termEnd(ctx);
            if (end != Long.MAX_VALUE && System.currentTimeMillis() >= end && !termNoticeShown(ctx, end)) {
                notifyTermOver(ctx);
                Schedule.prefs(ctx).edit().putLong("term_notice_for", end).apply();
            }
        }
        ScheduleWidget.updateAll(ctx);
        Scheduler.scheduleAll(ctx);
    }

    /** One notice per term: remembered by the term's end date, so a new schedule gets its own notice. */
    static boolean termNoticeShown(Context ctx, long termEnd) {
        return Schedule.prefs(ctx).getLong("term_notice_for", 0) == termEnd;
    }

    private static void notifyTermOver(Context ctx) {
        ensureChannel(ctx);
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (Build.VERSION.SDK_INT >= 24 && !nm.areNotificationsEnabled()) return;
        PendingIntent open = PendingIntent.getActivity(ctx, 0,
                new Intent(ctx, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP),
                Scheduler.flags());
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(ctx, CHANNEL) : new Notification.Builder(ctx);
        b.setSmallIcon(R.drawable.ic_stat_star)
                .setColor(0xFFFF2E44)
                .setContentTitle("Your term is over")
                .setContentText("Scan your new registration form to set up next term's schedule.")
                .setStyle(new Notification.BigTextStyle().bigText("Scan your new registration form to set up next term's schedule, reminders and widget."))
                .setContentIntent(open)
                .setAutoCancel(true);
        nm.notify(900, b.build());
    }

    static void ensureChannel(Context ctx) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm == null || nm.getNotificationChannel(CHANNEL) != null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL, "Class reminders", NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("10 minutes before each class, with the room");
        ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        ch.enableVibration(true);
        ch.setVibrationPattern(new long[]{0, 250, 150, 250});
        ch.enableLights(true);
        ch.setLightColor(0xFFFF2E44);
        ch.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION),
                new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
        nm.createNotificationChannel(ch);
    }

    @SuppressWarnings("deprecation")
    private static void notifyClass(Context ctx, int index, long start) {
        ensureChannel(ctx);
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (Build.VERSION.SDK_INT >= 24 && !nm.areNotificationsEnabled()) return;

        Schedule.Meeting mt = Schedule.meetings(ctx)[index];
        Schedule.Course c = mt.course;
        long end = start + (long) (mt.endMin - mt.startMin) * 60000L;
        Schedule.Occurrence occ = new Schedule.Occurrence(mt, index, start, end);
        boolean continuing = Schedule.previousBlock(ctx, occ) != null;

        String title = continuing && !mt.room.isEmpty() ? c.shortName + " moves to " + mt.room + " in 10 min" : c.shortName + " starts in 10 min";
        String text = join(Schedule.range(mt), mt.room, c.section);
        String big = text + (c.title.isEmpty() ? "" : "\n" + c.title + (c.code.isEmpty() ? "" : " (" + c.code + ")"));

        PendingIntent open = PendingIntent.getActivity(ctx, 0,
                new Intent(ctx, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP),
                Scheduler.flags());

        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(ctx, CHANNEL) : new Notification.Builder(ctx);
        b.setSmallIcon(R.drawable.ic_stat_star)
                .setColor(c.color)
                .setContentTitle(title)
                .setContentText(text)
                .setStyle(new Notification.BigTextStyle().bigText(big))
                .setSubText(mt.room.isEmpty() ? null : mt.room)
                .setWhen(start).setShowWhen(true)
                .setCategory(Notification.CATEGORY_EVENT)
                .setVisibility(Notification.VISIBILITY_PUBLIC)   // full details on the lock screen
                .setContentIntent(open)
                .setAutoCancel(true);
        if (Build.VERSION.SDK_INT >= 26) {
            b.setTimeoutAfter(Math.max(60000L, end - System.currentTimeMillis())); // clears itself when class ends
        } else {
            b.setPriority(Notification.PRIORITY_HIGH)
                    .setDefaults(Notification.DEFAULT_ALL);
        }
        // Lock-screen public version mirrors the full one so nothing is hidden.
        b.setPublicVersion(b.build());
        nm.notify(1000 + index, b.build());
    }

    static String join(String... parts) {
        StringBuilder sb = new StringBuilder();
        for (String p : parts) {
            if (p == null || p.isEmpty()) continue;
            if (sb.length() > 0) sb.append(" · ");
            sb.append(p);
        }
        return sb.toString();
    }
}
