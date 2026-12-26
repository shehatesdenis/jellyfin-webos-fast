// SPDX-License-Identifier: MPL-2.0
package org.jellyfin.fasttv;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.*;
import okhttp3.Dns;

// Explicit UDP resolver for the configured media and QR hosts. The returned
// IPv4 address is only used to connect. OkHttp still verifies the original name.
final class PlainDns implements Dns {
    private final InetAddress server;
    private final SecureRandom random = new SecureRandom();
    private final Map<String,Entry> cache = new HashMap<>();

    private static final class Entry {
        final InetAddress address;
        final long expires;
        Entry(InetAddress address, long ttl) {
            this.address = address;
            expires = System.nanoTime() + Math.min(ttl,300) * 1000000000L;
        }
    }

    PlainDns(String ip) throws IOException {
        if (!ip.matches("[0-9]{1,3}(\\.[0-9]{1,3}){3}")) throw new IOException("IPv4 required");
        String[] parts = ip.split("\\.");
        byte[] bytes = new byte[4];
        for (int i=0; i<4; i++) {
            int value = Integer.parseInt(parts[i]);
            if (value>255 || !Integer.toString(value).equals(parts[i])) throw new IOException("Invalid IPv4");
            bytes[i] = (byte)value;
        }
        server = InetAddress.getByAddress(bytes);
    }

    @Override public synchronized List<InetAddress> lookup(String name) throws UnknownHostException {
        Entry entry = cache.get(name);
        if (entry==null || System.nanoTime() >= entry.expires) {
            try {
                byte[] query = question(name,random.nextInt(65536));
                try (DatagramSocket socket = new DatagramSocket()) {
                    socket.connect(server,53);
                    socket.setSoTimeout(3200);
                    socket.send(new DatagramPacket(query,query.length,server,53));
                    DatagramPacket packet = new DatagramPacket(new byte[4096],4096);
                    socket.receive(packet);
                    entry = answer(query,packet.getData(),packet.getLength());
                }
                cache.put(name,entry);
            } catch (IOException e) {
                UnknownHostException failure = new UnknownHostException("DNS lookup failed");
                failure.initCause(e);
                throw failure;
            }
        }
        return Collections.singletonList(entry.address);
    }

    private static byte[] question(String host, int id) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        DataOutputStream out = new DataOutputStream(bytes);
        out.writeShort(id);
        out.writeShort(0x0100);
        out.writeShort(1);
        out.write(new byte[6]);
        for (String part : host.split("\\.")) {
            if (part.isEmpty() || part.length()>63) throw new IOException();
            out.writeByte(part.length());
            out.write(part.getBytes(StandardCharsets.US_ASCII));
        }
        out.write(new byte[]{0,0,1,0,1});
        return bytes.toByteArray();
    }

    private static Entry answer(byte[] query, byte[] packet, int length) throws IOException {
        DataInputStream in = new DataInputStream(new ByteArrayInputStream(packet,0,length));
        if (in.readByte()!=query[0] || in.readByte()!=query[1] ||
                (in.readUnsignedShort() & 0xfa0f)!=0x8000 || in.readUnsignedShort()!=1) throw new IOException();
        int answers = in.readUnsignedShort();
        in.readInt();
        for (int i=12; i<query.length; i++) if (in.readByte()!=query[i]) throw new IOException();
        while (answers-- > 0) {
            for (int n; (n=in.readUnsignedByte())!=0;) {
                if ((n & 192)==192) { in.readByte(); break; }
                if (n>63 || in.skipBytes(n)!=n) throw new IOException();
            }
            int type = in.readUnsignedShort(), recordClass = in.readUnsignedShort();
            long ttl = in.readInt() & 0xffffffffL;
            int size = in.readUnsignedShort();
            if (type==1 && recordClass==1 && size==4) {
                byte[] ip = new byte[4];
                in.readFully(ip);
                return new Entry(InetAddress.getByAddress(ip),ttl);
            }
            if (in.skipBytes(size)!=size) throw new IOException();
        }
        throw new IOException("No IPv4 answer");
    }
}
