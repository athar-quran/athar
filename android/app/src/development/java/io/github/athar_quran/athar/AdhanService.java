package io.github.athar_quran.athar;

import android.app.Notification;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.util.Log;

import java.io.File;

/** Plays the adhan while the app is closed. It shows a notification with a stop button for as long as it plays. */
public class AdhanService extends Service {
    static final String PLAY = "play", STOP = "stop";
    static volatile boolean playing;

    final Handler main = new Handler(Looper.getMainLooper());
    final Runnable limit = this::ended;
    MediaPlayer mp;
    AudioFocusRequest focus;
    int prayer;
    boolean test;

    @Override public IBinder onBind(Intent i) { return null; }

    /** During a call (or, if the user chose so, with the phone on silent) only the notification is shown */
    static boolean phoneBusy(Context c, boolean respectSilent) {
        AudioManager am = c.getSystemService(AudioManager.class);
        if (am == null) return false;
        return am.getMode() != AudioManager.MODE_NORMAL || (respectSilent && am.getRingerMode() != AudioManager.RINGER_MODE_NORMAL);
    }

    /** The recording: the user's own file, one downloaded inside the app, a licensed one packed as res/raw/adhan_<id>, or the phone's alarm tone */
    static Uri source(Context c, String voice) {
        if ("own".equals(voice)) {
            File f = Adhan.ownFile(c);
            return f.length() > 0 ? Uri.fromFile(f) : null;
        }
        if (Adhan.hasVoice(c, voice)) return Uri.fromFile(Adhan.voiceFile(c, voice));
        if (!"tone".equals(voice)) {
            int id = raw(c, voice);
            return id == 0 ? null : Uri.parse("android.resource://" + c.getPackageName() + "/" + id);
        }
        Uri u = RingtoneManager.getActualDefaultRingtoneUri(c, RingtoneManager.TYPE_ALARM);
        return u != null ? u : RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
    }

    static int raw(Context c, String voice) {
        return voice.matches("[a-z0-9_]{1,30}") ? c.getResources().getIdentifier("adhan_" + voice, "raw", c.getPackageName()) : 0;
    }

    @Override
    public int onStartCommand(Intent it, int flags, int id) {
        if (it == null || !PLAY.equals(it.getAction())) { finish(); return START_NOT_STICKY; }
        String voice = it.getStringExtra("voice"), kind = it.getStringExtra("kind");
        long late = it.getLongExtra("late", 0);
        if (voice == null) voice = "tone";
        prayer = it.getIntExtra("i", 0);
        test = !"adhan".equals(kind);
        PendingIntent stop = PendingIntent.getService(this, 6, new Intent(this, AdhanService.class).setAction(STOP), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n = Adhan.note(this, Adhan.CH_PLAY, Adhan.name(Adhan.cfg(this), prayer), test ? "جارٍ تشغيل التجربة" : "حان الآن وقت الصلاة")
                .setOngoing(true).setAutoCancel(false).addAction(0, "إيقاف", stop).setDeleteIntent(stop).build();
        try {
            if (Build.VERSION.SDK_INT >= 29) startForeground(Adhan.NOTE, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            else startForeground(Adhan.NOTE, n);
        } catch (Exception e) {
            Log.w(Adhan.TAG, "foreground refused", e);
            Adhan.log(this, prayer, kind, late, "sound refused");
            stopSelf();
            return START_NOT_STICKY;
        }
        release();
        boolean own = start(voice);
        boolean ok = own || (!"tone".equals(voice) && start("tone"));
        Adhan.log(this, prayer, kind, late, own ? "played " + voice : ok ? "recording missing, played tone" : "no sound");
        if (!ok) { finish(); return START_NOT_STICKY; }
        main.removeCallbacks(limit);
        // A phone alarm tone is not an adhan and may be long: half a minute is enough. An adhan never needs over 7 minutes.
        main.postDelayed(limit, !own || "tone".equals(voice) ? 30000L : 7 * 60000L);
        return START_NOT_STICKY;
    }

    boolean start(String voice) {
        Uri u = source(this, voice);
        if (u == null) return false;
        MediaPlayer p = new MediaPlayer();
        try {
            // "Alarm" sound: its loudness is the phone's own alarm volume
            AudioAttributes a = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build();
            p.setAudioAttributes(a);
            p.setWakeMode(getApplicationContext(), PowerManager.PARTIAL_WAKE_LOCK);
            p.setDataSource(this, u);
            p.prepare(); // a local file: ready at once
            p.setOnCompletionListener(x -> ended());
            p.setOnErrorListener((x, w, e) -> { finish(); return true; });
            focus(a);
            p.start();
            mp = p;
            playing = true;
            return true;
        } catch (Exception e) {
            Log.w(Adhan.TAG, "cannot play " + voice, e);
            p.release();
            return false;
        }
    }

    void focus(AudioAttributes a) {
        AudioManager am = getSystemService(AudioManager.class);
        if (am == null || Build.VERSION.SDK_INT < 26 || focus != null) return;
        focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT).setAudioAttributes(a)
                .setOnAudioFocusChangeListener(ch -> { if (ch == AudioManager.AUDIOFOCUS_LOSS || ch == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) finish(); }, main)
                .build(); // an incoming call or another player stops the adhan
        am.requestAudioFocus(focus);
    }

    void release() {
        playing = false;
        if (mp != null) { try { mp.stop(); } catch (Exception ignored) { } mp.release(); mp = null; }
        AudioManager am = getSystemService(AudioManager.class);
        if (focus != null && am != null && Build.VERSION.SDK_INT >= 26) am.abandonAudioFocusRequest(focus);
        focus = null;
    }

    /** Played to its end: leave a quiet note, for someone who was away from the phone */
    void ended() {
        finish();
        if (!test) Adhan.alert(this, Adhan.NOTE_PRE, Adhan.CH_QUIET, Adhan.name(Adhan.cfg(this), prayer), "دخل وقت الصلاة");
    }

    void finish() {
        main.removeCallbacks(limit);
        release();
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override
    public void onDestroy() {
        main.removeCallbacks(limit);
        release();
        super.onDestroy();
    }
}
