// SPDX-License-Identifier: MPL-2.0
package org.jellyfin.fasttv;

import android.app.Activity;
import android.graphics.Color;
import android.net.Uri;
import android.os.*;
import android.view.*;
import android.view.inputmethod.InputMethodManager;
import android.webkit.*;
import android.widget.*;
import androidx.media3.common.*;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.ui.PlayerView;
import androidx.webkit.WebViewAssetLoader;
import org.json.JSONObject;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.*;

public final class MainActivity extends Activity {
    private final ExecutorService io = Executors.newFixedThreadPool(3);
    private final Handler ui = new Handler(Looper.getMainLooper());
    private FrameLayout root;
    private WebView catalogue, fullWeb;
    private PlayerView surface;
    private TextView bar, skip;
    private ExoPlayer player;
    private int ticket;
    private String profile = "null";
    private volatile HomeProfile home;
    private String embedded = "null";
    private volatile boolean profileReady;
    private Updates updater;
    private WebSocket syncSocket;
    private int syncId;
    private boolean foreground;
    private final Runnable hide = () -> bar.setVisibility(View.GONE);
    private final Runnable tick = new Runnable() {
        public void run() {
            if (player == null) return;
            if (player.isPlaying()) report("timeupdate");
            ui.postDelayed(this, 500);
        }
    };

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        root = new FrameLayout(this);
        setContentView(root);
        catalogue = browser();
        catalogue.getSettings().setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        WebViewAssetLoader assets = new WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this)).build();
        catalogue.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return assets.shouldInterceptRequest(r.getUrl());
            }
        });
        try (InputStream in = getResources().openRawResource(R.raw.profile)) {
            embedded = read(in);
        } catch (Exception e) {
            Toast.makeText(this, "Не удалось восстановить профиль. Установите домашнюю сборку поверх текущей.", Toast.LENGTH_LONG).show();
        }
        updater = new Updates(this, io, (id,result) -> ui.post(() -> js("updates.android(" + id + "," + result + ")")));
        catalogue.addJavascriptInterface(new Bridge(), "FastTV");
        surface = new PlayerView(this);
        surface.setUseController(false);
        surface.setVisibility(View.GONE);
        root.addView(surface);
        bar = label(Gravity.BOTTOM);
        skip = label(Gravity.TOP);
        skip.setOnClickListener(v -> js("window.androidKey && androidKey(38,false)"));
        catalogue.requestFocus();
        catalogue.loadUrl("https://appassets.androidplatform.net/assets/index.html");
    }

    private WebView browser() {
        WebView v = new WebView(this);
        v.setBackgroundColor(Color.BLACK);
        WebSettings settings = v.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        root.addView(v);
        return v;
    }

    private TextView label(int gravity) {
        TextView t = new TextView(this);
        t.setTextColor(Color.WHITE);
        t.setTextSize(19);
        t.setGravity(Gravity.CENTER);
        t.setBackgroundColor(0xbb000000);
        t.setPadding(20, 20, 20, 20);
        t.setVisibility(View.GONE);
        root.addView(t, new FrameLayout.LayoutParams(-1, -2, gravity));
        return t;
    }

    private void js(String script) {
        if (!isDestroyed()) catalogue.evaluateJavascript(script, null);
    }

    @Override public boolean dispatchKeyEvent(KeyEvent e) {
        if (fullWeb != null) return super.dispatchKeyEvent(e);
        int code = switch (e.getKeyCode()) {
            case KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_ESCAPE -> 461;
            case KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> 13;
            case KeyEvent.KEYCODE_DPAD_LEFT -> 37;
            case KeyEvent.KEYCODE_DPAD_UP -> 38;
            case KeyEvent.KEYCODE_DPAD_RIGHT -> 39;
            case KeyEvent.KEYCODE_DPAD_DOWN -> 40;
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> 179;
            case KeyEvent.KEYCODE_MEDIA_PLAY -> 415;
            case KeyEvent.KEYCODE_MEDIA_PAUSE -> 19;
            case KeyEvent.KEYCODE_MEDIA_STOP -> 413;
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> 417;
            case KeyEvent.KEYCODE_MEDIA_REWIND -> 412;
            case KeyEvent.KEYCODE_PROG_RED -> 403;
            case KeyEvent.KEYCODE_PROG_GREEN -> 404;
            default -> 0;
        };
        if (code == 0) return super.dispatchKeyEvent(e);
        if (e.getAction() == KeyEvent.ACTION_DOWN)
            js("window.androidKey && androidKey(" + code + "," + (e.getRepeatCount() > 0) + ")");
        return true;
    }

    @Override public void onBackPressed() {
        if (fullWeb == null) { js("androidKey(461,false)"); return; }
        if (fullWeb.canGoBack()) { fullWeb.goBack(); return; }
        root.removeView(fullWeb);
        fullWeb.destroy();
        fullWeb = null;
        catalogue.requestFocus();
    }

    private void report(String event) {
        if (player == null) return;
        js("window.androidPlayback && androidPlayback(" + ticket + ",'" + event + "',"
            + player.getCurrentPosition() + "," + Math.max(0, player.getDuration()) + ")");
    }

    private void release() {
        ui.removeCallbacks(tick);
        ui.removeCallbacks(hide);
        surface.setKeepScreenOn(false);
        surface.setPlayer(null);
        if (player != null) player.release();
        player = null;
        surface.setVisibility(View.GONE);
        hide.run();
        skip.setVisibility(View.GONE);
    }

    private void begin(int id, Uri url, long start) {
        release();
        ticket = id;
        player = new ExoPlayer.Builder(this).build();
        player.setAudioAttributes(AudioAttributes.DEFAULT, true);
        surface.setPlayer(player);
        surface.setVisibility(View.VISIBLE);
        player.addListener(new Player.Listener() {
            @Override public void onIsPlayingChanged(boolean active) {
                surface.setKeepScreenOn(active);
                if (active) report("playing");
            }
            @Override public void onPlayWhenReadyChanged(boolean ready, int reason) {
                if (!ready) report("pause");
            }
            @Override public void onPlaybackStateChanged(int state) {
                if (state == Player.STATE_BUFFERING) report("waiting");
                if (state == Player.STATE_READY) report("canplay");
                if (state == Player.STATE_ENDED) report("ended");
            }
            @Override public void onPositionDiscontinuity(Player.PositionInfo before, Player.PositionInfo after, int reason) {
                if (reason == Player.DISCONTINUITY_REASON_SEEK) report("seeked");
            }
            @Override public void onPlayerError(PlaybackException error) { report("error"); }
        });
        player.setMediaItem(MediaItem.fromUri(url), start);
        player.prepare();
        if (foreground) player.play();
        ui.post(tick);
    }

    private static boolean http(Uri u) {
        return ("https".equals(u.getScheme()) || "http".equals(u.getScheme())) && u.getHost() != null;
    }

    private static String read(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[4096];
        for (int n; (n = in.read(buffer)) != -1;) {
            if (out.size() + n > 262144) throw new IOException();
            out.write(buffer, 0, n);
        }
        return out.toString("UTF-8");
    }

    private final class Bridge {
        @JavascriptInterface public void syncOpen(int id, String address) {
            ui.post(() -> {
                if (syncSocket != null) syncSocket.cancel();
                syncId = id;
                try {
                    Request request = new Request.Builder().url(address).build();
                    OkHttpClient.Builder client = new OkHttpClient.Builder().followRedirects(false)
                        .pingInterval(20, TimeUnit.SECONDS);
                    if (home != null) client = home.configureSocket(client, request.url());
                    syncSocket = client.build().newWebSocket(request, new WebSocketListener() {
                        private void event(String type, String data) {
                            ui.post(() -> js("androidSync(" + id + ",'" + type + "'," + JSONObject.quote(data) + ")"));
                        }
                        @Override public void onOpen(WebSocket ws, Response r) { event("open",""); }
                        @Override public void onMessage(WebSocket ws, String text) { event("message",text); }
                        @Override public void onClosing(WebSocket ws, int code, String reason) { ws.close(1000,null); }
                        @Override public void onClosed(WebSocket ws, int code, String reason) { event("close",""); }
                        @Override public void onFailure(WebSocket ws, Throwable e, Response r) { event("close",""); }
                    });
                } catch (IllegalArgumentException ex) { js("androidSync(" + id + ",'close','')"); }
            });
        }
        @JavascriptInterface public void syncSend(int id, String text) {
            ui.post(() -> { if (syncId == id && syncSocket != null) syncSocket.send(text); });
        }
        @JavascriptInterface public void syncClose(int id) {
            ui.post(() -> {
                if (syncId != id || syncSocket == null) return;
                syncSocket.close(1000,null);
                syncSocket = null;
            });
        }
        @JavascriptInterface public boolean profileSaved() { return profileReady; }
        @JavascriptInterface public void checkUpdate(int id) { updater.check(id); }
        @JavascriptInterface public void installUpdate(String version, int id) {
            ui.post(() -> {
                if (profileReady && foreground) updater.install(version,id);
                else js("updates.android(" + id + ",{profileError:true})");
            });
        }
        @JavascriptInterface public String profile() { return profile; }
        @JavascriptInterface public String version() { return getString(R.string.fast_version); }
        @JavascriptInterface public void exit() { ui.post(MainActivity.this::finish); }
        @JavascriptInterface public void keyboard() {
            ui.post(() -> getSystemService(InputMethodManager.class).showSoftInput(catalogue, 0));
        }
        @JavascriptInterface public void web(String url) {
            if (!http(Uri.parse(url))) return;
            ui.post(() -> {
                if (fullWeb != null) return;
                fullWeb = browser(); // Never expose the local bridge to a server page.
                fullWeb.setWebViewClient(new WebViewClient());
                fullWeb.requestFocus();
                fullWeb.loadUrl(url);
            });
        }
        @JavascriptInterface public void play(int id, String url, long start) {
            Uri uri = Uri.parse(url);
            if (http(uri)) ui.post(() -> begin(id, uri, start));
        }
        @JavascriptInterface public void pause(int id, boolean pause) {
            ui.post(() -> { if (id == ticket && player != null) player.setPlayWhenReady(!pause && foreground); });
        }
        @JavascriptInterface public void seek(int id, long pos) {
            ui.post(() -> { if (id == ticket && player != null) player.seekTo(pos); });
        }
        @JavascriptInterface public void stop(int id) { ui.post(() -> { if (id == ticket) release(); }); }
        @JavascriptInterface public void caption(String text, boolean paused) {
            ui.post(() -> {
                if (player == null) return;
                bar.setText(text);
                bar.setVisibility(View.VISIBLE);
                ui.removeCallbacks(hide);
                if (!paused) ui.postDelayed(hide, 3000);
            });
        }
        @JavascriptInterface public void skipLabel(String text) {
            ui.post(() -> {
                skip.setText(text);
                skip.setVisibility(!text.isEmpty() && player != null ? View.VISIBLE : View.GONE);
            });
        }
        @JavascriptInterface public void reloadCatalogue() {
            ui.post(() -> { if (!isDestroyed()) catalogue.reload(); });
        }
        @JavascriptInterface public String configure(String custom) {
            try {
                HomeProfile next = HomeProfile.open(MainActivity.this,embedded,custom);
                HomeProfile old = home;
                home = next;
                profile = next == null ? "null" : next.endpoints;
                profileReady = next == null || next.persisted;
                if (old != null) old.stop();
                return next == null ? "null" : next.settings;
            } catch (Exception ex) { profileReady = false; return ""; }
        }
        @JavascriptInterface public void checkProfile(int id, String json) {
            io.execute(() -> {
                String result = "{error:'profile'}";
                try {
                    HomeProfile candidate = new HomeProfile(new JSONObject(json),true);
                    try (Response response = candidate.check()) {
                        result = "{error:'server'}";
                        if (response.isSuccessful()) {
                            String server = new JSONObject(read(response.body().byteStream())).getString("Id");
                            result = "{server:"+JSONObject.quote(server)+"}";
                        }
                    } catch (UnknownHostException ex) { result = "{error:'dns'}"; }
                    catch (IOException ex) { result = "{error:'network'}"; }
                    finally { candidate.stop(); }
                } catch (Exception ignored) { }
                String script = "androidReply("+id+","+result+")";
                ui.post(() -> js(script));
            });
        }
        @JavascriptInterface public void pair(int id, String action, String body) {
            HomeProfile selected = home;
            io.execute(() -> {
                String response = "null";
                try {
                    if (!action.matches("new|poll|cancel") || selected == null) throw new IOException();
                    try (Response r = selected.pair(action, body)) {
                        if (r.code()==200) response = new JSONObject(read(r.body().byteStream())).toString();
                    }
                } catch (Exception ignored) { }
                String result = "androidReply(" + id + "," + response + ")";
                ui.post(() -> js(result));
            });
        }
        @JavascriptInterface public void discover() {
            io.execute(() -> {
                try (DatagramSocket socket = new DatagramSocket()) {
                    socket.setBroadcast(true);
                    socket.setSoTimeout(1800);
                    byte[] query = "who is JellyfinServer?".getBytes(StandardCharsets.UTF_8);
                    socket.send(new DatagramPacket(query, query.length, InetAddress.getByName("255.255.255.255"), 7359));
                    long end = SystemClock.elapsedRealtime() + 3000;
                    while (SystemClock.elapsedRealtime() < end) {
                        DatagramPacket packet = new DatagramPacket(new byte[4096], 4096);
                        socket.receive(packet);
                        try {
                            JSONObject s = new JSONObject(new String(packet.getData(), 0, packet.getLength(), StandardCharsets.UTF_8));
                            if (!http(Uri.parse(s.getString("Address"))) || !s.has("Id")) continue;
                            String value = s.toString();
                            ui.post(() -> js("androidServer(" + value + ")"));
                        } catch (org.json.JSONException ignored) { }
                    }
                } catch (IOException ignored) { /* Manual entry stays available. */ }
            });
        }
    }

    @Override protected void onResume() { super.onResume(); foreground = true; }
    @Override protected void onPause() {
        foreground = false;
        if (player != null) player.pause();
        super.onPause();
    }
    @Override protected void onDestroy() {
        if (syncSocket != null) syncSocket.cancel();
        io.shutdownNow();
        if (home != null) home.stop();
        release();
        if (fullWeb != null) fullWeb.destroy();
        catalogue.destroy();
        super.onDestroy();
    }
}
