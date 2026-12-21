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
    cachedSystemCa = null;
    for (var i = 0; i < systemCaPaths.length; i++) {
        try {
            var pem = fs.readFileSync(systemCaPaths[i], 'utf8');
            if (pem && pem.indexOf('BEGIN CERTIFICATE') !== -1) {
                cachedSystemCa = pem;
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
    var ca = loadSystemCa();
    if (ca) options.ca = ca;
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
    function finish(data) { if (!sent) { sent = true; done(data); } }
    var req = https.get(requestOptions(), function (res) {
        if (res.statusCode !== 200) { res.resume(); return finish(null); }
        var body = '';
        res.setEncoding('utf8');
        res.on('data', function (chunk) {
            body += chunk;
            if (body.length > 16384) { req.abort(); finish(null); }
        });
        res.on('error', function () { finish(null); });
        res.on('end', function () {
            try { finish(decode(body)); } catch (ignore) { finish(null); }
        });
    });
    req.setTimeout(12000, function () { req.abort(); finish(null); });
    req.on('error', function () { finish(null); });
}
module.exports = {check:check, decode:decode, requestOptions:requestOptions};
