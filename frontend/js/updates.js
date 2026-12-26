// SPDX-License-Identifier: MPL-2.0
var updates = (function () {
    'use strict';
    var running, serial = 0;
    function newer(a,b) {
        var pattern = /^\d{1,5}\.\d{1,5}\.\d{1,5}$/;
        if (!pattern.test(a) || !pattern.test(b)) return false;
        var left = a.split('.'), right = b.split('.');
        for (var i = 0; i < 3; i++) {
            if (+left[i] !== +right[i]) return +left[i] > +right[i];
        }
        return false;
    }
    function begin(kind, callback, duration) {
        var op = {kind:kind, id:++serial, listeners:[callback]};
        running = op;
        var timer = setTimeout(function () { op.fail({errorText:'timeout'}); }, duration);
        op.report = function (result) {
            if (running !== op) return;
            if (typeof result.progress !== 'number') {
                clearTimeout(timer);
                running = null;
                if (op.request && op.request.cancel) op.request.cancel();
            }
            op.listeners.forEach(function (cb) { cb(result); });
        };
        op.fail = function (e) { op.report({error:true, reason:e && e.errorText}); };
        return op;
    }
    function check(callback) {
        if (running) {
            if (running.kind === 'check') running.listeners.push(callback);
            else callback({busy:true});
            return;
        }
        var op = begin('check', callback, 25000);
        try {
            if (window.FastTV) return window.FastTV.checkUpdate(op.id);
            op.request = webOS.service.request('luna://org.jellyfin.webos.fast.service', {
                method:'updates', parameters:{}, onSuccess:function (result) {
                    if (!result.version || !result.hash || !result.url) return op.fail();
                    op.report(result);
                }, onFailure:op.fail
            });
        } catch (e) { op.fail(); }
    }
    function install(item, callback) {
        if (running || !newer(item.version, appInfo.appVersion)) return callback({error:true});
        if (!transport.canUpgrade()) return callback({profileError:true});
        var op = begin('install', callback, 180000);
        try {
            if (window.FastTV) return window.FastTV.installUpdate(item.version, op.id);
            op.request = webOS.service.request('luna://org.webosbrew.hbchannel.service', {
                method:'install', subscribe:true,
                parameters:{id:'org.jellyfin.webos.fast',ipkUrl:item.url,ipkHash:item.hash,subscribe:true},
                onSuccess:function (r) {
                    op.report(r.finished ? {installed:true} : {progress:Math.round(r.progress || 0)});
                }, onFailure:function () { op.report({manual:true}); }
            });
        } catch (e) { op.report({manual:true}); }
    }
    function android(id, result) {
        if (running && running.id === id) running.report(result);
    }
    return {newer:newer, check:check, install:install, android:android};
}());
