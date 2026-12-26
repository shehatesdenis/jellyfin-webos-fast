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
import java.util.concurrent.TimeUnit;
import javax.net.ssl.*;
import okhttp3.Dns;
import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.dnsoverhttps.DnsOverHttps;

// The custom resolver and CA are scoped to this profile, never to the WebView,
// Android's trust store, the update feed or arbitrary URLs from the catalogue.
final class HomeProfile {
    private final String origin, pairing;
    private final OkHttpClient client;
    private Relay relay;
    final String settings;
    String endpoints;
    boolean persisted = true;

    static HomeProfile open(Context context, String embedded, String custom) throws Exception {
        SharedPreferences store = context.getSharedPreferences("home-v1", Context.MODE_PRIVATE);
        String data = store.getString("profile", null);
        if (!"null".equals(embedded.trim())) {
            JSONObject p = new JSONObject(embedded);
            int resource = context.getResources().getIdentifier("local_ca","raw",context.getPackageName());
            try (InputStream in = context.getResources().openRawResource(resource)) {
                byte[] cert = CertificateFactory.getInstance("X.509").generateCertificate(in).getEncoded();
                p.put("ca", Base64.encodeToString(cert, Base64.NO_WRAP));
            }
            data = p.toString();
        }
        if (data == null) return custom.isEmpty() ? null : new HomeProfile(new JSONObject(custom),false);
        JSONObject p = new JSONObject(data);
        // Migrate the original Home profile saved by 1.4.x and 1.5.0.
        if (p.has("jellyfin")) {
            p.put("jellyfinHost",new URL(p.getString("jellyfin")).getHost());
            p.put("pairHost",new URL(p.getString("pairing")).getHost());
            p.remove("jellyfin"); p.remove("pairing"); p.remove("local");
        }
        String ca = p.optString("ca");
        if (!ca.isEmpty() && !ca.startsWith("-----BEGIN"))
            p.put("ca","-----BEGIN CERTIFICATE-----\n"+ca+"\n-----END CERTIFICATE-----");
        HomeProfile home = new HomeProfile(custom.isEmpty() ? p : new JSONObject(custom), false);
        String seed = p.toString();
        if (!seed.equals(store.getString("profile",null)))
            home.persisted = store.edit().putString("profile",seed).commit();
        return home;
    }

    private static String host(String name) throws IOException {
        if (name.length()>259 || !name.matches("[A-Za-z0-9.-]+(:[1-9][0-9]{0,4})?") || name.contains(".."))
            throw new IOException("Invalid host");
        HttpUrl url = HttpUrl.get("https://"+name);
        return "https://"+url.host()+(url.port()==443 ? "" : ":"+url.port());
    }

    HomeProfile(JSONObject p, boolean probe) throws Exception {
        settings = p.toString();
        origin = host(p.getString("jellyfinHost"));
        pairing = p.optBoolean("authEnabled",true) && !p.optString("pairHost").isEmpty() ?
            host(p.getString("pairHost")) : null;
        OkHttpClient.Builder builder = new OkHttpClient.Builder().followRedirects(false)
            .connectTimeout(8,TimeUnit.SECONDS).readTimeout(30,TimeUnit.SECONDS);
        String pem = p.optString("ca");
        if (!pem.isEmpty()) {
            if (pem.length()>32768 || !pem.matches("-----BEGIN CERTIFICATE-----[A-Za-z0-9+/=\\r\\n]+-----END CERTIFICATE-----\\s*"))
                throw new IOException("Invalid CA");
            KeyStore keys = KeyStore.getInstance(KeyStore.getDefaultType());
            keys.load(null,null);
            keys.setCertificateEntry("home",CertificateFactory.getInstance("X.509")
                .generateCertificate(new ByteArrayInputStream(pem.getBytes("US-ASCII"))));
            TrustManagerFactory factory = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
            factory.init(keys);
            SSLContext ssl = SSLContext.getInstance("TLS");
            ssl.init(null, factory.getTrustManagers(), null);
            builder.sslSocketFactory(ssl.getSocketFactory(),(X509TrustManager)factory.getTrustManagers()[0]);
        }
        String mode = p.optString("dnsMode","system");
        if (mode.equals("udp")) {
            builder.dns(new PlainDns(p.getString("dns")));
        } else if (!mode.equals("system")) {
            HttpUrl endpoint = HttpUrl.get(p.getString("dns"));
            if (!endpoint.isHttps() || !endpoint.username().isEmpty() || !endpoint.password().isEmpty() ||
                    endpoint.query()!=null || endpoint.fragment()!=null || !mode.matches("auto|strict"))
                throw new IOException("Invalid DNS");
            if (endpoint.encodedPath().equals("/")) endpoint = endpoint.newBuilder().encodedPath("/dns-query").build();
            OkHttpClient transport = new OkHttpClient.Builder().followRedirects(false)
                .callTimeout(3200,TimeUnit.MILLISECONDS).build();
            Dns resolver = new DnsOverHttps.Builder().client(transport).url(endpoint).includeIPv6(false)
                .resolvePrivateAddresses(true).post(true).build();
            builder.dns(new Dns() {
                private long retryAt;
                @Override public synchronized List<InetAddress> lookup(String name) throws UnknownHostException {
                    if (System.currentTimeMillis() >= retryAt) {
                        try { return resolver.lookup(name); }
                        catch (UnknownHostException failure) {
                            if (probe || !mode.equals("auto")) throw failure;
                            retryAt = System.currentTimeMillis()+30000;
                        }
                    }
                    return Dns.SYSTEM.lookup(name);
                }
            });
        }
        client = builder.build();
        if (!probe) {
            if (!p.getString("server").matches("[a-f0-9]{32}")) throw new IOException("Invalid server");
            relay = new Relay();
            relay.start(20000, true);
            endpoints = new JSONObject().put("server",p.getString("server")).put("jellyfin",origin)
                .put("local",relay.base()).put("pairing",pairing).toString();
        }
    }

