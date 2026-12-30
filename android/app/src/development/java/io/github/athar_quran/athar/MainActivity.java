package io.github.athar_quran.athar;

import android.Manifest;
import android.app.Activity;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ContentValues;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.util.Base64;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.webkit.ServiceWorkerClientCompat;
import androidx.webkit.ServiceWorkerControllerCompat;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;

/**
 * ATHAR as a standalone Android app.
 * The whole app (index.html, Quran, tafsir, tajweed data) is packed in the APK under assets/www and is served to the
 * app's own WebView from a local https address by WebViewAssetLoader, so nothing is loaded from the website and the
 * browser is never opened. Things a WebView lacks are done natively and handed to the page by assets/bridge.js:
 * speech recognition for recitation, the share sheet, saving files, picking a backup file, and notifications.
 */
public class MainActivity extends Activity {
    static final String TAG = "Athar";
    static final String HOST = "appassets.androidplatform.net";
    static final String ORIGIN = "https://" + HOST;
    static final String START = ORIGIN + "/assets/www/index.html";
    static final int BG = 0xFF0E0F10;
    static final int REQ_MIC = 11, REQ_LOC = 12, REQ_NOTIF = 13, REQ_FILE = 14, REQ_ADHAN = 15;
    static final String CHANNEL = "athar-prayers";

    final Handler main = new Handler(Looper.getMainLooper());
    FrameLayout root;
    WebView web;
    WebViewAssetLoader loader;
    String bridgeJs = "";
    boolean docStartScript;

    ValueCallback<Uri[]> fileCb;
    GeolocationPermissions.Callback geoCb;
    String geoOrigin;
    PermissionRequest pendingMedia;

    SpeechRecognizer sr;
    int srId;            // session the page is waiting on (0 = none)
    boolean srFinal;     // that session already sent its final words
    int pendingSrId;     // session waiting for the microphone permission
    String pendingLang = "ar-SA";
    boolean pendingInterim = true;
    int pendingMax = 5;
    int pendingNotif;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        Window w = getWindow();
        WindowCompat.setDecorFitsSystemWindows(w, false);
        WindowInsetsControllerCompat bars = new WindowInsetsControllerCompat(w, w.getDecorView());
        bars.setAppearanceLightStatusBars(false);
        bars.setAppearanceLightNavigationBars(false);

        loader = new WebViewAssetLoader.Builder()
                .setDomain(HOST)
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();
        bridgeJs = readAsset("bridge.js");
        setupServiceWorker();

