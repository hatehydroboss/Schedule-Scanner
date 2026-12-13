package com.schedscan.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Calendar;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * The saved schedule, as the page hands it over (see saveSchedule in web/app.js):
 * { title, term: {start, end} | null, courses: [{id, short, code, title, section, color}],
 *   blocks: [{course, day (0 = Sun … 6 = Sat), start, end (minutes after midnight), room}] }
 * Back-to-back blocks of one course in the same room are already merged by the page.
 */
final class Schedule {
    private Schedule() {}

    static final String PREFS = "schedule";
    static final String KEY_FULL = "full";        // the page's own copy, returned to it on start
    static final String KEY_PAYLOAD = "payload";  // what the reminders and widget read

    static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static final class Course {
        final String shortName, code, title, section;
        final int color;
        Course(String shortName, String code, String title, String section, int color) {
            this.shortName = shortName; this.code = code; this.title = title; this.section = section; this.color = color;
        }
    }

    static final class Meeting {
        final Course course;
        final int calendarDay;      // Calendar.SUNDAY … Calendar.SATURDAY
        final int startMin, endMin; // minutes after midnight
        final String room;
        Meeting(Course course, int calendarDay, int startMin, int endMin, String room) {
            this.course = course; this.calendarDay = calendarDay; this.startMin = startMin; this.endMin = endMin; this.room = room;
        }
    }

    /** One dated meeting. */
    static final class Occurrence {
        final Meeting meeting;
        final int index;      // position in meetings()
        final long start, end;
        Occurrence(Meeting meeting, int index, long start, long end) {
            this.meeting = meeting; this.index = index; this.start = start; this.end = end;
        }
    }

    private static boolean loaded;
    private static Meeting[] meetings = new Meeting[0];
    private static long termStart = Long.MIN_VALUE, termEndExclusive = Long.MAX_VALUE;
    private static String termEndLabel = "";

    static synchronized void invalidate() { loaded = false; }

    static synchronized Meeting[] meetings(Context ctx) { load(ctx); return meetings; }
    static synchronized boolean isEmpty(Context ctx) { load(ctx); return meetings.length == 0; }
    static synchronized String termEndLabel(Context ctx) { load(ctx); return termEndLabel; }
    /** First moment after the term's last day, or Long.MAX_VALUE when the schedule has no term dates. */
    static synchronized long termEnd(Context ctx) { load(ctx); return termEndExclusive; }
    static synchronized boolean termOver(Context ctx, long now) { load(ctx); return now >= termEndExclusive; }

    private static void load(Context ctx) {
        if (loaded) return;
        loaded = true;
        meetings = new Meeting[0];
        termStart = Long.MIN_VALUE; termEndExclusive = Long.MAX_VALUE; termEndLabel = "";
        String json = prefs(ctx).getString(KEY_PAYLOAD, "");
        if (json == null || json.isEmpty()) return;
        try {
            JSONObject o = new JSONObject(json);
            Map<String, Course> courses = new HashMap<>();
            JSONArray cs = o.optJSONArray("courses");
            for (int i = 0; cs != null && i < cs.length(); i++) {
                JSONObject c = cs.getJSONObject(i);
                int color = 0xFF9FDCFF;
                try { color = Color.parseColor(c.optString("color", "#9fdcff")); } catch (IllegalArgumentException ignored) {}
                String title = c.optString("title", "");
                String shortName = c.optString("short", "");
                if (shortName.isEmpty()) shortName = title.isEmpty() ? c.optString("code", "Class") : title;
                courses.put(c.optString("id"), new Course(shortName, c.optString("code", ""), title, c.optString("section", ""), color));
            }
            List<Meeting> list = new ArrayList<>();
            JSONArray bs = o.optJSONArray("blocks");
            for (int i = 0; bs != null && i < bs.length(); i++) {
                JSONObject b = bs.getJSONObject(i);
                Course c = courses.get(b.optString("course"));
                int day = b.optInt("day", -1), s = b.optInt("start", -1), e = b.optInt("end", -1);
                if (c == null || day < 0 || day > 6 || s < 0 || e <= s) continue;
                list.add(new Meeting(c, day + 1, s, e, b.optString("room", "")));
            }
            sortWeekOrder(list);
            meetings = list.toArray(new Meeting[0]);
            JSONObject term = o.optJSONObject("term");
            if (term != null) {
                long[] s = ymd(term.optString("start")), e = ymd(term.optString("end"));
                if (s != null) termStart = s[0];
                if (e != null) { termEndExclusive = e[0] + 86400000L; termEndLabel = monthDay(e[0]); }
            }
        } catch (Exception e) {
            meetings = new Meeting[0];
        }
    }

