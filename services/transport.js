// SPDX-License-Identifier: MPL-2.0
// Old webOS supports a per-request trust root in Node but not in Chromium.
'use strict';
var http = require('http');
var https = require('https');
var crypto = require('crypto');

module.exports = function (profile, ready) {
    var prefix = '/' + crypto.randomBytes(24).toString('hex');
    var server = http.createServer(function (req, res) {
        function end(code) {
            if (!res.headersSent) res.writeHead(code);
            res.end();
        }
        var origin = req.headers.origin;
        var local = '127.0.0.1:' + server.address().port;
        var web = origin === 'http://' + local;
        if (req.headers.host !== local || req.url.indexOf(prefix + '/') !== 0 ||
            (origin && !web && origin !== 'null' && origin !== 'file://' && origin !== 'file://org.jellyfin.webos.fast')) return end(403);
        res.setHeader('Referrer-Policy', 'no-referrer');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Headers', 'authorization,content-type,range');
        res.setHeader('Access-Control-Allow-Methods', 'GET,HEAD,POST,DELETE,OPTIONS');
        if (req.method === 'OPTIONS') return end(204);
        var path = req.url.slice(prefix.length);
        var pairing = path.indexOf('/pair/') === 0;
        if (pairing) {
            path = path.slice(5);
            if (web || req.method !== 'POST' || !/^\/v1\/(new|poll|cancel)$/.test(path)) return end(403);
        }
        if (!/^\/[A-Za-z0-9]/.test(path)) return end(400);
        var host = pairing ? profile.pairHost : profile.jellyfinHost;
        var headers = {};
        var allowed = ['content-type','content-length'];
        if (!pairing) allowed = allowed.concat(['range','if-range','if-none-match','authorization',
            'x-emby-authorization','x-emby-token','x-mediabrowser-token','accept','accept-language']);
        allowed.forEach(function (name) {
            if (req.headers[name]) headers[name] = req.headers[name];
        });
        var out = https.request({
            hostname: host, servername: host, port: 443, path: path, method: req.method,
            headers: headers, ca: profile.ca, rejectUnauthorized: true, agent: false
        }, function (incoming) {
            if (incoming.statusCode >= 300 && incoming.statusCode < 400 && incoming.statusCode !== 304) {
                incoming.resume();
                return end(502);
            }
            ['content-type','content-length','content-range','accept-ranges','cache-control','etag','last-modified'].forEach(function (name) {
                if (incoming.headers[name]) res.setHeader(name, incoming.headers[name]);
            });
            res.statusCode = incoming.statusCode;
            incoming.on('error', function () { end(502); });
            incoming.pipe(res);
        });
        out.setTimeout(30000, function () { out.abort(); });
        out.on('error', function () { end(502); });
        res.on('close', function () { out.abort(); });
        req.pipe(out);
    });
    // Limit upgrades to the signed-in catalogue on the private loopback path.
    server.on('upgrade', function (req, socket, head) {
        var origin = req.headers.origin;
        var path = req.url.slice(prefix.length);
        if (req.headers.host !== '127.0.0.1:' + server.address().port ||
                req.url.indexOf(prefix + '/') !== 0 || !/^\/socket\?ApiKey=[%a-zA-Z0-9._~-]+&deviceId=[%a-zA-Z0-9._~-]+$/.test(path) ||
                (origin && origin !== 'null' && origin !== 'file://' && origin !== 'file://org.jellyfin.webos.fast') ||
                req.method !== 'GET' || (req.headers.upgrade || '').toLowerCase() !== 'websocket' ||
                !req.headers['sec-websocket-key']) return socket.destroy();
        var out = https.request({
            hostname:profile.jellyfinHost, servername:profile.jellyfinHost, path:path,
            agent:false, ca:profile.ca, rejectUnauthorized:true,
            headers:{Connection:'Upgrade', Upgrade:'websocket', 'Sec-WebSocket-Version':'13',
                'Sec-WebSocket-Key':req.headers['sec-websocket-key']}
        });
        var remote;
        socket.on('error', function () { socket.destroy(); });
        socket.on('close', function () { if (remote) remote.destroy(); else out.abort(); });
        out.on('error', function () { socket.destroy(); });
        out.on('response', function (res) { res.resume(); socket.destroy(); });
        out.on('upgrade', function (res, peer, rest) {
            remote = peer;
            var accept = res.headers['sec-websocket-accept'];
            peer.on('error', function () { socket.destroy(); });
            peer.on('close', function () { socket.destroy(); });
            if (socket.destroyed || res.statusCode !== 101 || !accept) return peer.destroy();
            socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n' +
                'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n');
            if (rest.length) socket.write(rest);
            if (head.length) peer.write(head);
            peer.pipe(socket);
            socket.pipe(peer);
        });
        out.end();
    });
    server.listen(0, '127.0.0.1', function () {
        ready({ local: 'http://127.0.0.1:' + server.address().port + prefix,
            server: profile.server, jellyfin: 'https://' + profile.jellyfinHost,
            pairing: 'https://' + profile.pairHost });
    });
    return server;
};
