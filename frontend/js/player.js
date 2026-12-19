// SPDX-License-Identifier: MPL-2.0
var player = (function () {
    'use strict';
    var current;
    function time(seconds) {
        var n = Math.floor(seconds || 0);
        function two(v) { return ('0' + v).slice(-2); }
        return Math.floor(n / 3600) + ':' + two(Math.floor(n / 60) % 60) + ':' + two(n % 60);
    }

    function profile(subRequested) {
        return {
            Name: window.FastTV ? 'Jellyfin Fast Android TV' : 'webOS Fast 1080p', MaxStreamingBitrate: 40000000, MaxStaticBitrate: 40000000,
            DirectPlayProfiles: [{ Type: 'Video', Container: 'mp4,m4v,mkv,matroska', VideoCodec: 'h264', AudioCodec: 'aac,ac3' }],
            TranscodingProfiles: [{
                Type: 'Video', Context: 'Streaming', Protocol: 'hls', Container: 'ts',
                VideoCodec: 'h264', AudioCodec: 'aac', MaxAudioChannels: '2', MinSegments: 2,
                SegmentLength: 4, BreakOnNonKeyFrames: true
            }],
            CodecProfiles: [{ Type: 'Video', Codec: 'h264', Conditions: [
                { Condition: 'LessThanEqual', Property: 'Width', Value: '1920', IsRequired: true },
                { Condition: 'LessThanEqual', Property: 'Height', Value: '1080', IsRequired: true },
                { Condition: 'LessThanEqual', Property: 'VideoBitDepth', Value: '8', IsRequired: false }
            ] }],
            SubtitleProfiles: ['srt','subrip','ass','ssa','vtt','webvtt','pgssub','dvdsub'].map(function (format) {
                return { Format: format, Method: subRequested ? 'Encode' : 'External' };
            })
        };
    }

    function play(item, start, audio, sub, force, done) {
        if (current) return;
        var overlay = document.createElement('div');
        overlay.id = 'cinema';
        overlay.onmousedown = function (e) {
            if (e.target.tagName !== 'INPUT' && e.target.tagName !== 'BUTTON') e.preventDefault();
        };
        overlay.tabIndex = -1;
        var video = document.createElement('video');
        var bar = document.createElement('div');
        var skip = document.createElement('button');
        skip.hidden = true;
        skip.textContent = 'Пропустить заставку ↑';
        overlay.appendChild(video);
        if (window.androidVideo) video = window.androidVideo();
        overlay.appendChild(bar);
        overlay.appendChild(skip);
        document.body.appendChild(overlay);
        overlay.focus();
        bar.textContent = 'Загрузка…';
        var alive = true, started = false, report, fade, source, info, direct, intro, timer;
        var session = tv.credentials();
        var position = start;
        function send(suffix, failed) {
            if (!info || !source || !session) return;
            tv.api('/Sessions/Playing' + suffix, {
                ItemId: item.Id, MediaSourceId: source.Id, PlaySessionId: info.PlaySessionId,
                PlayMethod: direct ? 'DirectPlay' : 'Transcode', PositionTicks: position,
                AudioStreamIndex: audio, SubtitleStreamIndex: sub, IsPaused: video.paused,
                CanSeek: true, Failed: !!failed
            }).catch(function () {});
        }
        function finish(error) {
            if (!alive) return;
            alive = false;
            current = null;
            clearTimeout(timer);
            clearInterval(report);
            clearTimeout(fade);
            if (source) send('/Stopped', error);
            video.onerror = video.onpause = video.onplaying = null;
            video.pause();
            video.removeAttribute('src');
            video.load();
            overlay.parentNode.removeChild(overlay);
            done(error, position);
        }
        current = function () { finish(false); };
        function show() {
            bar.hidden = false;
            bar.textContent = (video.paused ? 'Ⅱ  ' : '▶  ') + item.Name + '    ' + time(video.currentTime) +
                '  /  ' + time(item.RunTimeTicks / 1e7 || video.duration) + '     ◀ 10 с ▶';
            clearTimeout(fade);
            if (window.FastTV) window.FastTV.caption(bar.textContent, video.paused);
            if (!video.paused) fade = setTimeout(function () { bar.hidden = true; }, 3000);
        }
        function resume() {
            var p = video.play();
            if (p) p.catch(function (err) {
                if (err.name !== 'AbortError') finish(true);
            });
        }
        function seek(seconds) {
            if (!video.readyState) return;
            video.currentTime = Math.max(0, Math.min(video.duration || Infinity, seconds));
            show();
        }
        overlay.onclick = function () { if (video.paused) resume(); else video.pause(); };
        skip.onclick = function (e) { e.stopPropagation(); seek(intro.EndTicks / 1e7); overlay.focus(); };
        overlay.onkeydown = function (e) {
            e.preventDefault();
            e.stopPropagation();
            switch (e.keyCode) {
                case 27: case 461: case 413: finish(false); break;
                case 13: case 32: case 179: if (!e.repeat && source) overlay.onclick(); break;
                case 415: if (source) resume(); break;
                case 19: video.pause(); break;
                case 37: case 412: seek(video.currentTime - 10); break;
                case 39: case 417: seek(video.currentTime + 10); break;
                case 38: if (!skip.hidden) skip.click(); else show(); break;
                default: show();
            }
        };
        video.onloadedmetadata = function () {
            if (start) seek(start / 1e7);
        };
        video.ontimeupdate = function () {
            if (!alive || !started || video.seeking) return;
            position = Math.round(video.currentTime * 1e7);
            var hidden = !(intro && position >= intro.StartTicks && position < intro.EndTicks);
            if (window.FastTV && hidden !== skip.hidden) window.FastTV.intro(!hidden);
            skip.hidden = hidden;
        };
        video.onplaying = function () {
            clearTimeout(timer);
            if (!started) {
                started = true;
                send('');
                report = setInterval(function () { if (!video.paused) send('/Progress'); }, 10000);
            } else send('/Progress');
            show();
        };
        video.onpause = function () { if (started) { send('/Progress'); show(); } };
        video.onseeked = function () { if (started) { position = Math.round(video.currentTime * 1e7); send('/Progress'); } };
        video.onended = function () { position = item.RunTimeTicks || position; finish(false); };
        video.onerror = function () { finish(true); };
        timer = setTimeout(function () { finish(true); }, 45000);
        tv.api('/MediaSegments/' + item.Id + '?includeSegmentTypes=Intro').then(function (data) {
            if (data && data.Items) intro = data.Items.filter(function (s) { return s.Type === 'Intro'; })[0];
        }).catch(function () {});
        var allowDirect = !force && audio == null && !(sub >= 0);
        tv.api('/Items/' + item.Id + '/PlaybackInfo', {
            UserId: session.id, DeviceProfile: profile(sub >= 0), MaxStreamingBitrate: 40000000,
            AudioStreamIndex: audio, SubtitleStreamIndex: sub, MaxAudioChannels: 2,
            EnableDirectPlay: allowDirect, EnableDirectStream: false, EnableTranscoding: true,
            AllowVideoStreamCopy: !force, AllowAudioStreamCopy: !force, StartTimeTicks: 0
        }).then(function (data) {
            if (!alive) return;
            info = data;
            source = data.MediaSources[0];
            direct = allowDirect && source.SupportsDirectPlay;
            var path = direct ? '/Videos/' + item.Id + (source.Container === 'mkv' ? '/stream.mkv' : '/stream') + '?static=true&mediaSourceId=' +
                encodeURIComponent(source.Id) + '&playSessionId=' + encodeURIComponent(data.PlaySessionId) : source.TranscodingUrl;
            if (!path || !/^\/[a-zA-Z]/.test(path)) return finish(true);
            if (!/[?&]api_key=/i.test(path)) path += (path.indexOf('?') < 0 ? '?' : '&') + 'api_key=' + encodeURIComponent(session.AccessToken);
            video.src = tv.url(path);
            if (window.FastTV && start) video.currentTime = start / 1e7;
            resume();
        }).catch(function () { finish(true); });
    }

    document.addEventListener('visibilitychange', function () {
        var video = document.querySelector('#cinema video');
        if (video && document.hidden) video.pause();
    });
    window.addEventListener('pagehide', function () { if (current) current(); });
    return { play: play, time: time, stop: function () { if (current) current(); } };
}());
