// SPDX-License-Identifier: MPL-2.0
'use strict';
var crypto = require('crypto');
var fs = require('fs');
var https = require('https');
var key = fs.readFileSync(__dirname + '/update-public.pem.txt', 'utf8');
var repo = 'shehatesdenis/jellyfin-webos-fast';
var host = 'raw.githubusercontent.com';
var feedPath = '/' + repo + '/main/updates.json';
var systemCaPaths = [
    '/etc/ssl/certs/ca-certificates.crt',
    '/etc/pki/tls/certs/ca-bundle.crt',
    '/etc/ssl/ca-bundle.pem',
    '/etc/ssl/cert.pem'
];
var cachedSystemCa;

function loadSystemCa() {
    if (cachedSystemCa !== undefined) return cachedSystemCa;
    // Node 0.12 loads only the first certificate of a concatenated PEM.
    // Include ISRG Root X1 for older TVs whose trust store predates it.
    cachedSystemCa = [fs.readFileSync(__dirname + '/isrg-root-x1.pem.txt', 'utf8')];
    for (var i = 0; i < systemCaPaths.length; i++) {
        try {
            var pem = fs.readFileSync(systemCaPaths[i], 'utf8');
            var roots = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g);
            if (roots) {
                cachedSystemCa = cachedSystemCa.concat(roots);
                break;
            }
        } catch (ignore) { /* try next system CA bundle */ }
    }
    return cachedSystemCa;
}

function requestOptions() {
    var options = {
        hostname: host,
        servername: host,
        port: 443,
        path: feedPath,
        agent: false,
        rejectUnauthorized: true
    };
    options.ca = loadSystemCa();
    return options;
}

function decode(envelope) {
    var signed = JSON.parse(envelope);
    var verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(signed.payload, 'utf8');
    if (!verifier.verify(key, signed.signature, 'base64')) throw Error('signature');
    var item = JSON.parse(signed.payload).webos;
    if (!/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(item.version) || !/^[a-f0-9]{64}$/.test(item.sha256)) throw Error('format');
    var v = item.version;
    return {version:v, hash:item.sha256, url:'https://github.com/' + repo + '/releases/download/v' + v +
        '/org.jellyfin.webos.fast_' + v + '_all.ipk'};
}
function check(done) {
    var sent = false;
    function finish(data, reason) {
        if (sent) return;
        sent = true;
        clearTimeout(deadline);
        done(data, reason);
    }
    var deadline = setTimeout(function () { finish(null, 'timeout'); req.abort(); }, 15000);
    var req = https.get(requestOptions(), function (res) {
        if (res.statusCode !== 200) { res.resume(); return finish(null, 'http'); }
        var body = '';
        res.setEncoding('utf8');
        res.on('data', function (chunk) {
            body += chunk;
            if (body.length > 16384) { finish(null, 'format'); req.abort(); }
        });
        res.on('error', function () { finish(null, 'network'); });
        res.on('end', function () {
            try { finish(decode(body)); } catch (ignore) { finish(null, 'signature'); }
        });
    });
    req.on('error', function (err) {
        finish(null, /CERT|TLS|SSL|VERIFY|ISSUER/.test(err.code || '') ? 'tls' : 'network');
    });
}
module.exports = {check:check, decode:decode, requestOptions:requestOptions};
