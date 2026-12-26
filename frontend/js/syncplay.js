// SPDX-License-Identifier: MPL-2.0
// Jellyfin owns the playlist and the playback clock. Remote controls send
// requests, only server commands move the local player.
var syncPlay = (function () {
    'use strict';
    var active;
    function leave(reason, remote) {
        var s = active;
        if (!s) return;
        active = null;
        clearTimeout(s.joinTimer);
        clearInterval(s.heartbeat);
        if (!remote && s.requested && tv.credentials()) tv.api('/SyncPlay/Leave', null, 'POST').catch(function () {});
        if (s.socket) s.socket.close();
        stopItem(s);
        if (reason) tv.syncScreen(reason);
    }
    function stopItem(s, next) {
        if (!s.item) return;
        clearTimeout(s.item.timer);
        s.item = null;
        player.stop(next);
    }
    function send(s, action, body) {
        if (active !== s) return;
        tv.api('/SyncPlay/' + action, body, 'POST').catch(function (code) {
            if (active === s) leave(code === 403 ? 'Нет прав для SyncPlay.' : 'Сервер отклонил команду SyncPlay.');
        });
    }
    function clock(s, ready) {
        var sent = Date.now();
        tv.api('/GetUtcTime').then(function (data) {
            if (s !== active) return;
            var now = Date.now(), ping = now - sent;
            var offset = (Date.parse(data.RequestReceptionTime) - sent + Date.parse(data.ResponseTransmissionTime) - now) / 2;
            if (!isFinite(offset)) throw Error('time');
            s.offset = offset;
            if (ready) ready();
            if (s.group) send(s, 'Ping', {Ping:ping});
        }).catch(function () { if (s === active) leave('Не удалось сверить часы с Jellyfin.'); });
    }
    function join(base, groupId, name, joined) {
        if (active) return;
        var s = active = {offset:0, session:tv.credentials()};
        var path = '/socket?ApiKey=' + encodeURIComponent(tv.credentials().AccessToken) +
            '&deviceId=' + encodeURIComponent(appInfo.deviceId);
        function disconnected() {
            if (active === s) leave('Связь с SyncPlay потеряна. Подключитесь к группе повторно.');
        }
        try {
            s.socket = window.androidSocket ? window.androidSocket(base.replace(/^http/, 'ws') + path) :
                new WebSocket(tv.url(path).replace(/^http/, 'ws'));
        } catch (e) { disconnected(); return; }
        s.joinTimer = setTimeout(disconnected, 15000);
        var socket = s.socket;
        socket.onerror = socket.onclose = disconnected;
        socket.onopen = function () {
            if (active !== s) return;
            clock(s, function () {
                s.requested = true;
                if (groupId) send(s, 'Join', {GroupId:groupId});
                else send(s, 'New', {GroupName:name});
            });
            s.heartbeat = setInterval(function () { keepAlive(); clock(s); }, 20000);
        };
        function keepAlive() {
            if (active !== s) return;
            try { socket.send(JSON.stringify({MessageType:'KeepAlive'})); } catch (e) { disconnected(); }
        }
        socket.onmessage = function (event) {
            if (s !== active) return;
            var message;
            try { message = JSON.parse(event.data); } catch (e) { return; }
            if (message.MessageType === 'ForceKeepAlive') return keepAlive();
            var cmd = message.Data;
            if (!cmd || (s.group && cmd.GroupId && cmd.GroupId !== s.group.GroupId)) return;
            if (message.MessageType === 'SyncPlayCommand' && s.group) return command(s, cmd);
            if (message.MessageType !== 'SyncPlayGroupUpdate') return;
            switch (cmd.Type) {
                case 'GroupJoined':
                    clearTimeout(s.joinTimer);
                    s.group = cmd.Data;
                    joined();
                    clock(s);
                    break;
                case 'PlayQueue': if (s.group) queue(s, cmd.Data); break;
                case 'GroupLeft': case 'NotInGroup': case 'GroupDoesNotExist':
                    leave('Группа больше недоступна.', true); break;
                case 'SyncPlayIsDisabled': case 'CreateGroupDenied': case 'JoinGroupDenied': case 'LibraryAccessDenied':
                    leave('Нет доступа к группе или выбранному видео.'); break;
            }
        };
    }
    function play(ids, ticks, audio, sub) {
        var s = active;
        s.selection = {id:ids[0], audio:audio, sub:sub};
        send(s, 'SetNewQueue', {PlayingQueue:ids, PlayingItemPosition:0, StartPositionTicks:ticks});
    }
    function queue(s, data) {
        if (!data || !Array.isArray(data.Playlist)) return leave('Сервер вернул некорректную очередь.');
        var entry = data.Playlist[data.PlayingItemIndex];
        if (!entry) {
            if (s.item) { stopItem(s); tv.syncScreen(); }
            return;
        }
        s.hasNext = data.PlayingItemIndex + 1 < data.Playlist.length;
        s.last = !s.hasNext && data.RepeatMode === 'RepeatNone';
        if (s.item && s.item.id === entry.PlaylistItemId && data.Reason !== 'NextItem' && data.Reason !== 'PreviousItem') return;
        stopItem(s, data.Reason === 'NextItem');
        var item = s.item = {id:entry.PlaylistItemId};
        var selection = s.selection && s.selection.id === entry.ItemId ? s.selection : {};
        s.selection = null;
        tv.api('/Items/' + encodeURIComponent(entry.ItemId) + '?userId=' + tv.credentials().id +
            '&fields=MediaStreams,MediaSources').then(function (media) {
            if (s.item !== item) return;
            var start = data.StartPositionTicks || 0;
            if (data.IsPlaying && isFinite(Date.parse(data.LastUpdate))) start += Math.max(0, Date.now() + s.offset - Date.parse(data.LastUpdate)) * 10000;
            var audio = 'audio' in selection ? selection.audio : tv.savedAudio(media);
            player.play(media, Math.round(start), audio, selection.sub == null ? -1 : selection.sub, false,
                function (error) {
                    if (tv.credentials() === s.session) tv.playbackChanged();
                    if (s.item === item) leave(error ? 'Не удалось воспроизвести видео группы.' : null);
                }, controls(s, item));
        }).catch(function () { if (s.item === item) leave('Не удалось открыть видео группы.'); });
    }
    function command(s, cmd) {
        if (cmd.Command === 'Stop') {
            if (s.item) { stopItem(s); tv.syncScreen(); }
            return;
        }
        var item = s.item;
        if (!item || item.id !== cmd.PlaylistItemId) return;
        var when = Date.parse(cmd.When) - s.offset;
        if (!isFinite(when) || !isFinite(cmd.PositionTicks)) return;
        clearTimeout(item.timer);
        item.command = cmd;
        if (!item.started) return;
        item.timer = setTimeout(function () {
            if (s.item !== item) return;
            var video = item.video;
            var target = cmd.PositionTicks / 1e7;
            if (cmd.Command === 'Unpause') {
                target += Math.max(0, Date.now() - when) / 1000;
                if (Math.abs(video.currentTime - target) > 0.35) item.seek(target);
                item.resume();
            } else if (cmd.Command === 'Pause' || cmd.Command === 'Seek') {
                video.pause();
                if (Math.abs(video.currentTime - target) > 0.1) {
                    item.pending = cmd.Command === 'Seek';
                    item.seek(target);
                } else if (cmd.Command === 'Seek') item.ready();
            }
        }, Math.max(0, when - Date.now()));
    }
    function controls(s, item) {
        function report(action) {
            if (s.item !== item) return;
            send(s, action, {When:new Date(Date.now() + s.offset).toISOString(),
                PositionTicks:Math.round(item.video.currentTime * 1e7), PlaylistItemId:item.id,
                IsPlaying:!item.video.paused});
        }
        item.ready = function () {
            item.pending = false;
            report('Ready');
        };
        return {
            start:function (video, seek, resume) {
                item.video = video;
                item.seek = seek;
                item.resume = resume;
                item.started = true;
                video.pause();
                item.ready();
                if (item.command) command(s, item.command);
            },
            waiting:function () {
                if (!item.started || item.pending || item.video.paused) return;
                item.pending = true;
                report('Buffering');
            },
            ready:function () {
                if (item.pending && !item.video.seeking && item.video.readyState >= 3) item.ready();
            },
            tick:function () {
                var cmd = item.command, now = Date.now();
                if (!cmd || cmd.Command !== 'Unpause' || item.pending || item.video.paused || now < item.nextCheck) return;
                item.nextCheck = now + 5000;
                var elapsed = now + s.offset - Date.parse(cmd.When);
                var target = cmd.PositionTicks / 1e7 + elapsed / 1000;
                if (elapsed > 0 && Math.abs(item.video.currentTime - target) > 1) item.seek(target);
            },
            request:function (action, seconds) {
                send(s, action, action === 'Seek' ? {PositionTicks:Math.round(seconds * 1e7)} : null);
            },
            hasNext:function () { return s.hasNext; },
            ended:function () {
                // NextItem at the end of a non-repeating queue leaves Jellyfin playing.
                if (s.last) send(s, 'Stop');
                else send(s, 'NextItem', {PlaylistItemId:item.id});
            },
            leave:function () { leave(); tv.syncScreen(); }
        };
    }
    window.addEventListener('pagehide', function () { leave(); });
    return {join:join, leave:leave, play:play, group:function () { return active && active.group; }};
}());
