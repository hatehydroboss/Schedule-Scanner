package com.schedscan.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.util.SizeF;
import android.view.View;
import android.widget.RemoteViews;

import java.util.ArrayList;
import java.util.Calendar;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Home-screen widget showing the current or next class. Freely resizable; the layout follows the size:
 * small = name and time, medium = adds room, section and day, large = adds the rest of that day's classes.
 */
public class ScheduleWidget extends AppWidgetProvider {

    private static final int SMALL = 0, MEDIUM = 1, LARGE = 2;
    private static final int MAX_ROWS = 5;

    @Override
    public void onUpdate(Context ctx, AppWidgetManager mgr, int[] ids) {
        for (int id : ids) update(ctx, mgr, id);
        Scheduler.scheduleAll(ctx);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context ctx, AppWidgetManager mgr, int id, Bundle options) {
        update(ctx, mgr, id);
    }

    @Override
    public void onEnabled(Context ctx) {
        Scheduler.scheduleAll(ctx);
    }

    static void updateAll(Context ctx) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, ScheduleWidget.class));
        for (int id : ids) update(ctx, mgr, id);
    }

    static void update(Context ctx, AppWidgetManager mgr, int id) {
        State s = State.now(ctx);
        RemoteViews views;
        if (Build.VERSION.SDK_INT >= 31) {
            // The launcher picks the layout that fits the widget's current size, live while resizing.
            Map<SizeF, RemoteViews> m = new HashMap<>();
            m.put(new SizeF(40f, 40f), build(ctx, SMALL, s));
            m.put(new SizeF(170f, 100f), build(ctx, MEDIUM, s));
            m.put(new SizeF(170f, 190f), build(ctx, LARGE, s));
            views = new RemoteViews(m);
        } else {
            Bundle o = mgr.getAppWidgetOptions(id);
            int w = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 180);
            int h = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 110);
            int size = (w < 170 || h < 100) ? SMALL : (h < 190 ? MEDIUM : LARGE);
            views = build(ctx, size, s);
        }
        mgr.updateAppWidget(id, views);
    }

    /** What to show right now. */
    private static final class State {
        Schedule.Occurrence head;     // current class, else next class
        boolean live;
        List<Schedule.Occurrence> rest = new ArrayList<>(); // later classes the same day as head
        String dayLabel = "";

        static State now(Context ctx) {
            State s = new State();
            long now = System.currentTimeMillis();
            List<Schedule.Occurrence> occ = Schedule.occurrences(ctx, now, 14);
            if (occ.isEmpty()) return s;
            s.head = occ.get(0);
            s.live = s.head.start <= now;
            Calendar h = Calendar.getInstance(); h.setTimeInMillis(s.head.start);
            for (int i = 1; i < occ.size(); i++) {
                Calendar c = Calendar.getInstance(); c.setTimeInMillis(occ.get(i).start);
                if (c.get(Calendar.DAY_OF_YEAR) != h.get(Calendar.DAY_OF_YEAR) || c.get(Calendar.YEAR) != h.get(Calendar.YEAR)) break;
                s.rest.add(occ.get(i));
            }
            s.dayLabel = dayLabel(now, s.head.start);
            return s;
        }

        private static String dayLabel(long now, long t) {
            Calendar a = Calendar.getInstance(); a.setTimeInMillis(now);
            Calendar b = Calendar.getInstance(); b.setTimeInMillis(t);
            String[] names = {"", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"};
            String name = names[b.get(Calendar.DAY_OF_WEEK)];
            a.set(Calendar.HOUR_OF_DAY, 0); a.set(Calendar.MINUTE, 0); a.set(Calendar.SECOND, 0); a.set(Calendar.MILLISECOND, 0);
            long days = (t - a.getTimeInMillis()) / 86400000L;
            if (days == 0) return "Today · " + name;
            if (days == 1) return "Tomorrow · " + name;
            return name;
        }
    }

    private static RemoteViews build(Context ctx, int size, State s) {
        int layout = size == SMALL ? R.layout.widget_small : size == MEDIUM ? R.layout.widget_medium : R.layout.widget_large;
        RemoteViews v = new RemoteViews(ctx.getPackageName(), layout);

        PendingIntent open = PendingIntent.getActivity(ctx, 0,
                new Intent(ctx, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP),
                Scheduler.flags());
        v.setOnClickPendingIntent(R.id.root, open);

        if (s.head == null) {
            long now = System.currentTimeMillis();
            boolean none = Schedule.isEmpty(ctx);
            v.setTextViewText(R.id.label, none ? "SCHEDULE" : "SEMESTER");
            v.setTextViewText(R.id.name, none ? "No schedule yet" : "No classes soon");
            v.setTextViewText(R.id.time, none ? "Tap to scan yours"
                    : Schedule.termOver(ctx, now) ? "Term over · tap to scan new schedule" : "Nothing in the next 2 weeks");
            v.setTextColor(R.id.label, 0xFFFF2E44);
            v.setInt(R.id.dot, "setColorFilter", 0xFFFF2E44);
            if (size != SMALL) { v.setTextViewText(R.id.meta, ""); v.setTextViewText(R.id.day, ""); }
            if (size == LARGE) { v.removeAllViews(R.id.list); v.setViewVisibility(R.id.empty, View.GONE); v.setTextViewText(R.id.later, ""); }
            return v;
        }

        Schedule.Meeting mt = s.head.meeting;
        Schedule.Course c = mt.course;
        v.setInt(R.id.dot, "setColorFilter", c.color);
        v.setTextViewText(R.id.name, c.shortName);
        v.setTextViewText(R.id.label, s.live ? "IN CLASS NOW" : "NEXT CLASS");
        v.setTextColor(R.id.label, s.live ? 0xFFFFFFFF : 0xFFFF2E44);

        if (size == SMALL) {
            v.setTextViewText(R.id.time, AlarmReceiver.join(s.live ? "until " + Schedule.time(mt.endMin) : Schedule.time(mt.startMin), mt.room));
            return v;
        }

        v.setTextViewText(R.id.time, Schedule.range(mt));
        v.setTextViewText(R.id.meta, AlarmReceiver.join(mt.room, c.section));
        v.setTextViewText(R.id.day, s.dayLabel);

        if (size == LARGE) {
            v.removeAllViews(R.id.list);
            int n = Math.min(MAX_ROWS, s.rest.size());
            for (int i = 0; i < n; i++) {
                Schedule.Occurrence o = s.rest.get(i);
                RemoteViews row = new RemoteViews(ctx.getPackageName(), R.layout.widget_row);
                row.setInt(R.id.row_dot, "setColorFilter", o.meeting.course.color);
                row.setTextViewText(R.id.row_time, Schedule.time(o.meeting.startMin));
                row.setTextViewText(R.id.row_name, o.meeting.course.shortName);
                row.setTextViewText(R.id.row_room, o.meeting.room);
                v.addView(R.id.list, row);
            }
            v.setViewVisibility(R.id.empty, n == 0 ? View.VISIBLE : View.GONE);
            v.setTextViewText(R.id.empty, "Last class of the day");
            v.setTextViewText(R.id.later, n == 0 ? "" : "LATER " + (s.dayLabel.startsWith("Today") ? "TODAY" : "THAT DAY"));
        }
        return v;
    }
}
