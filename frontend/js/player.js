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

    function play(item, start, audio, sub, force, done, sync) {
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
        overlay.appendChild(video);
        if (window.androidVideo) video = window.androidVideo();
        overlay.appendChild(bar);
        overlay.appendChild(skip);
        document.body.appendChild(overlay);
        overlay.focus();
        bar.textContent = 'Загрузка…';
        var alive = true, started = false, report, fade, source, info, direct, timer;
        var segments = [], activeSegment, queue, nextId, advancing = false;
        var episode = item.Type === 'Episode';
        var session = tv.credentials();
        var position = start;
        var stall;
        function playbackState(failed) {
            return {
                ItemId: item.Id, MediaSourceId: source.Id, PlaySessionId: info.PlaySessionId,
                PlayMethod: direct ? 'DirectPlay' : 'Transcode', PositionTicks: position,
                AudioStreamIndex: audio, SubtitleStreamIndex: sub, IsPaused: video.paused,
                CanSeek: true, Failed: !!failed
            };
        }
        function reportState(suffix) {
            tv.api('/Sessions/Playing' + suffix, playbackState(false)).catch(function () {});
        }
        function finish(error, completed) {
            if (!alive) return;
            alive = false;
            current = null;
            clearTimeout(timer);
            clearInterval(report);
            clearTimeout(stall);
            clearTimeout(fade);
            var stopState = source && playbackState(error);
            function saveStop() { return tv.api('/Sessions/Playing/Stopped', stopState); }
            var stopped = stopState && saveStop();
            video.onerror = video.onpause = video.onplaying = video.onended = video.onwaiting =
                video.oncanplay = video.onseeked = video.ontimeupdate = video.onloadedmetadata = null;
            video.pause();
            video.removeAttribute('src');
            video.load();
            var advance = completed && queue && stopped && !document.hidden;
            function remove() {
                if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
            }
            if (advance) {
                skip.hidden = video.hidden = true;
                bar.hidden = false;
                bar.textContent = 'Сохраняем просмотр…';
                overlay.focus();
                overlay.onclick = null;
                overlay.onkeydown = function (e) {
                    e.preventDefault();
                    e.stopPropagation();
                    if (e.keyCode === 27 || e.keyCode === 461 || e.keyCode === 413) {
                        advance = false;
                        remove();
                        if (document.querySelector('#screen button')) document.querySelector('#screen button').focus();
                    }
                };
            } else remove();
            if (error || !stopped) {
                if (stopped) stopped.catch(function () {});
                return done(error, position);
            }
            var saved = stopped.then(function () {}, function () { return saveStop; });
            Promise.all([saved, advance && queue]).then(function (result) {
                remove();
                done(false, position, result[0], advance ? nextId : null);
            });
        }
        function endPosition() {
            return item.RunTimeTicks || Math.round((video.duration || video.currentTime) * 1e7) || position;
        }
        current = function (next) {
            if (next && episode && ((activeSegment && activeSegment.Type === 'Outro') ||
                    (video.duration > 0 && video.duration - video.currentTime < 1))) position = endPosition();
            finish(false);
        };
        function show() {
            bar.hidden = false;
            bar.textContent = (sync ? 'SyncPlay  ·  ' : '') + (video.paused ? 'Ⅱ  ' : '▶  ') + item.Name + '    ' + time(video.currentTime) +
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
        function requestSeek(seconds) {
            if (!started || advancing) return;
            seconds = Math.max(0, Math.min(video.duration || Infinity, seconds));
            if (sync && video.duration > 0 && seconds >= video.duration) return ended();
            if (sync) sync.request('Seek', seconds);
            else seek(seconds);
        }
        function toggle(pause) {
            if (!source || advancing) return;
            if (sync) return sync.request(pause ? 'Pause' : 'Unpause');
            if (pause) video.pause(); else resume();
        }
        overlay.onclick = function () { toggle(!video.paused); };
        function updateSkip() {
            if (!alive || !started) return;
            var ticks = Math.round(video.currentTime * 1e7);
            var active;
            for (var i = 0; i < segments.length; i++) {
                var part = segments[i];
                if (ticks >= part.StartTicks && ticks < part.EndTicks) { active = part; break; }
            }
            if (active && active.Type === 'Outro') {
                var canAdvance = episode && (sync ? sync.hasNext() : nextId);
                if (item.Type !== 'Movie' && !canAdvance) active = null;
            }
            if (active === activeSegment) return;
            activeSegment = active;
            skip.hidden = !active;
            skip.textContent = !active ? '' : active.Type === 'Intro' ? 'Пропустить интро ↑' :
                episode ? 'Запуск следующей серии ↑' : 'Пропустить титры ↑';
            if (window.FastTV) window.FastTV.skipLabel(skip.textContent);
        }
        skip.onclick = function (e) {
            e.stopPropagation();
            updateSkip();
            if (!activeSegment || advancing) return;
            if (episode && activeSegment.Type === 'Outro') return ended();
            requestSeek(activeSegment.EndTicks / 1e7);
            updateSkip();
            overlay.focus();
        };
        overlay.onkeydown = function (e) {
            e.preventDefault();
            e.stopPropagation();
            switch (e.keyCode) {
                case 27: case 461: case 413: if (sync) sync.leave(); else finish(false); break;
                case 13: case 32: case 179: if (!e.repeat && source) overlay.onclick(); break;
                case 415: toggle(false); break;
                case 19: toggle(true); break;
                case 37: case 412: requestSeek(video.currentTime - 10); break;
                case 39: case 417: requestSeek(video.currentTime + 10); break;
                case 38: if (!skip.hidden && !e.repeat) skip.click(); else show(); break;
                default: show();
            }
        };
        video.onloadedmetadata = function () {
            if (start) seek(start / 1e7);
        };
        video.ontimeupdate = function () {
            if (!alive || !started || advancing || video.seeking) return;
            position = Math.round(video.currentTime * 1e7);
            if (sync) sync.tick();
            updateSkip();
        };
        video.onwaiting = function () {
            if (!alive || !started || video.paused) return;
            if (sync) sync.waiting();
            clearTimeout(stall);
            stall = setTimeout(function () { if (!video.paused) finish(true); }, 45000);
        };
        video.oncanplay = function () { clearTimeout(stall); if (sync) sync.ready(); };
        video.onplaying = function () {
            clearTimeout(stall);
            clearTimeout(timer);
            if (!started) {
                started = true;
                if (episode && !sync) {
                    queue = tv.episodeQueue(item, 2).then(function (ids) {
                        nextId = ids[1];
                        updateSkip();
                    });
                }
                if (sync) sync.start(video, seek, resume);
                reportState('');
                report = setInterval(function () { if (!video.paused) reportState('/Progress'); }, 10000);
            } else reportState('/Progress');
            updateSkip();
            show();
        };
        video.onpause = function () { if (alive && started && !video.ended) { reportState('/Progress'); show(); } };
        video.onseeked = function () { if (alive && started && !advancing) { if (sync) sync.ready(); position = Math.round(video.currentTime * 1e7); updateSkip(); reportState('/Progress'); } };
        function ended() {
            if (!alive || advancing) return;
            advancing = true;
            position = endPosition();
            if (sync) sync.ended(); else finish(false, true);
        }
        video.onended = ended;
        video.onerror = function () { finish(true); };
        timer = setTimeout(function () { finish(true); }, 45000);
        tv.api('/MediaSegments/' + encodeURIComponent(item.Id)).then(function (data) {
            if (!alive || !data || !Array.isArray(data.Items)) return;
            segments = data.Items.filter(function (s) {
                return s && (s.Type === 'Intro' || s.Type === 'Outro') &&
                    typeof s.StartTicks === 'number' && s.StartTicks >= 0 &&
                    typeof s.EndTicks === 'number' && isFinite(s.EndTicks) && s.EndTicks > s.StartTicks;
            });
            updateSkip();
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
            path = path.replace(/([?&])api_key=/i, '$1ApiKey=');
            if (!/[?&]ApiKey=/i.test(path)) path += (path.indexOf('?') < 0 ? '?' : '&') + 'ApiKey=' + encodeURIComponent(session.AccessToken);
            video.src = tv.url(path);
            if (window.FastTV && start) video.currentTime = start / 1e7;
            resume();
        }).catch(function () { finish(true); });
    }

    document.addEventListener('visibilitychange', function () {
        var video = document.querySelector('#cinema video');
        if (document.hidden && syncPlay.group()) { syncPlay.leave(); tv.syncScreen(); }
        else if (video && document.hidden) video.pause();
    });
    window.addEventListener('pagehide', function () { if (current) current(); });
    return { play: play, time: time, stop: function (next) { if (current) current(next); } };
}());
