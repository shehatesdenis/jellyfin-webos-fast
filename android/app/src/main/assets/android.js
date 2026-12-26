// SPDX-License-Identifier: MPL-2.0
// Loaded before the shared catalogue. Platform-specific APIs live here.
(function () {
    'use strict';
    var calls = Object.create(null), serial = 0, discovery;
    window.androidReply = function (id, value) {
        var pending = calls[id];
        delete calls[id];
        if (pending) {
            if (value) pending.resolve(value);
            else pending.reject(new Error('Android request failed'));
        }
    };
    window.androidCheckProfile = function (data) {
        return new Promise(function (resolve, reject) {
            var id = ++serial;
            var timer = setTimeout(function () { delete calls[id]; reject(); }, 15000);
            calls[id] = { resolve:function (value) { clearTimeout(timer); resolve(value); }, reject:reject };
            FastTV.checkProfile(id, JSON.stringify(data));
        });
    };
    window.androidPair = function (action, data) {
        return new Promise(function (resolve, reject) {
            var id = ++serial;
            calls[id] = { resolve:resolve, reject:reject };
            FastTV.pair(id, action, JSON.stringify(data));
        });
    };
    window.androidServer = function (data) {
        if (discovery) discovery.onSuccess({ results: [data] });
    };
    window.webOS = {
        deviceInfo: function (cb) { cb({}); },
        fetchAppInfo: function (cb) { cb({version:FastTV.version()}); },
        platformBack: function () { FastTV.exit(); },
        service: {request:function (_, options) {
            if (options.method === 'transport') {
                var custom = options.parameters.custom;
                var settings = FastTV.configure ? FastTV.configure(custom ? JSON.stringify(custom) : '') : 'null';
                if (!settings) return options.onSuccess({invalidProfile:true, configured:false});
                var profile = JSON.parse(FastTV.profile());
                options.onSuccess({configured:!!profile, endpoints:profile, profile:JSON.parse(settings)});
            } else if (options.method === 'discover') {
                discovery = options;
                FastTV.discover();
            }
            return {cancel:function () { if (discovery === options) discovery = null; }};
        }}
    };
    window.androidKey = function (keyCode, repeat) {
        var target = document.activeElement;
        if (!target) return;
        if (keyCode === 13 && (target.tagName === "TEXTAREA" || (target.tagName === "INPUT" && /^(text|password|url|search)$/.test(target.type)))) return FastTV.keyboard();
        var event = new KeyboardEvent('keydown', { bubbles:true, cancelable:true, repeat:repeat });
        Object.defineProperty(event, 'keyCode', {value:keyCode});
        if (target.dispatchEvent(event) && keyCode === 13 && !repeat && target.type !== 'checkbox') target.click();
    };
    var socket;
    window.androidSync = function (id, type, data) {
        if (socket && socket.id === id && socket['on' + type]) socket['on' + type]({data:data});
    };
    window.androidSocket = function (url) {
        var id = ++serial;
        socket = {id:id,
            send:function (text) { FastTV.syncSend(id, text); },
            close:function () { FastTV.syncClose(id); if (socket && socket.id === id) socket = null; }
        };
        FastTV.syncOpen(id, url);
        return socket;
    };
    window.androidVideo = function () {
        var pos = 0, playing = false, started = false, id = ++serial;
        var video = {
            readyState: 0, duration: 0, seeking: false, paused: true,
            get currentTime() { return pos; },
            set currentTime(t) { pos = t; FastTV.seek(id, Math.round(t * 1000)); },
            play:function () {
                if (!started) {
                    started = true;
                    FastTV.play(id, video.src, Math.round(pos * 1000));
                } else FastTV.pause(id, false);
            },
            pause:function () { video.paused = true; if (started) FastTV.pause(id, true); },
            removeAttribute:function () { FastTV.stop(id); },
            load:function () { window.androidPlayback = null; }
        };
        window.androidPlayback = function (ticket, event, ms, length) {
            if (ticket !== id) return;
            pos = ms / 1000;
            video.duration = length / 1000;
            if (event === 'waiting') video.readyState = 2;
            if (event === 'canplay') video.readyState = 4;
            if (event === 'playing') {
                video.readyState = 4;
                video.paused = false;
                playing = true;
            }
            if (event === 'pause') video.paused = true;
            if (event === 'timeupdate' && !playing) return;
            if (event === 'seeked' || event === 'pause') video.ontimeupdate();
            if (video['on'+event]) video['on'+event]();
        };
        return video;
    };
}());
