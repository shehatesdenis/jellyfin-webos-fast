// SPDX-License-Identifier: MPL-2.0
var updates = (function () {
    'use strict';
    var running = false, listener, request, timeout;
    function newer(a,b) {
        var pattern = /^\d{1,5}\.\d{1,5}\.\d{1,5}$/;
        if (!pattern.test(a) || !pattern.test(b)) return false;
        var left = a.split('.'), right = b.split('.');
        for (var i = 0; i < 3; i++) {
            if (+left[i] !== +right[i]) return +left[i] > +right[i];
        }
        return false;
    }
    function finish(result) {
        clearTimeout(timeout);
        running = false;
        var cb = listener;
        listener = null;
        if (cb) cb(result);
    }
    function fail() { finish({error:true}); }
    function check(callback) {
        if (running) return callback({busy:true});
        listener = callback;
        running = true;
        timeout = setTimeout(fail,20000);
        if (window.FastTV) { window.FastTV.checkUpdate(); return; }
        request = webOS.service.request('luna://org.jellyfin.webos.fast.service', {
            method:'updates', parameters:{}, onSuccess:function (result) {
                if (!result.version || !result.hash || !result.url) return fail();
                finish(result);
            }, onFailure:fail
        });
    }
    function install(item, callback) {
        if (running || !newer(item.version, appInfo.appVersion)) return callback({error:true});
        if (!transport.canUpgrade()) return callback({profileError:true});
        running = true;
        listener = callback;
        timeout = setTimeout(fail,180000);
        if (window.FastTV) { window.FastTV.installUpdate(item.version); return; }
        request = webOS.service.request('luna://org.webosbrew.hbchannel.service', {
            method:'install', subscribe:true,
            parameters:{id:'org.jellyfin.webos.fast',ipkUrl:item.url,ipkHash:item.hash,subscribe:true},
            onSuccess:function (r) {
                if (r.finished) finish({installed:true});
                else if (listener) listener({progress:Math.round(r.progress || 0)});
            }, onFailure:function () { finish({manual:true}); }
        });
    }
    function android(result) {
        if (!running) return;
        if (typeof result.progress === 'number') { if (listener) listener(result); }
        else finish(result);
    }
    return {newer:newer, check:check, install:install, android:android};
}());
