// SPDX-License-Identifier: MPL-2.0
// Node 0.12 has no per-request DNS resolver. Resolve the two Home hosts
// before connecting and keep their original names for both TLS and HTTP.
'use strict';
var https = require('https');
var url = require('url');
var tls = require('tls');
var net = require('net');

function profileFields(p, testing) {
    function host(h) {
        if (typeof h !== 'string') return false;
        var parts = h.split(':');
        if (parts.length > 2 || (parts.length === 2 && (!/^[1-9]\d{0,4}$/.test(parts[1]) || +parts[1] > 65535))) return false;
        return parts[0].length <= 253 && parts[0].split('.').every(function (s) {
            return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(s);
        });
    }
    if (!p || (!testing && !/^[a-f0-9]{32}$/.test(p.server)) || !host(p.jellyfinHost) ||
            (p.pairHost && !host(p.pairHost))) throw Error('profile');
    var ca = p.ca || '', dns = p.dns || '', mode = p.dnsMode || 'system';
    if (ca) {
        if (typeof ca !== 'string' || ca.length > 32768 ||
                !/^-----BEGIN CERTIFICATE-----[A-Za-z0-9+\/=\r\n]+-----END CERTIFICATE-----\s*$/.test(ca)) throw Error('ca');
        tls.createSecureContext({ca:ca});
    }
    if (!/^(system|auto|strict|udp)$/.test(mode) || (mode !== 'system' && !dns)) throw Error('dns');
    if (mode === 'udp') {
        if (!net.isIPv4(dns)) throw Error('dns');
    } else if (dns && !(mode === 'system' && net.isIPv4(dns))) {
        var target = url.parse(dns);
        if (dns.length > 1024 || target.protocol !== 'https:' || !host(target.hostname) ||
                target.auth || target.hash || target.search || (target.port && +target.port > 65535)) throw Error('dns');
    }
    return {server:p.server || '', jellyfinHost:p.jellyfinHost, pairHost:p.pairHost || '',
        authEnabled:!!p.pairHost && p.authEnabled !== false, ca:ca, dns:dns, dnsMode:mode};
}

function question(host) {
    var bytes = [0,0,1,0,0,1,0,0,0,0,0,0];
    host.split('.').forEach(function (part) {
        bytes.push(part.length);
        for (var i = 0; i < part.length; i++) bytes.push(part.charCodeAt(i));
    });
    return new Buffer(bytes.concat([0,0,1,0,1]));
}

function answer(packet, query) {
    if (packet.length < query.length || packet.readUInt16BE(0) !== query.readUInt16BE(0) ||
            (packet.readUInt16BE(2) & 0xfa0f) !== 0x8000 || packet.readUInt16BE(4) !== 1 ||
            packet.slice(12, query.length).toString('hex') !== query.slice(12).toString('hex')) throw Error('dns');
    var pos = query.length;
    for (var n = packet.readUInt16BE(6); n > 0; n--) {
        while (true) {
            var len = packet.readUInt8(pos++);
            if (len === 0) break;
            if ((len & 192) === 192) { pos++; break; }
            if (len > 63) throw Error('dns');
            pos += len;
        }
        var size = packet.readUInt16BE(pos + 8);
        if (pos + 10 + size > packet.length) throw Error('dns');
        if (packet.readUInt16BE(pos) === 1 && packet.readUInt16BE(pos + 2) === 1 && size === 4) {
            return {ip:Array.prototype.join.call(packet.slice(pos + 10,pos + 14), '.'),
                ttl:Math.min(300, packet.readUInt32BE(pos + 4))};
        }
        pos += 10 + size;
    }
    throw Error('dns');
}

// Plain DNS is an explicit choice, never a downgrade from HTTPS.
function udp(server, host, done) {
    var socket = require('dgram').createSocket('udp4'), body = question(host);
    require('crypto').randomBytes(2).copy(body, 0);
    var timer = setTimeout(function () { finish(); }, 3200);
    function finish(value) {
        if (!timer) return;
        clearTimeout(timer);
        timer = null;
        try { socket.close(); } catch (ignore) { /* bind failed */ }
        done(value);
    }
    socket.on('error', function () { finish(); });
    socket.on('message', function (packet, remote) {
        if (remote.address !== server || remote.port !== 53 || packet.length < 12 ||
                packet.readUInt16BE(0) !== body.readUInt16BE(0)) return;
        var result;
        try { result = answer(packet, body); } catch (ignore) { /* invalid DNS message */ }
        finish(result);
    });
    socket.send(body, 0, body.length, 53, server, function (err) { if (err) finish(); });
}