    OkHttpClient.Builder configureSocket(OkHttpClient.Builder builder, HttpUrl url) {
        if (url.isHttps() && origin.equals("https://" + url.host() + (url.port()==443 ? "" : ":"+url.port())))
            return client.newBuilder().pingInterval(20,TimeUnit.SECONDS);
        return builder;
    }

    void stop() { if (relay != null) relay.stop(); client.connectionPool().evictAll(); }

    okhttp3.Response check() throws IOException {
        return client.newCall(new Request.Builder().url(origin+"/System/Info/Public").build()).execute();
    }

    okhttp3.Response pair(String action, String body) throws IOException {
        if (pairing == null) throw new IOException();
        return client.newCall(new Request.Builder().url(pairing+"/v1/"+action)
            .header("Content-Type","application/json")
            .post(RequestBody.create(body.getBytes("UTF-8"),null)).build()).execute();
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
            okhttp3.Response incoming = null;
            try {
                String method = s.getMethod().name();
                if (!method.matches("GET|HEAD|POST|DELETE") || headers.containsKey("transfer-encoding"))
                    return reject(Response.Status.BAD_REQUEST);
                int length = Integer.parseInt(headers.containsKey("content-length") ? headers.get("content-length") : "0");
                if (length<0 || length>2097152 || (length>0 && !method.equals("POST") && !method.equals("DELETE")))
                    return reject(Response.Status.BAD_REQUEST);
                String path = new URI(null,null,s.getUri().substring(prefix.length()),null).toASCIIString();
                if (s.getQueryParameterString()!=null) path += "?" + s.getQueryParameterString();
                Request.Builder request = new Request.Builder().url(origin+path).header("Accept-Encoding","identity");
                for (String name : new String[]{"authorization","x-emby-authorization","x-emby-token","x-mediabrowser-token",
                        "range","if-range","content-type","accept","accept-language","if-none-match"})
                    if (headers.containsKey(name)) request.header(name,headers.get(name));
                RequestBody payload = null;
                if (length>0 || method.equals("POST")) {
                    byte[] data = new byte[length];
                    new DataInputStream(s.getInputStream()).readFully(data);
                    payload = RequestBody.create(data,null);
                }
                incoming = client.newCall(request.method(method,payload).build()).execute();
                int code = incoming.code();
                Response.Status status = Response.Status.lookup(code);
                if (status==null || (code>=300 && code<400 && code!=304)) throw new IOException();
                InputStream stream = incoming.body().byteStream();
                long size = incoming.body().contentLength();
                Response r = size<0 ? newChunkedResponse(status,incoming.header("Content-Type"),stream) :
                    newFixedLengthResponse(status,incoming.header("Content-Type"),stream,size);
                for (String name : new String[]{"Content-Range","Accept-Ranges","Cache-Control","ETag","Last-Modified"})
                    if (incoming.header(name)!=null) r.addHeader(name,incoming.header(name));
                return cors(r);
            } catch (Exception e) {
                if (incoming!=null) incoming.close();
                return reject(Response.Status.INTERNAL_ERROR);
            }
        }
    }
}