    private static void sortWeekOrder(List<Meeting> list) {
        Meeting[] a = list.toArray(new Meeting[0]);
        Arrays.sort(a, new Comparator<Meeting>() {
            @Override public int compare(Meeting x, Meeting y) {
                // Monday-first week order, Sunday last
                int dx = (x.calendarDay + 5) % 7, dy = (y.calendarDay + 5) % 7;
                return dx != dy ? dx - dy : x.startMin - y.startMin;
            }
        });
        list.clear();
        list.addAll(Arrays.asList(a));
    }

    private static long[] ymd(String s) {
        if (s == null || !s.matches("\\d{4}-\\d{2}-\\d{2}")) return null;
        Calendar c = Calendar.getInstance();
        c.clear();
        c.set(Integer.parseInt(s.substring(0, 4)), Integer.parseInt(s.substring(5, 7)) - 1, Integer.parseInt(s.substring(8, 10)), 0, 0, 0);
        return new long[]{c.getTimeInMillis()};
    }

    private static String monthDay(long t) {
        String[] m = {"Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"};
        Calendar c = Calendar.getInstance(); c.setTimeInMillis(t);
        return m[c.get(Calendar.MONTH)] + " " + c.get(Calendar.DAY_OF_MONTH);
    }

    /** Meetings that end after {@code from}, in time order, over the next {@code days} days, within the term. */
    static synchronized List<Occurrence> occurrences(Context ctx, long from, int days) {
        load(ctx);
        List<Occurrence> out = new ArrayList<>();
        if (meetings.length == 0) return out;
        long scanFrom = Math.max(from, termStart);
        Calendar day = Calendar.getInstance();
        day.setTimeInMillis(scanFrom);
        day.set(Calendar.HOUR_OF_DAY, 0); day.set(Calendar.MINUTE, 0);
        day.set(Calendar.SECOND, 0); day.set(Calendar.MILLISECOND, 0);
        for (int i = 0; i <= days; i++) {
            if (day.getTimeInMillis() >= termEndExclusive) break;
            int dow = day.get(Calendar.DAY_OF_WEEK);
            List<Occurrence> today = new ArrayList<>();
            for (int k = 0; k < meetings.length; k++) {
                Meeting mt = meetings[k];
                if (mt.calendarDay != dow) continue;
                long s = at(day, mt.startMin), e = at(day, mt.endMin);
                if (e > from) today.add(new Occurrence(mt, k, s, e));
            }
            out.addAll(today);
            day.add(Calendar.DAY_OF_MONTH, 1);
        }
        return out;
    }

    private static long at(Calendar day, int minutes) {
        Calendar c = (Calendar) day.clone();
        c.set(Calendar.HOUR_OF_DAY, minutes / 60);
        c.set(Calendar.MINUTE, minutes % 60);
        return c.getTimeInMillis();
    }

    /** True when the same course ran right before this occurrence (a lab continuing in a different room). */
    static synchronized Occurrence previousBlock(Context ctx, Occurrence o) {
        load(ctx);
        if (o.index <= 0 || o.index >= meetings.length) return null;
        Meeting prev = meetings[o.index - 1];
        if (prev.course == o.meeting.course && prev.calendarDay == o.meeting.calendarDay && prev.endMin == o.meeting.startMin) {
            return new Occurrence(prev, o.index - 1, o.start - (long) (prev.endMin - prev.startMin) * 60000L, o.start);
        }
        return null;
    }

    static String time(int minutes) {
        int h = minutes / 60, mm = minutes % 60, h12 = h % 12 == 0 ? 12 : h % 12;
        return h12 + ":" + (mm < 10 ? "0" : "") + mm + (h >= 12 ? " PM" : " AM");
    }

    static String range(Meeting mt) {
        boolean sameHalf = (mt.startMin >= 720) == (mt.endMin >= 720);
        String s = time(mt.startMin);
        if (sameHalf) s = s.substring(0, s.length() - 3);
        return s + "–" + time(mt.endMin);
    }
}
