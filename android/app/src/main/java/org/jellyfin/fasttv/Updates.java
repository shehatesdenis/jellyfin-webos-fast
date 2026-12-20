// SPDX-License-Identifier: MPL-2.0
package org.jellyfin.fasttv;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.*;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.util.Base64;
import androidx.core.content.FileProvider;
import org.json.JSONObject;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.security.spec.X509EncodedKeySpec;
import java.util.Arrays;
import java.util.concurrent.Executor;
import java.util.concurrent.atomic.AtomicBoolean;

final class Updates {
    private static final String REPO = "shehatesdenis/jellyfin-webos-fast";
    private static final String FEED = "https://raw.githubusercontent.com/" + REPO + "/main/updates.json";
    private final Activity activity;
    private final Executor io;
    private final AtomicBoolean busy = new AtomicBoolean();
    interface Callback { void send(String result); }
    private final Callback callback;

    Updates(Activity activity, Executor io, Callback callback) {
        this.activity = activity;
        this.io = io;
        this.callback = callback;
    }

    private HttpURLConnection connect(String address) throws IOException {
        URL url = new URL(address);
        for (int i=0;i<5;i++) {
            if (!"https".equals(url.getProtocol()) || !("github.com".equals(url.getHost()) ||
                    url.getHost().endsWith(".githubusercontent.com"))) throw new IOException();
            HttpURLConnection c = (HttpURLConnection) url.openConnection();
            c.setConnectTimeout(10000);
            c.setReadTimeout(20000);
            c.setInstanceFollowRedirects(false);
            c.setUseCaches(false);
            int code = c.getResponseCode();
            if (code==200) return c;
            String location = c.getHeaderField("Location");
            c.disconnect();
            if (code<300 || code>=400 || location==null) throw new IOException();
            url = new URL(url,location);
        }
        throw new IOException();
    }
    private static String small(InputStream in) throws IOException {
        try (InputStream input = in) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[2048];
            int n;
            while ((n=input.read(buf))!=-1) {
                if (out.size()+n>16384) throw new IOException();
                out.write(buf,0,n);
            }
            return out.toString("UTF-8");
        }
    }
    private JSONObject release() throws Exception {
        HttpURLConnection c = connect(FEED);
        try {
            JSONObject envelope = new JSONObject(small(c.getInputStream()));
            String text = envelope.getString("payload");
            String pem = small(activity.getAssets().open("update-public.pem.txt"))
                .replace("-----BEGIN PUBLIC KEY-----","").replace("-----END PUBLIC KEY-----","");
            PublicKey key = KeyFactory.getInstance("RSA").generatePublic(
                new X509EncodedKeySpec(Base64.decode(pem,Base64.DEFAULT)));
            java.security.Signature verifier = java.security.Signature.getInstance("SHA256withRSA");
            verifier.initVerify(key);
            verifier.update(text.getBytes(StandardCharsets.UTF_8));
            if (!verifier.verify(Base64.decode(envelope.getString("signature"),Base64.DEFAULT)))
                throw new GeneralSecurityException();
            JSONObject item = new JSONObject(text).getJSONObject("android");
            if (!item.getString("version").matches("[0-9]{1,5}\\.[0-9]{1,5}\\.[0-9]{1,5}") ||
                    !item.getString("sha256").matches("[0-9a-f]{64}")) throw new IOException();
            return item;
        } finally { c.disconnect(); }
    }
    private void finish(String json) {
        busy.set(false);
        callback.send(json);
    }
    private void fail() { finish("{error:true}"); }
    void check() {
        if (!busy.compareAndSet(false,true)) { callback.send("{busy:true}"); return; }
        io.execute(() -> {
            try { finish("{version:" + JSONObject.quote(release().getString("version")) + "}"); }
            catch (Exception e) { fail(); }
        });
    }
    void install(String version) {
        if (!busy.compareAndSet(false,true)) { callback.send("{busy:true}"); return; }
        try {
            if (Build.VERSION.SDK_INT>=26 && !activity.getPackageManager().canRequestPackageInstalls()) {
                activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:"+activity.getPackageName())));
                finish("{permission:true}");
                return;
            }
        } catch (Exception e) { fail(); return; }
        io.execute(() -> {
            try {
                JSONObject release = release();
                if (!release.getString("version").equals(version)) throw new IOException();
                File file = download(version,release.getString("sha256"));
                validate(file,version);
                activity.runOnUiThread(() -> {
                    try {
                        if (activity.isDestroyed() || activity.isFinishing()) { fail(); return; }
                        Uri uri = FileProvider.getUriForFile(activity,activity.getPackageName()+".updates",file);
                        Intent install = new Intent(Intent.ACTION_VIEW)
                            .setDataAndType(uri,"application/vnd.android.package-archive")
                            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        activity.startActivity(install);
                        finish("{installer:true}");
                    } catch (Exception e) { fail(); }
                });
            } catch (Exception e) { fail(); }
        });
    }
    private File download(String version,String hash) throws Exception {
        File dir = new File(activity.getCacheDir(),"updates");
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException();
        File file = new File(dir,"release.apk");
        HttpURLConnection c = connect("https://github.com/"+REPO+"/releases/download/android-tv-v"+
            version+"/Jellyfin-Fast-Android-TV-"+version+".apk");
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream in=c.getInputStream(); OutputStream out=new FileOutputStream(file)) {
            long length=c.getContentLengthLong(), total=0;
            int n, last=-1;
            byte[] buf=new byte[32768];
            while ((n=in.read(buf))!=-1) {
                total+=n;
                if (total>64000000 || Thread.currentThread().isInterrupted()) throw new IOException();
                digest.update(buf,0,n);
                out.write(buf,0,n);
                int progress = length>0 ? (int)(100*total/length) : 0;
                if (progress>=last+5) { callback.send("{progress:"+progress+"}"); last=progress; }
            }
        } finally { c.disconnect(); }
        StringBuilder actual=new StringBuilder();
        for (byte b:digest.digest()) actual.append(String.format("%02x",b & 255));
        if (!hash.equals(actual.toString())) throw new GeneralSecurityException();
        return file;
    }
    @SuppressWarnings("deprecation")
    private void validate(File file,String version) throws Exception {
        PackageManager pm=activity.getPackageManager();
        PackageInfo here=pm.getPackageInfo(activity.getPackageName(),PackageManager.GET_SIGNATURES);
        PackageInfo next=pm.getPackageArchiveInfo(file.getPath(),PackageManager.GET_SIGNATURES);
        if (next==null || !here.packageName.equals(next.packageName) || next.versionCode<=here.versionCode ||
            !version.equals(next.versionName) || here.signatures==null || here.signatures.length==0 ||
            !Arrays.equals(here.signatures,next.signatures)) throw new GeneralSecurityException();
    }
}
