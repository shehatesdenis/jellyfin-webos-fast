// SPDX-License-Identifier: MPL-2.0
var transport = (function () {
    'use strict';
    var config, profile, custom, subscription, persisted = false;
    var customKey = 'fast:network:1';
    var profileKey = 'fast:trusted-profile:1';
    function canUpgrade() {
        if (window.FastTV) return window.FastTV.profileSaved();
        return persisted;
    }
    function init(ready) {
        var complete = false;
        function done() {
            if (!complete) { complete = true; ready(); }
        }
        var backup;
        try { custom = storage.get(customKey); } catch (ignore) { /* allow a reset */ }
        if (!window.FastTV) {
            try { backup = storage.get(profileKey); } catch (ignore) { /* verify before updating */ }
        }
        if (!window.webOS || !webOS.service) return done();
        setTimeout(done, 4500);
        subscription = webOS.service.request('luna://org.jellyfin.webos.fast.service', {
            method: 'transport', subscribe: true, resubscribe: true, parameters: {profile:backup, custom:custom},
            onSuccess: function (response) {
                config = response.configured ? response.endpoints : null;
                profile = response.profile || custom;
                if (!window.FastTV) {
                    var seed = response.seed || (!custom && response.profile);
                    persisted = !response.invalidProfile && !backup && (!custom || !!response.configured);
                    if (response.configured && seed) {
                        try {
                            storage.set(profileKey, seed);
                            backup = storage.get(profileKey);
                            persisted = JSON.stringify(backup) === JSON.stringify(seed);
                        } catch (ignore) { persisted = false; }
                    }
                }
                done();
            },
            onFailure: done
        });
    }
    function probe(candidate) {
        if (window.androidCheckProfile) return window.androidCheckProfile(candidate);
        return new Promise(function (resolve, reject) {
            var timer = setTimeout(reject, 15000);
            webOS.service.request('luna://org.jellyfin.webos.fast.service', {
                method:'checkProfile', parameters:{profile:candidate},
                onSuccess:function (result) { clearTimeout(timer); resolve(result); },
                onFailure:function () { clearTimeout(timer); reject(); }
            });
        });
    }
    function save(candidate) {
        if (candidate) storage.set(customKey, candidate);
        else storage.remove(customKey);
        if (JSON.stringify(storage.get(customKey)) !== JSON.stringify(candidate)) throw Error('storage');
        sessionStorage.setItem('fast:reconnect', '1');
    }
    function match(id) {
        return config && id && config.server === id.replace(/-/g, '').toLowerCase();
    }
    function resolve(url) {
        if (config && url.indexOf(config.jellyfin + '/') === 0) return config.local + url.slice(config.jellyfin.length);
        return url;
    }
    function pairing(id) {
        if (match(id) && config.pairing) return { local: config.local + '/pair', origin: config.pairing };
        return null;
    }
    function canonical(address, id) { return match(id) ? config.jellyfin : address; }
    function defaultServer() { return config && config.jellyfin; }
    return { custom:function () { return !!custom; }, profile:function () { return profile || {}; }, probe:probe, save:save,
        canUpgrade:canUpgrade, defaultServer: defaultServer, init: init, resolve: resolve, pairing: pairing, canonical: canonical };
}());