function resolve(profile, host, done) {
    if (profile.dnsMode === 'udp') return udp(profile.dns, host, done);
    var target = url.parse(profile.dns), body = question(host), finished = false;
    function finish(value) {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        done(value);
    }
    var req = https.request({hostname:target.hostname, port:target.port || 443, method:'POST',
        path:target.pathname === '/' ? '/dns-query' : target.pathname, agent:false,
        ca:require('./updates').requestOptions().ca, rejectUnauthorized:true,
        headers:{Accept:'application/dns-message','Content-Type':'application/dns-message','Content-Length':body.length}
    }, function (res) {
        if (res.statusCode !== 200 || !/^application\/dns-message(?:;|$)/i.test(res.headers['content-type'] || '')) {
            res.resume();
            return finish();
        }
        var chunks = [], length = 0;
        res.on('data', function (chunk) {
            length += chunk.length;
            if (length > 65535) { finish(); req.abort(); }
            else chunks.push(chunk);
        });
        res.on('error', function () { finish(); });
        res.on('end', function () {
            var result;
            try { result = answer(Buffer.concat(chunks), body); } catch (ignore) { /* invalid DNS message */ }
            finish(result);
        });
    });
    var timer = setTimeout(function () { finish(); req.abort(); }, 3200);
    req.on('error', function () { finish(); });
    req.end(body);
}

function client(profile) {
    var cache = Object.create(null), pending = Object.create(null);
    function address(host, callback) {
        if (profile.dnsMode === 'system' || !profile.dns || net.isIP(host)) return callback(host);
        if (cache[host] && cache[host].expires > Date.now()) return callback(cache[host].ip);
        if (pending[host]) return pending[host].push(callback);
        pending[host] = [callback];
        resolve(profile, host, function (result) {
            var ip = result ? result.ip : profile.dnsMode === 'auto' ? host : null;
            cache[host] = {ip:ip, expires:Date.now() + (result ? result.ttl : ip ? 30 : 3) * 1000};
            var callbacks = pending[host];
            delete pending[host];
            callbacks.forEach(function (cb) { cb(ip); });
        });
    }
    return function (authority, method, path, headers, callback) {
        var parts = authority.split(':'), host = parts[0];
        address(host, function (ip) {
            if (!ip) return callback(null);
            headers.Host = authority;
            var options = {hostname:ip, port:+parts[1] || 443, method:method, path:path, headers:headers,
                ca:profile.ca || require('./updates').requestOptions().ca, agent:false, rejectUnauthorized:true};
            if (!net.isIP(host)) options.servername = host;
            callback(https.request(options));
        });
    };
}

function check(p, done) {
    var profile = profileFields(p, true);
    // A settings test must not report a successful DoH lookup via fallback.
    if (profile.dnsMode === 'auto') profile.dnsMode = 'strict';
    client(profile)(profile.jellyfinHost, 'GET', '/System/Info/Public', {}, function (req) {
        if (!req) return done('dns');
        var timer = setTimeout(function () { req.abort(); finish('network'); }, 9000);
        function finish(error, id) {
            if (!timer) return;
            clearTimeout(timer);
            timer = null;
            done(error, id);
        }
        req.on('error', function () { finish('network'); });
        req.on('response', function (res) {
            if (res.statusCode !== 200) { res.resume(); return finish('server'); }
            var body = '';
            res.setEncoding('utf8');
            res.on('data', function (chunk) {
                body += chunk;
                if (body.length > 32768) { finish('server'); req.abort(); }
            });
            res.on('error', function () { finish('network'); });
            res.on('end', function () {
                var id;
                try { id = JSON.parse(body).Id.replace(/-/g,'').toLowerCase(); } catch (ignore) {}
                if (!/^[a-f0-9]{32}$/.test(id)) return finish('server');
                finish(null, id);
            });
        });
        req.end();
    });
}

module.exports = {profileFields:profileFields, client:client, check:check, question:question, answer:answer};
