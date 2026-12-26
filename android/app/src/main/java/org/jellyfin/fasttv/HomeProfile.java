// SPDX-License-Identifier: MPL-2.0
package org.jellyfin.fasttv;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Base64;
import fi.iki.elonen.NanoHTTPD;
import org.json.JSONObject;
import java.io.*;
import java.net.*;
import java.security.*;
import java.security.cert.CertificateFactory;
import java.util.*;
import javax.net.ssl.*;

// A Home install seeds private app storage. A later generic APK no longer has
// the resource trust anchor, so only its two saved hosts use this TLS context.
final class HomeProfile {
    private final String origin, pairing;
    private final SSLSocketFactory tls;
    private final X509TrustManager trust;
    private final Relay relay;
    final String endpoints;
    final boolean persisted;

    static HomeProfile open(Context context, String embedded) throws Exception {
        SharedPreferences store = context.getSharedPreferences("home-v1", Context.MODE_PRIVATE);
        String data = store.getString("profile", null);
        boolean bundled = !"null".equals(embedded.trim());
        boolean saved = true;
        if (bundled) {
            JSONObject p = new JSONObject(embedded);
            int resource = context.getResources().getIdentifier("local_ca","raw",context.getPackageName());
            try (InputStream in = context.getResources().openRawResource(resource)) {
                byte[] cert = CertificateFactory.getInstance("X.509").generateCertificate(in).getEncoded();
                p.put("ca", Base64.encodeToString(cert, Base64.NO_WRAP));
            }
            String seed = p.toString();
            if (!seed.equals(data)) saved = store.edit().putString("profile",seed).commit();
            data = seed;
        }
        return data == null ? null : new HomeProfile(new JSONObject(data), bundled, saved);
    }

    private HomeProfile(JSONObject p, boolean bundled, boolean saved) throws Exception {
        persisted = saved;
        origin = p.getString("jellyfin");
        pairing = p.getString("pairing");
        if (!origin.matches("https://[a-zA-Z0-9.-]+") || !pairing.matches("https://[a-zA-Z0-9.-]+"))
            throw new IOException("Invalid profile");
        byte[] der = Base64.decode(p.getString("ca"),Base64.DEFAULT);
        p.remove("ca");
        KeyStore keys = KeyStore.getInstance(KeyStore.getDefaultType());
        keys.load(null,null);
        keys.setCertificateEntry("home",CertificateFactory.getInstance("X.509")
            .generateCertificate(new ByteArrayInputStream(der)));
        TrustManagerFactory factory = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
        factory.init(keys);
        SSLContext ssl = SSLContext.getInstance("TLS");
        ssl.init(null, factory.getTrustManagers(), null);
        trust = (X509TrustManager)factory.getTrustManagers()[0];
        tls = ssl.getSocketFactory();
        relay = bundled ? null : new Relay();
        if (relay != null) {
            relay.start(20000, true);
            p.put("local",relay.base());
        }
        endpoints = p.toString();
    }

    void configureSocket(okhttp3.OkHttpClient.Builder builder, okhttp3.HttpUrl url) {
        if (url.isHttps() && url.port() == 443 && origin.equals("https://" + url.host()))
            builder.sslSocketFactory(tls, trust);
    }

    void stop() { if (relay != null) relay.stop(); }
    HttpsURLConnection pair(String action) throws IOException { return connect(pairing, "/v1/" + action); }
    private HttpsURLConnection connect(String base, String path) throws IOException {
        HttpsURLConnection c = (HttpsURLConnection)new URL(base + path).openConnection();
        c.setSSLSocketFactory(tls);
        c.setInstanceFollowRedirects(false);
        c.setConnectTimeout(10000);
        c.setReadTimeout(30000);
        return c;
    }

