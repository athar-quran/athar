package io.github.athar_quran.athar;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;

/**
 * Adhan at prayer times, with the app closed.
 *
 * The page works out the prayer times (the same calculation the user sees) and hands over about a year of them as
 * absolute moments, so daylight saving and time zone changes cannot shift them. This class keeps them on the phone and
 * always has exactly one alarm set in Android: the next event. When it fires, the following one is set first, then the
 * adhan plays in AdhanService. Alarms are lost when the phone restarts, so they are set again on boot (also before the
 * first unlock: everything needed is in device-protected storage), after an app update and after a clock change.
 */
public class Adhan extends BroadcastReceiver {
    static final String TAG = "AtharAdhan";
    static final String FIRE = "io.github.athar_quran.athar.ADHAN_FIRE";
    static final String CH_PLAY = "athar-adhan-play", CH_ALERT = "athar-adhan-alert", CH_QUIET = "athar-adhan-quiet";
    static final int NOTE = 71, NOTE_PRE = 72;
    static final long LATE = 10 * 60000L;   // delivered later than this: tell the user, but do not play an adhan out of time

    // ---------- storage ----------
    static Context safe(Context c) { return c.createDeviceProtectedStorageContext(); }

    static SharedPreferences prefs(Context c) { return safe(c).getSharedPreferences("athar-adhan", Context.MODE_PRIVATE); }

    static File ownFile(Context c) { return new File(safe(c).getFilesDir(), "adhan-own"); }

    /** A muezzin's recording the user downloaded inside the app. Null for a name that is not a plain id. */
    static File voiceFile(Context c, String id) {
        return id != null && id.matches("[a-z0-9-]{1,30}") ? new File(safe(c).getFilesDir(), "adhan-v-" + id) : null;
    }

    static boolean hasVoice(Context c, String id) {
        File f = voiceFile(c, id);
        return f != null && f.length() > 0;
    }

    static JSONObject cfg(Context c) {
        try { return new JSONObject(prefs(c).getString("cfg", "{}")); } catch (Exception e) { return new JSONObject(); }
    }

    /** cfg: {on, mode: adhan|notify|silent, voice, rs, pre, names:[6], ti:[...], t:[[ms, prayer], ...]} */
    static void save(Context c, String json) {
        try {
            new JSONObject(json); // refuse anything that is not valid
            prefs(c).edit().putString("cfg", json).commit();
            schedule(c);
        } catch (Exception e) {
            Log.w(TAG, "bad settings ignored", e);
        }
    }

    // ---------- the one alarm ----------
    static PendingIntent alarmIntent(Context c, long at, int i, String kind) {
        Intent it = new Intent(c, Adhan.class).setAction(FIRE).putExtra("at", at).putExtra("i", i).putExtra("kind", kind);
        return PendingIntent.getBroadcast(c, "test".equals(kind) ? 2 : 1, it, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static PendingIntent openIntent(Context c) {
        Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(c, 5, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    static boolean exact(Context c) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        return am != null && (Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms());
    }

    /** Next event after now: {at, prayer, 0 = adhan / 1 = reminder before it}, or null */
    static long[] next(Context c) {
        JSONObject o = cfg(c);
        if (!o.optBoolean("on")) return null;
        JSONArray t = o.optJSONArray("t");
        if (t == null) return null;
        long now = System.currentTimeMillis(), pre = o.optInt("pre", 0) * 60000L;
        long[] best = null;
        for (int k = 0; k < t.length(); k++) {
            JSONArray x = t.optJSONArray(k);
            if (x == null) continue;
            long at = x.optLong(0);
            int i = x.optInt(1);
            if (pre > 0 && at - pre > now && (best == null || at - pre < best[0])) best = new long[]{at - pre, i, 1};
            if (at > now && (best == null || at < best[0])) best = new long[]{at, i, 0};
        }
        return best;
    }

    static void schedule(Context c) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        if (am == null) return;
        long[] n = next(c);
        if (n == null) { am.cancel(alarmIntent(c, 0, 0, "adhan")); return; }
        set(c, am, n[0], alarmIntent(c, n[0], (int) n[1], n[2] == 1 ? "pre" : "adhan"), n[2] == 0);
    }

    static void set(Context c, AlarmManager am, long at, PendingIntent pi, boolean clock) {
        if (exact(c)) {
            try {
                // setAlarmClock is the one Android never delays, even with the phone asleep
                if (clock) am.setAlarmClock(new AlarmManager.AlarmClockInfo(at, openIntent(c)), pi);
                else am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
                return;
            } catch (SecurityException e) {
                Log.w(TAG, "exact alarm refused", e);
            }
        }
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi); // without the permission Android may be some minutes late
    }

    static void testIn(Context c, int seconds) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        long at = System.currentTimeMillis() + Math.max(5, Math.min(600, seconds)) * 1000L;
        if (am != null) set(c, am, at, alarmIntent(c, at, -1, "test"), true);
    }

