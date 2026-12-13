package com.schedscan.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.IOException;
import java.io.InputStream;

/**
 * Hosts the bundled page (assets/www) in a full-screen WebView. Works offline; the text reader runs inside the page.
 * Adds what a plain WebView lacks: a photo picker / camera for the page's file inputs, and a bridge
 * (window.AndroidApp) so a saved schedule also drives the reminders and the widget.
 */
public class MainActivity extends Activity {
    private static final String HOST = "appassets.local";
    private static final int NIGHT = 0xFF0a0708;
    private static final int REQ_PICK = 11, REQ_CAMERA = 12;
    private WebView web;
    private ValueCallback<Uri[]> pending;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Window w = getWindow();
        w.setStatusBarColor(NIGHT);
        w.setNavigationBarColor(0xFF0E0A0B);

        web = new WebView(this);
        web.setBackgroundColor(NIGHT);
        web.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);       // the picked/captured photo arrives as a content:// URI
        s.setTextZoom(100);
        s.setSupportZoom(false);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (!HOST.equals(u.getHost())) {
                    return new WebResourceResponse("text/plain", "utf-8", 403, "Blocked", null, null);
                }
                String path = u.getPath();
                if (path == null || path.equals("/") || path.isEmpty()) path = "/index.html";
                try {
                    InputStream in = getAssets().open("www" + path);
                    return new WebResourceResponse(mime(path), null, in);
                } catch (IOException e) {
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, null);
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                return !HOST.equals(req.getUrl().getHost());
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (pending != null) pending.onReceiveValue(null);
                pending = callback;
                if (params.isCaptureEnabled() && openCamera()) return true;
                try {
                    Intent pick = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*");
                    startActivityForResult(Intent.createChooser(pick, "Choose your schedule picture"), REQ_PICK);
                } catch (ActivityNotFoundException e) {
                    pending = null;
                    return false;
                }
                return true;
            }
        });

        web.addJavascriptInterface(new Bridge(this), "AndroidApp");
        setContentView(web);

        AlarmReceiver.ensureChannel(this);
        Scheduler.scheduleAll(this);
        ScheduleWidget.updateAll(this);
        if (state == null || web.restoreState(state) == null) {
            web.loadUrl("https://" + HOST + "/index.html");
        }
    }

    private boolean openCamera() {
        Uri out = PhotoProvider.newCaptureUri(this);
        Intent cam = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, out)
                .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        cam.setClipData(ClipData.newRawUri("", out));
        try {
            startActivityForResult(cam, REQ_CAMERA);
            return true;
        } catch (ActivityNotFoundException | SecurityException e) {
            return false;
        }
    }

    @Override
    protected void onActivityResult(int req, int result, Intent data) {
        if (pending == null) { super.onActivityResult(req, result, data); return; }
        Uri[] value = null;
        if (result == RESULT_OK) {
            if (req == REQ_CAMERA) {
                if (PhotoProvider.captureFile(this).length() > 0) value = new Uri[]{PhotoProvider.currentUri()};
            } else if (data != null && data.getData() != null) {
                value = new Uri[]{data.getData()};
            }
        }
        pending.onReceiveValue(value);
        pending = null;
    }

    /** window.AndroidApp — called by the page. */
    static final class Bridge {
        private final Context app;
        private final Activity act;
        Bridge(Activity a) { act = a; app = a.getApplicationContext(); }

        @JavascriptInterface
        public String loadSchedule() {
            return Schedule.prefs(app).getString(Schedule.KEY_FULL, "");
        }

        @JavascriptInterface
        public void saveSchedule(String full, String payload) {
            SharedPreferences.Editor e = Schedule.prefs(app).edit();
            e.putString(Schedule.KEY_FULL, full == null ? "" : full);
            e.putString(Schedule.KEY_PAYLOAD, payload == null ? "" : payload);
            e.commit();
            Schedule.invalidate();
            act.runOnUiThread(new Runnable() {
                @Override public void run() {
                    Scheduler.scheduleAll(app);
                    ScheduleWidget.updateAll(app);
                    // Ask for notification permission once there is something to remind about (Android 13+).
                    if (Build.VERSION.SDK_INT >= 33 && !Schedule.isEmpty(app)
                            && act.checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
                        act.requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 7);
                    }
                }
            });
        }
    }

    private static String mime(String path) {
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".js")) return "text/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".jpg") || path.endsWith(".jpeg")) return "image/jpeg";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".woff2")) return "font/woff2";
        if (path.endsWith(".wasm")) return "application/wasm";
        return "application/octet-stream";   // includes the gzipped OCR language data, unpacked by the page
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    public void onBackPressed() {
        // Let the page close dialogs / leave the scan flow / return to Today first; close the app only after that.
        web.evaluateJavascript("window.appBack ? window.appBack() : false", new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String handled) {
                if (!"true".equals(handled)) finish();
            }
        });
    }

    @Override
    protected void onDestroy() {
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