    // Only the catalogue can use this ephemeral loopback path. No open proxy,
    // cookies, external redirects or system-wide trust changes.
    private final class Relay extends NanoHTTPD {
        private final String prefix = "/" + UUID.randomUUID().toString();
        private final String app = "https://appassets.androidplatform.net";
        Relay() { super("127.0.0.1",0); }
        String base() { return "http://127.0.0.1:" + getListeningPort() + prefix; }
        private Response cors(Response response) {
            response.addHeader("Access-Control-Allow-Origin",app);
            response.addHeader("Access-Control-Allow-Private-Network","true");
            response.addHeader("Access-Control-Allow-Headers","Authorization, Content-Type, Range");
            response.addHeader("Access-Control-Allow-Methods","GET, HEAD, POST, DELETE, OPTIONS");
            response.addHeader("Referrer-Policy","no-referrer");
            return response;
        }
        private Response reject(Response.Status status) {
            Response r = newFixedLengthResponse(status,"text/plain","");
            r.closeConnection(true);
            return r;
        }
        @Override public Response serve(IHTTPSession s) {
            Map<String,String> headers = s.getHeaders();
            String from = headers.get("origin");
            if (!("127.0.0.1:"+getListeningPort()).equals(headers.get("host")) ||
                (from != null && !app.equals(from) && !("http://"+headers.get("host")).equals(from)) ||
                !s.getUri().startsWith(prefix+"/")) return reject(Response.Status.FORBIDDEN);
            if (s.getMethod()==Method.OPTIONS) return cors(newFixedLengthResponse(Response.Status.NO_CONTENT,"text/plain",""));
            HttpsURLConnection c = null;
            try {
                String method = s.getMethod().name();
                if (!method.matches("GET|HEAD|POST|DELETE") || headers.containsKey("transfer-encoding"))
                    return reject(Response.Status.BAD_REQUEST);
                int length = Integer.parseInt(headers.containsKey("content-length") ? headers.get("content-length") : "0");
                if (length<0 || length>2097152 || (length>0 && !method.equals("POST") && !method.equals("DELETE")))
                    return reject(Response.Status.BAD_REQUEST);
                String path = new URI(null,null,s.getUri().substring(prefix.length()),null).toASCIIString();
                if (s.getQueryParameterString()!=null) path += "?" + s.getQueryParameterString();
                c = connect(origin,path);
                c.setRequestMethod(method);
                for (String name : new String[]{"authorization","x-emby-authorization","x-emby-token","x-mediabrowser-token",
                        "range","if-range","content-type","accept","accept-language","if-none-match"})
                    if (headers.containsKey(name)) c.setRequestProperty(name,headers.get(name));
                c.setRequestProperty("Accept-Encoding","identity");
                if (length>0) {
                    c.setDoOutput(true);
                    c.setFixedLengthStreamingMode(length);
                    try (OutputStream out = c.getOutputStream()) {
                        byte[] bytes = new byte[8192];
                        while (length>0) {
                            int n = s.getInputStream().read(bytes,0,Math.min(length,bytes.length));
                            if (n<0) throw new EOFException();
                            out.write(bytes,0,n);
                            length-=n;
                        }
                    }
                }
                int code = c.getResponseCode();
                Response.Status status = Response.Status.lookup(code);
                if (status==null || (code>=300 && code<400 && code!=304)) throw new IOException();
                InputStream body = code>=400 ? c.getErrorStream() : c.getInputStream();
                final HttpsURLConnection connection = c;
                InputStream stream = new FilterInputStream(body==null ? new ByteArrayInputStream(new byte[0]) : body) {
                    @Override public void close() throws IOException {
                        try { super.close(); } finally { connection.disconnect(); }
                    }
                };
                long size = c.getContentLengthLong();
                Response r = size<0 ? newChunkedResponse(status,c.getContentType(),stream) :
                    newFixedLengthResponse(status,c.getContentType(),stream,size);
                for (String name : new String[]{"Content-Range","Accept-Ranges","Cache-Control","ETag","Last-Modified"})
                    if (c.getHeaderField(name)!=null) r.addHeader(name,c.getHeaderField(name));
                return cors(r);
            } catch (Exception e) {
                if (c!=null) c.disconnect();
                return reject(Response.Status.INTERNAL_ERROR);
            }
        }
    }
}
