// SPDX-License-Identifier: MPL-2.0
// Seerr is always accessed through the authenticated Jellyfin Enhanced proxy.
var requests = (function () {
    'use strict';
    var proxy = '/JellyfinEnhanced/jellyseerr', owner, fields, recent, identity;

    function start(server, uid) {
        owner = uid.replace(/-/g, '').toLowerCase();
        fields = 'fast:requests:' + server + ':' + owner;
        recent = storage.get(fields) || [];
        identity = null;
    }
    function key(item) { return item.mediaType + ':' + item.id; }
    function remember(item) {
        recent = recent.filter(function (x) { return key(x) !== key(item); });
        recent.unshift({id:item.id, mediaType:item.mediaType, title:item.title || item.name,
            posterPath:item.posterPath, added:Date.now()});
        recent = recent.slice(0, 24);
        try { storage.set(fields, recent); } catch (ignore) { /* Session-only when storage is full. */ }
    }
    function state(info, request, is4k) {
        var status = is4k ? info.status4k : info.status;
        var id = is4k ? info.jellyfinMediaId4k : info.jellyfinMediaId;
        if (id && (status === 5 || status === 4)) return {label:status === 4 ? 'Частично доступно' : 'Смотреть', id:id};
        if (request === 3 || request === 4) return {label:request === 3 ? 'Отклонено' : 'Ошибка заявки'};
        var files = (is4k ? info.downloadStatus4k : info.downloadStatus) || [];
        var total = 0, left = 0, warning = false;
        files.forEach(function (f) {
            if (f.status === 'warning' || f.status === 'failed') warning = true;
            if (typeof f.size === 'number' && f.size > 0 && typeof f.sizeLeft === 'number' &&
                    f.sizeLeft >= 0 && f.sizeLeft <= f.size) {
                total += f.size;
                left += f.sizeLeft;
            }
        });
        if (total && total < Infinity) {
            var pct = left ? Math.min(99, Math.floor(100 * (total - left) / total)) : 100;
            return {percent:pct, label:warning ? 'Проверить загрузку' : left ? 'Загрузка' : 'Импорт'};
        }
        if (warning) return {label:'Проверить загрузку'};
        if (files.length) return {label:'В очереди'};
        if (status === 5 || request === 5) return {label:'Обновление библиотеки'};
        if (status === 6 || status === 7) return {label:status === 6 ? 'Заблокировано' : 'Удалено'};
        return {label:status === 2 || request === 1 ? 'На рассмотрении' : 'В обработке'};
    }

    function list(fetch, active, done) {
        var local = recent.map(function (x) { return Object.assign({}, x); }), seen = {}, output = [];
        function add(x) {
            if (!x || !/^[1-9]\d*$/.test(String(x.id)) || !/^(movie|tv)$/.test(x.mediaType)) return;
            if (!seen[key(x)]) { seen[key(x)] = true; output.push(x); }
        }
        if (!identity) identity = fetch(proxy + '/user-status').then(function (d) {
            return d && d.jellyseerrUserId;
        }, function () { return null; });
        var query = fetch(proxy + '/request?take=100&skip=0&filter=all').catch(function () { return null; });
        Promise.all([identity, query]).then(function (data) {
            if (!active()) return;
            var results = data[1] && data[1].results;
            if (Array.isArray(results)) results.forEach(function (r) {
                var by = r.requestedBy || {}, m = r.media || {};
                if (!(by.jellyfinUserId && String(by.jellyfinUserId).replace(/-/g,'').toLowerCase() === owner) &&
                    !(data[0] && String(by.id) === String(data[0]))) return;
                var entry = {id:m.tmdbId, mediaType:r.type || m.mediaType, request:r.status, is4k:!!r.is4k,
                    mediaInfo:m, title:m.title || m.name, posterPath:m.posterPath};
                var match = local.filter(function (x) { return key(x) === key(entry); })[0];
                if (match) {
                    entry.title = entry.title || match.title;
                    entry.posterPath = entry.posterPath || match.posterPath;
                }
                add(entry);
            });
            local.forEach(function (x) {
                if (Date.now() - x.added < 30 * 86400000) add(x);
            });
            output.forEach(function (x) {
                x.progress = state(x.mediaInfo || {}, x.request, x.is4k);
                x.completed = !!x.progress.id || x.request >= 3;
            });
            output.sort(function (a,b) { return Number(a.completed) - Number(b.completed); });
            done(output, !Array.isArray(results));
        });
    }

    function refresh(item, fetch, update) {
        fetch(proxy + '/' + item.mediaType + '/' + item.id + '?language=ru-RU').then(function (d) {
            if (!d || !(d.title || d.name || d.mediaInfo)) return update(null);
            // The plugin caches movie details longer than the request queue.
            // Keep the queue's live byte counts when enriching a poster.
            var cached = d.mediaInfo || {};
            var info = item.request && item.mediaInfo ? item.mediaInfo : cached;
            if (!(info.downloadStatus || info.downloadStatus4k || info.jellyfinMediaId ||
                    info.jellyfinMediaId4k) && cached.status) info = cached;
            if (info.status === 5 && !info.jellyfinMediaId && cached.jellyfinMediaId)
                info.jellyfinMediaId = cached.jellyfinMediaId;
            var hd = item.is4k || (!item.request && !(info.downloadStatus || []).length && (info.downloadStatus4k || []).length);
            item.title = d.title || d.name || item.title;
            item.posterPath = d.posterPath || item.posterPath;
            item.overview = d.overview;
            item.mediaInfo = info;
            item.progress = state(info, item.request, hd);
            update(item);
        }, function () { update(null); });
    }
    return {start:start, remember:remember, list:list, refresh:refresh, state:state};
}());
