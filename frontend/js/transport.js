// SPDX-License-Identifier: MPL-2.0
var transport = (function () {
    'use strict';
    var config, subscription;
    function init(ready) {
        var complete = false;
        function done() {
            if (!complete) { complete = true; ready(); }
        }
        if (!window.webOS || !webOS.service) return done();
        setTimeout(done, 4500);
        subscription = webOS.service.request('luna://org.jellyfin.webos.fast.service', {
            method: 'transport', subscribe: true, resubscribe: true, parameters: {},
            onSuccess: function (response) {
                if (response.configured) config = response.endpoints;
                done();
            },
            onFailure: done
        });
    }
    function match(id) {
        return config && id && config.server === id.replace(/-/g, '').toLowerCase();
    }
    function resolve(url) {
        if (config && url.indexOf(config.jellyfin + '/') === 0) return config.local + url.slice(config.jellyfin.length);
        return url;
    }
    function pairing(id) {
        if (match(id)) return { local: config.local + '/pair', origin: config.pairing };
        return null;
    }
    function canonical(address, id) { return match(id) ? config.jellyfin : address; }
    function defaultServer() { return config && config.jellyfin; }
    return { defaultServer: defaultServer, init: init, resolve: resolve, pairing: pairing, canonical: canonical };
}());