    // ---------- what Android calls ----------
    @Override
    public void onReceive(Context c, Intent it) {
        if (!FIRE.equals(it.getAction())) { schedule(c); return; } // restart, app update, clock or permission change
        long at = it.getLongExtra("at", 0), late = System.currentTimeMillis() - at;
        int i = it.getIntExtra("i", 0);
        String kind = it.getStringExtra("kind");
        if (!"test".equals(kind)) schedule(c); // the next one first, so nothing below can break the chain
        JSONObject o = cfg(c);
        if ("pre".equals(kind)) {
            int m = o.optInt("pre", 0);
            alert(c, NOTE_PRE, CH_ALERT, name(o, i), "باقي " + m + (m <= 10 ? " دقائق" : " دقيقة") + " على الأذان");
            log(c, i, kind, late, "notified");
            return;
        }
        String mode = o.optString("mode", "adhan");
        if (!"adhan".equals(mode) || late > LATE || AdhanService.phoneBusy(c, o.optBoolean("rs"))) {
            alert(c, NOTE, "silent".equals(mode) ? CH_QUIET : CH_ALERT, name(o, i), "حان الآن وقت الصلاة");
            log(c, i, kind, late, late > LATE ? "late, notified" : "notified");
            return;
        }
        String voice = o.optString("voice", "tone");
        // The Fajr adhan has words of its own, so a downloaded muezzin is replaced by the Fajr recording (or the phone tone)
        if (i == 0 && hasVoice(c, voice)) voice = "fajr-afasy";
        play(c, i, voice, kind, late);
    }

    static void play(Context c, int i, String voice, String kind, long late) {
        Intent s = new Intent(c, AdhanService.class).setAction(AdhanService.PLAY)
                .putExtra("i", i).putExtra("voice", voice).putExtra("kind", kind).putExtra("late", late);
        try {
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(s); else c.startService(s);
        } catch (Exception e) {
            // Without the exact alarm permission Android may refuse to start sound from the background
            Log.w(TAG, "sound refused, notification only", e);
            alert(c, NOTE, CH_ALERT, name(cfg(c), i), "حان الآن وقت الصلاة");
            log(c, i, kind, late, "sound refused, notified");
        }
    }

    // ---------- notifications ----------
    static String name(JSONObject o, int i) {
        if (i < 0) return "تجربة الأذان";
        JSONArray n = o.optJSONArray("names");
        String s = n == null ? "" : n.optString(i, "");
        return s.isEmpty() ? "أثر" : "صلاة " + s;
    }

    static void channels(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannel p = new NotificationChannel(CH_PLAY, "الأذان", NotificationManager.IMPORTANCE_HIGH);
        p.setSound(null, null); // the adhan itself is the sound
        nm.createNotificationChannel(p);
        nm.createNotificationChannel(new NotificationChannel(CH_ALERT, "تنبيه الصلاة بالإشعار", NotificationManager.IMPORTANCE_HIGH));
        nm.createNotificationChannel(new NotificationChannel(CH_QUIET, "تنبيه الصلاة الصامت", NotificationManager.IMPORTANCE_LOW));
    }

    static NotificationCompat.Builder note(Context c, String channel, String title, String body) {
        channels(c);
        return new NotificationCompat.Builder(c, channel)
                .setSmallIcon(R.drawable.ic_notif)
                .setContentTitle(title)
                .setContentText(body)
                .setCategory(NotificationCompat.CATEGORY_ALARM)
                .setPriority(CH_QUIET.equals(channel) ? NotificationCompat.PRIORITY_LOW : NotificationCompat.PRIORITY_HIGH)
                .setDefaults(CH_ALERT.equals(channel) ? Notification.DEFAULT_ALL : 0)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setAutoCancel(true)
                .setContentIntent(openIntent(c));
    }

    static void alert(Context c, int id, String channel, String title, String body) {
        try {
            NotificationManagerCompat.from(c).notify(id, note(c, channel, title, body).build());
        } catch (SecurityException e) {
            Log.w(TAG, "notifications are not allowed", e);
        }
    }

    // ---------- a short record of what really happened, shown in the settings page ----------
    static synchronized void log(Context c, int i, String kind, long lateMs, String result) {
        try {
            JSONArray old = new JSONArray(prefs(c).getString("log", "[]")), a = new JSONArray();
            a.put(new JSONObject().put("at", System.currentTimeMillis()).put("i", i).put("kind", kind).put("late", lateMs).put("r", result));
            for (int k = 0; k < Math.min(old.length(), 19); k++) a.put(old.get(k));
            prefs(c).edit().putString("log", a.toString()).commit();
        } catch (Exception e) {
            Log.w(TAG, "log", e);
        }
        Log.i(TAG, "event " + kind + " prayer " + i + " late " + lateMs + "ms: " + result);
    }
}