        root = new FrameLayout(this);
        root.setBackgroundColor(BG);
        // The page sits between the status bar, the navigation bar, the camera cut-out and the keyboard on every phone size
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            Insets s = insets.getInsets(WindowInsetsCompat.Type.systemBars()
                    | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
            v.setPadding(s.left, s.top, s.right, s.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        web = makeWebView();
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        if (saved == null || web.restoreState(saved) == null) web.loadUrl(START);

        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::goBack);
        }
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, getString(R.string.notif_channel), NotificationManager.IMPORTANCE_HIGH);
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.createNotificationChannel(ch);
        }
    }

    WebView makeWebView() {
        WebView v = new WebView(this);
        v.setBackgroundColor(BG);
        v.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings s = v.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);           // the app's data (localStorage) stays on the phone
        s.setMediaPlaybackRequiresUserGesture(false); // recitation audio moves to the next ayah by itself
        s.setGeolocationEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportMultipleWindows(false);
        s.setTextZoom(100);                     // the app has its own font-size setting
        s.setUserAgentString(s.getUserAgentString() + " AtharApp/1");
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);

        v.addJavascriptInterface(new Bridge(), "AtharNative");
        docStartScript = WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT);
        if (docStartScript && !bridgeJs.isEmpty()) {
            WebViewCompat.addDocumentStartJavaScript(v, bridgeJs, Collections.singleton(ORIGIN));
        }

        v.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                return loader.shouldInterceptRequest(req.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (HOST.equals(u.getHost())) return false;   // the app's own pages stay inside the app
                openOutside(u);                                // a link to another site (e.g. support page)
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
                if (!docStartScript && !bridgeJs.isEmpty() && url.startsWith(ORIGIN)) view.evaluateJavascript(bridgeJs, null);
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                // The page's renderer was stopped by Android (low memory). Start a fresh one instead of closing the app.
                Log.w(TAG, "renderer gone, reloading");
                root.removeView(web);
                web.destroy();
                web = makeWebView();
                root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                web.loadUrl(START);
                return true;
            }
        });

        v.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback cb) {
                if (has(Manifest.permission.ACCESS_COARSE_LOCATION) || has(Manifest.permission.ACCESS_FINE_LOCATION)) {
                    cb.invoke(origin, true, false);
                    return;
                }
                geoCb = cb;
                geoOrigin = origin;
                requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, REQ_LOC);
            }

            @Override
            public void onPermissionRequest(PermissionRequest r) {
                boolean mic = false;
                for (String x : r.getResources()) if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(x)) mic = true;
                if (!mic || !ORIGIN.equals(stripSlash(r.getOrigin().toString()))) { r.deny(); return; }
                if (has(Manifest.permission.RECORD_AUDIO)) { r.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE}); return; }
                pendingMedia = r;
                requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_MIC);
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (fileCb != null) fileCb.onReceiveValue(null);
                fileCb = cb;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try {
                    startActivityForResult(Intent.createChooser(i, null), REQ_FILE);
                } catch (Exception e) {
                    fileCb = null;
                    cb.onReceiveValue(null);
                    return false;
                }
                return true;
            }
        });
        return v;
    }

    // ---------- Back button: moves back inside the app; at the first screen it closes the app ----------
    void goBack() {
        if (web != null && web.canGoBack()) web.goBack();
        else finish();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        goBack();
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (web != null) web.onPause();
        srCancel();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
        adhanChanged(); // back from Android's settings: a permission may have changed
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        if (web != null) web.saveState(out);
    }

    @Override
    protected void onDestroy() {
        if (sr != null) { sr.destroy(); sr = null; }
        if (web != null) { root.removeView(web); web.destroy(); web = null; }
        super.onDestroy();
    }

    @Override
    protected void onActivityResult(int req, int result, Intent data) {
        super.onActivityResult(req, result, data);
        if (req == REQ_ADHAN && result == RESULT_OK && data != null && data.getData() != null) adhanCopy(data.getData());
        if (req == REQ_FILE && fileCb != null) {
            fileCb.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
            fileCb = null;
        }
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] res) {
        super.onRequestPermissionsResult(req, perms, res);
        boolean any = false;
        for (int r : res) if (r == PackageManager.PERMISSION_GRANTED) any = true;
        if (req == REQ_MIC) {
            if (pendingMedia != null) {
                if (any) pendingMedia.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE}); else pendingMedia.deny();
                pendingMedia = null;
            }
            int id = pendingSrId;
            pendingSrId = 0;
            if (id != 0) {
                if (any) srStartNow(id, pendingLang, pendingInterim, pendingMax);
                else { emit(id, "error", JSONObject.quote("not-allowed")); emit(id, "end", "null"); }
            }
        } else if (req == REQ_LOC) {
            if (geoCb != null) geoCb.invoke(geoOrigin, any, false);
            geoCb = null;
        } else if (req == REQ_NOTIF) {
            prefs().edit().putBoolean("notifAsked", true).apply();
            int id = pendingNotif;
            pendingNotif = 0;
            js("window.__atharNotif&&__atharNotif(" + id + "," + JSONObject.quote(notifState()) + ")");
        }
    }

    // ---------- Speech recognition for recitation (the page sees it as webkitSpeechRecognition) ----------
    void srStart(int id, String lang, boolean interim, int max) {
        if (!has(Manifest.permission.RECORD_AUDIO)) {
            if (pendingSrId != 0) { emit(pendingSrId, "error", JSONObject.quote("aborted")); emit(pendingSrId, "end", "null"); }
            pendingSrId = id; pendingLang = lang; pendingInterim = interim; pendingMax = max;
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_MIC);
            return;
        }
        srStartNow(id, lang, interim, max);
    }

    void srStartNow(int id, String lang, boolean interim, int max) {
        if (srId != 0 && srId != id) { int old = srId; srId = 0; if (sr != null) sr.cancel(); emit(old, "end", "null"); }
        if (sr == null) {
            if (SpeechRecognizer.isRecognitionAvailable(this)) sr = SpeechRecognizer.createSpeechRecognizer(this);
            else if (Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(this)) sr = SpeechRecognizer.createOnDeviceSpeechRecognizer(this);
            if (sr == null) { emit(id, "error", JSONObject.quote("service-not-allowed")); emit(id, "end", "null"); return; }
            sr.setRecognitionListener(new Listener());
        }
        srId = id;
        srFinal = false;
        Intent it = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        it.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        it.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang);
        it.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, interim);
        it.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, Math.max(1, Math.min(max, 5)));
        it.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getPackageName());
        it.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 2500L);
        it.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 2500L);
        try {
            sr.cancel(); // a session still closing would answer "busy"
            sr.startListening(it);
        } catch (Exception e) {
            srId = 0;
            emit(id, "error", JSONObject.quote("audio-capture"));
            emit(id, "end", "null");
        }
    }

    void srStop(int id) {
        if (id == srId && sr != null) sr.stopListening();
        else if (id == pendingSrId) { pendingSrId = 0; emit(id, "end", "null"); }
    }

    void srAbort(int id) {
        if (id == srId) {
            srId = 0;
            if (sr != null) sr.cancel();
            emit(id, "error", JSONObject.quote("aborted"));
            emit(id, "end", "null");
        } else if (id == pendingSrId) { pendingSrId = 0; emit(id, "end", "null"); }
    }

    void srCancel() {
        if (srId != 0) srAbort(srId);
    }

    class Listener implements RecognitionListener {
        @Override public void onReadyForSpeech(Bundle b) { if (srId != 0) emit(srId, "start", "null"); }
        @Override public void onBeginningOfSpeech() {}
        @Override public void onRmsChanged(float v) {}
        @Override public void onBufferReceived(byte[] b) {}
        @Override public void onEndOfSpeech() {}
        @Override public void onEvent(int type, Bundle b) {}

        @Override public void onPartialResults(Bundle b) {
            if (srId != 0) emit(srId, "result", results(b, false));
        }

        @Override public void onResults(Bundle b) {
            int id = srId;
            if (id == 0) return;
            srFinal = true;
            emit(id, "result", results(b, true));
            srId = 0;
            emit(id, "end", "null");
        }

        @Override public void onError(int code) {
            int id = srId;
            if (id == 0) return;
            srId = 0;
            String e;
            switch (code) {
                case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS: e = "not-allowed"; break;
                case SpeechRecognizer.ERROR_NETWORK:
                case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
                case SpeechRecognizer.ERROR_SERVER: e = "network"; break;
                case SpeechRecognizer.ERROR_AUDIO: e = "audio-capture"; break;
                case SpeechRecognizer.ERROR_NO_MATCH:
                case SpeechRecognizer.ERROR_SPEECH_TIMEOUT: e = "no-speech"; break;
                case 12: case 13: e = "language-not-supported"; break; // ERROR_LANGUAGE_NOT_SUPPORTED / UNAVAILABLE (API 31)
                default: e = "aborted";
            }
            if (!(srFinal && "no-speech".equals(e))) emit(id, "error", JSONObject.quote(e));
            emit(id, "end", "null");
        }
    }

    static String results(Bundle b, boolean fin) {
        ArrayList<String> t = b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        float[] c = b.getFloatArray(SpeechRecognizer.CONFIDENCE_SCORES);
        JSONArray alts = new JSONArray();
        try {
            if (t != null) for (int i = 0; i < t.size(); i++) {
                JSONObject a = new JSONObject();
                a.put("t", t.get(i) == null ? "" : t.get(i));
                // No score from the phone = 0, which the app reads as "unknown", never as a weak result
                a.put("c", c != null && i < c.length && c[i] >= 0 ? (double) c[i] : 0);
                alts.put(a);
            }
            if (alts.length() == 0) { JSONObject a = new JSONObject(); a.put("t", ""); a.put("c", 0); alts.put(a); }
            JSONObject o = new JSONObject();
            o.put("final", fin);
            o.put("alts", alts);
            return o.toString();
        } catch (Exception e) {
            return "{\"final\":" + fin + ",\"alts\":[{\"t\":\"\",\"c\":0}]}";
        }
    }

    void emit(int id, String type, String json) {
        js("window.__atharSR&&__atharSR(" + id + "," + JSONObject.quote(type) + "," + json + ")");
    }

    void js(String code) {
        main.post(() -> { if (web != null) web.evaluateJavascript(code, null); });
    }

    // ---------- Share sheet, saving files, notifications ----------
    boolean share(String json) {
        try {
            JSONObject o = new JSONObject(json);
            JSONArray fs = o.optJSONArray("files");
            String text = o.optString("text", ""), url = o.optString("url", ""), title = o.optString("title", "");
            if (!url.isEmpty()) text = text.isEmpty() ? url : text + "\n" + url;
            ArrayList<Uri> uris = new ArrayList<>();
            String type = "text/plain";
            if (fs != null && fs.length() > 0) {
                File dir = new File(getCacheDir(), "share");
                if (!dir.exists() && !dir.mkdirs()) return false;
                File[] old = dir.listFiles();
                if (old != null) for (File f : old) //noinspection ResultOfMethodCallIgnored
                    f.delete();
                for (int i = 0; i < fs.length(); i++) {
                    JSONObject f = fs.getJSONObject(i);
                    File out = new File(dir, safeName(f.optString("name", "file")));
                    try (OutputStream os = new FileOutputStream(out)) { os.write(Base64.decode(f.optString("b64", ""), Base64.DEFAULT)); }
                    uris.add(FileProvider.getUriForFile(this, getPackageName() + ".fileprovider", out));
                    type = fs.length() == 1 ? f.optString("type", "application/octet-stream") : "*/*";
                }
            }
            Intent i;
            if (uris.size() > 1) {
                i = new Intent(Intent.ACTION_SEND_MULTIPLE).putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
            } else {
                i = new Intent(Intent.ACTION_SEND);
                if (uris.size() == 1) i.putExtra(Intent.EXTRA_STREAM, uris.get(0));
            }
            i.setType(type.isEmpty() ? "*/*" : type);
            if (!text.isEmpty()) i.putExtra(Intent.EXTRA_TEXT, text);
            if (!title.isEmpty()) i.putExtra(Intent.EXTRA_SUBJECT, title);
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            final Intent chooser = Intent.createChooser(i, title.isEmpty() ? null : title);
            main.post(() -> {
                try { startActivity(chooser); } catch (Exception e) { toast("ما في تطبيق للمشاركة"); }
            });
            return true;
        } catch (Exception e) {
            Log.w(TAG, "share failed", e);
            return false;
        }
    }

    boolean saveFile(String name, String mime, String b64) {
        byte[] data = Base64.decode(b64, Base64.DEFAULT);
        if (Build.VERSION.SDK_INT >= 29) {
            try {
                ContentValues cv = new ContentValues();
                cv.put(MediaStore.MediaColumns.DISPLAY_NAME, safeName(name));
                cv.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Athar");
                Uri u = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                if (u == null) throw new IllegalStateException("no uri");
                try (OutputStream os = getContentResolver().openOutputStream(u)) {
                    if (os == null) throw new IllegalStateException("no stream");
                    os.write(data);
                }
                toast("انحفظ الملف بمجلد التنزيلات: Download/Athar");
                return true;
            } catch (Exception e) {
                Log.w(TAG, "save failed, offering share", e);
            }
        }
        // Android 9 and older (or saving failed): hand the file over through the share sheet instead
        try {
            JSONObject f = new JSONObject().put("name", name).put("type", mime).put("b64", b64);
            return share(new JSONObject().put("files", new JSONArray().put(f)).toString());
        } catch (Exception e) {
            return false;
        }
    }

    String notifState() {
        if (Build.VERSION.SDK_INT >= 33 && !has(Manifest.permission.POST_NOTIFICATIONS)) {
            return prefs().getBoolean("notifAsked", false) ? "denied" : "default";
        }
        return NotificationManagerCompat.from(this).areNotificationsEnabled() ? "granted" : "denied";
    }

    void notifRequest(int id) {
        if (Build.VERSION.SDK_INT >= 33 && !has(Manifest.permission.POST_NOTIFICATIONS) && !prefs().getBoolean("notifAsked", false)) {
            pendingNotif = id;
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIF);
            return;
        }
        js("window.__atharNotif&&__atharNotif(" + id + "," + JSONObject.quote(notifState()) + ")");
    }

    void notifyNow(String title, String body, String tag) {
        if (!"granted".equals(notifState())) return;
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        NotificationCompat.Builder n = new NotificationCompat.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_notif)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .setContentIntent(pi);
        try {
            NotificationManagerCompat.from(this).notify(tag.isEmpty() ? "athar" : tag, 1, n.build());
        } catch (SecurityException e) {
            Log.w(TAG, "notification refused", e);
        }
    }

    /** Methods the page can call (through assets/bridge.js). They run off the main thread, so each hops to it. */
    class Bridge {
        @JavascriptInterface public void srStart(int id, String lang, boolean interim, int max) { main.post(() -> MainActivity.this.srStart(id, lang, interim, max)); }
        @JavascriptInterface public void srStop(int id) { main.post(() -> MainActivity.this.srStop(id)); }
        @JavascriptInterface public void srAbort(int id) { main.post(() -> MainActivity.this.srAbort(id)); }
        @JavascriptInterface public boolean share(String json) { return MainActivity.this.share(json); }
        @JavascriptInterface public boolean saveFile(String name, String mime, String b64) { return MainActivity.this.saveFile(name, mime, b64); }
        @JavascriptInterface public String notifPerm() { return notifState(); }
        @JavascriptInterface public void notifRequest(int id) { main.post(() -> MainActivity.this.notifRequest(id)); }
        @JavascriptInterface public void notify(String title, String body, String tag) { main.post(() -> notifyNow(title, body, tag)); }
        // Adhan at prayer times (Adhan.java, AdhanService.java)
        @JavascriptInterface public void adhanSet(String json) { Adhan.save(MainActivity.this, json); }
        @JavascriptInterface public String adhanStatus() { return MainActivity.this.adhanStatus(); }
        @JavascriptInterface public void adhanTest(String voice) { main.post(() -> Adhan.play(MainActivity.this, -1, voice, "preview", 0)); }
        @JavascriptInterface public void adhanTestIn(int seconds) { Adhan.testIn(MainActivity.this, seconds); }
        @JavascriptInterface public boolean adhanPut(String id, String b64, boolean first, boolean last) { return MainActivity.this.adhanPut(id, b64, first, last); }
        @JavascriptInterface public String adhanDel(String id) { return MainActivity.this.adhanDel(id); }
        @JavascriptInterface public void adhanStop() { main.post(() -> stopService(new Intent(MainActivity.this, AdhanService.class))); }
        @JavascriptInterface public void adhanPick() { main.post(MainActivity.this::adhanPick); }
        @JavascriptInterface public void adhanOpen(String what) { main.post(() -> MainActivity.this.adhanOpen(what)); }
        @JavascriptInterface public String version() {
            try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return ""; }
        }
    }

    // ---------- Adhan settings ----------
    String adhanStatus() {
        try {
            SharedPreferences p = Adhan.prefs(this);
            PowerManager pm = getSystemService(PowerManager.class);
            AudioManager am = getSystemService(AudioManager.class);
            JSONObject o = new JSONObject();
            o.put("exact", Adhan.exact(this));
            o.put("notif", notifState());
            o.put("battery", pm != null && pm.isIgnoringBatteryOptimizations(getPackageName()));
            o.put("vol", am == null ? -1 : Math.round(100f * am.getStreamVolume(AudioManager.STREAM_ALARM) / Math.max(1, am.getStreamMaxVolume(AudioManager.STREAM_ALARM))));
            o.put("playing", AdhanService.playing);
            o.put("own", Adhan.ownFile(this).length() > 0 ? p.getString("ownName", "") : JSONObject.NULL);
            JSONArray have = new JSONArray();
            for (String v : ADHAN_VOICES) if (AdhanService.raw(this, v) != 0) have.put(v);
            o.put("voices", have);
            JSONArray files = new JSONArray();
            String[] names = Adhan.safe(this).getFilesDir().list();
            if (names != null) for (String f : names) if (f.startsWith("adhan-v-") && !f.endsWith(".tmp")) files.put(f.substring(8));
            o.put("files", files);
            long[] n = Adhan.next(this);
            if (n != null) o.put("next", new JSONArray().put(n[0]).put(n[1]).put(n[2]));
            JSONArray t = Adhan.cfg(this).optJSONArray("t");
            o.put("until", t == null || t.length() == 0 ? 0 : t.getJSONArray(t.length() - 1).getLong(0));
            o.put("log", new JSONArray(p.getString("log", "[]")));
            return o.toString();
        } catch (Exception e) {
            Log.w(TAG, "adhan status", e);
            return "{}";
        }
    }

    // A recording is used only when its licensed file is packed as res/raw/adhan_<id>; none is assumed to exist
    static final String[] ADHAN_VOICES = {"mulla", "qatami", "afasy", "sudais", "muaiqly", "abbad", "abdulbasit", "rifat", "nuaina", "daoub"};

    void adhanChanged() { js("window.__atharAdhan&&__atharAdhan()"); }

    void adhanPick() {
        try {
            startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("audio/*"), REQ_ADHAN);
        } catch (Exception e) {
            toast("ما في تطبيق لاختيار الملفات");
        }
    }

    /** Keeps a copy inside the app, so it plays with no internet and even if the original is deleted */
    void adhanCopy(Uri u) {
        new Thread(() -> {
            File tmp = new File(Adhan.safe(this).getFilesDir(), "adhan-own.tmp");
            boolean ok = false;
            long total = 0;
            try (InputStream in = getContentResolver().openInputStream(u); OutputStream os = new FileOutputStream(tmp)) {
                byte[] buf = new byte[65536];
                int n;
                while (in != null && (n = in.read(buf)) > 0 && total <= 25_000_000L) { os.write(buf, 0, n); total += n; }
                ok = total > 0 && total <= 25_000_000L;
            } catch (Exception e) {
                Log.w(TAG, "adhan file", e);
            }
            if (ok) {
                MediaPlayer m = new MediaPlayer();
                try { m.setDataSource(tmp.getPath()); m.prepare(); } catch (Exception e) { ok = false; }
                m.release();
            }
            if (ok) ok = tmp.renameTo(Adhan.ownFile(this));
            if (ok) {
                String name = "";
                try (Cursor c = getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                    if (c != null && c.moveToFirst()) name = c.getString(0);
                } catch (Exception ignored) { }
                Adhan.prefs(this).edit().putString("ownName", name == null ? "" : name).apply();
            } else {
                //noinspection ResultOfMethodCallIgnored
                tmp.delete();
                toast("ما قدرنا نقرأ الملف. اختار ملف صوت أصغر من ٢٥ ميغا.");
            }
            final boolean done = ok;
            js("window.__atharAdhan&&__atharAdhan(" + (done ? "'own'" : "") + ")");
        }).start();
    }

    /** A muezzin's recording downloaded by the page, handed over in pieces. It is kept only when it is whole and playable. */
    synchronized boolean adhanPut(String id, String b64, boolean first, boolean last) {
        File to = Adhan.voiceFile(this, id);
        if (to == null) return false;
        File tmp = new File(to.getPath() + ".tmp");
        boolean ok = first || tmp.length() > 0;
        if (ok) {
            try (OutputStream os = new FileOutputStream(tmp, !first)) {
                os.write(android.util.Base64.decode(b64, android.util.Base64.DEFAULT));
            } catch (Exception e) {
                Log.w(TAG, "adhan download", e);
                ok = false;
            }
        }
        if (ok && tmp.length() > 25_000_000L) ok = false;
        if (ok && !last) return true;
        if (ok) {
            MediaPlayer m = new MediaPlayer();
            try { m.setDataSource(tmp.getPath()); m.prepare(); } catch (Exception e) { ok = false; }
            m.release();
        }
        if (ok) ok = tmp.renameTo(to);
        //noinspection ResultOfMethodCallIgnored
        if (!ok) tmp.delete();
        return ok;
    }

    /** Deletes a downloaded recording. Answers "ok", or what went wrong. */
    synchronized String adhanDel(String id) {
        File f = Adhan.voiceFile(this, id);
        if (f == null) return "bad name";
        if (!f.exists()) return "no such file";
        if (!f.delete()) return "Android refused";
        return f.exists() ? "still there" : "ok";
    }

    void adhanOpen(String what) {
        Uri me = Uri.parse("package:" + getPackageName());
        Intent i;
        if ("exact".equals(what) && Build.VERSION.SDK_INT >= 31) i = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, me);
        else if ("battery".equals(what)) i = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
        else if ("sound".equals(what)) i = new Intent(Settings.ACTION_SOUND_SETTINGS);
        else if ("notif".equals(what) && Build.VERSION.SDK_INT >= 26) i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
        else i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, me);
        try { startActivity(i); } catch (Exception e) {
            try { startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, me)); } catch (Exception x) { toast("افتح إعدادات الجوال"); }
        }
    }

    // ---------- helpers ----------
    void setupServiceWorker() {
        // The app's offline worker (sw.js) also reads its files from inside the APK
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.SERVICE_WORKER_BASIC_USAGE)
                || !WebViewFeature.isFeatureSupported(WebViewFeature.SERVICE_WORKER_SHOULD_INTERCEPT_REQUEST)) return;
        ServiceWorkerControllerCompat.getInstance().setServiceWorkerClient(new ServiceWorkerClientCompat() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebResourceRequest req) {
                return loader.shouldInterceptRequest(req.getUrl());
            }
        });
    }

    void openOutside(Uri u) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (Exception e) {
            toast("ما في تطبيق يفتح هالرابط");
        }
    }

    boolean has(String perm) {
        return checkSelfPermission(perm) == PackageManager.PERMISSION_GRANTED;
    }

    SharedPreferences prefs() {
        return getSharedPreferences("athar-native", MODE_PRIVATE);
    }

    void toast(String t) {
        main.post(() -> Toast.makeText(this, t, Toast.LENGTH_LONG).show());
    }

    static String stripSlash(String s) {
        return s.endsWith("/") ? s.substring(0, s.length() - 1) : s;
    }

    static String safeName(String n) {
        String s = n == null ? "" : n.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").trim();
        return s.isEmpty() ? "athar-file" : s;
    }

    String readAsset(String name) {
        try (InputStream in = getAssets().open(name)) {
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) b.write(buf, 0, n);
            return new String(b.toByteArray(), StandardCharsets.UTF_8);
        } catch (Exception e) {
            Log.e(TAG, "bridge.js missing", e);
            return "";
        }
    }
}
