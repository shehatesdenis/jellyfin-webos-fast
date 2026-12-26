// SPDX-License-Identifier: MPL-2.0
// Keep focus and rendering outside Jellyfin Web's spatial navigation tree.
var fastMenu = (function () {
    'use strict';
    var root, nav, heading, input, grid, status, footer, dialog;
    var user, mode, page, generation = 0, rows, lastFocus, debounce;
    var size = 12, cols = 6, sort = 0;
    var tabs = ['Главная', 'Продолжить', 'Фильмы', 'Сериалы', 'Избранное', 'Поиск', 'Seerr', 'Профиль', 'Заявки', 'Jellyfin Web'];
    var useLocalHttpArtwork = false;
    var proxy = '/JellyfinEnhanced/jellyseerr';

    function el(parent, tag, text) {
        var node = document.createElement(tag);
        if (text) node.textContent = text;
        parent.appendChild(node);
        return node;
    }

    function button(parent, text, action) {
        var node = el(parent, 'button', text);
        node.onclick = action;
        return node;
    }

    function build() {
        root = el(document.body, 'div');
        root.id = 'fast';
        root.onmousedown = function (e) {
            if (e.target.tagName !== 'INPUT' && e.target.tagName !== 'BUTTON') e.preventDefault();
        };
        root.hidden = true;
        nav = el(root, 'nav');
        el(nav, 'strong', 'Jellyfin Fast');
        tabs.forEach(function (name, i) {
            button(nav, name, function () {
                if (i === 9) { tv.fullWeb(); }
                else if (i === 7) {
                    tv.settings();
                } else {
                    mode = i;
                    page = 0;
                    load();
                    (mode === 5 ? input : nav.children[i + 1]).focus();
                }
            });
        });
        hero = el(root,'header');
        feature = el(hero,'section');
        queue = el(hero,'div');
        queue.id = 'queue';
        var bar = el(root, 'section');
        heading = el(bar, 'b');
        input = el(bar, 'input');
        input.placeholder = 'Поиск в Jellyfin и Seerr';
        input.maxLength = 150;
        input.oninput = function () {
            generation++;
            cancelLists();
            clearTimeout(debounce);
            grid.textContent = footer.textContent = '';
            rows = null;
            page = 0;
            status.textContent = 'Поиск…';
            debounce = setTimeout(load, 350);
        };
        status = el(bar, 'span');
        grid = el(root, 'article');
        // Move one composited border. Repainting focused poster backgrounds
        // on Chromium 53 makes held arrows visibly stutter.
        var ring = el(root, 'div');
        ring.id = 'focusRing';
        root.addEventListener('focus', function (e) {
            var tile = e.target;
            if (tile.parentNode === grid) {
                ring.style.transform = 'translate3d(' + tile.offsetLeft + 'px,' + tile.offsetTop + 'px,0)';
            } else {
                ring.style.transform = 'translate3d(-150vw,0,0)';
            }
        }, true);
        footer = el(root, 'footer');
        dialog = el(root, 'aside');
        dialog.hidden = true;
        rows = null;
        root.className = '';
        root.addEventListener('keydown', keys, true);
    }

    function details(id) {
        tv.details(id);
    }

    function api(path, body) {
        return tv.api(path, body);
    }

    function closeDialog() {
        dialog.hidden = true;
        rows = null;
        root.className = '';
        lastFocus.focus();
    }

    function inspect(item, tile) {
        var info = item.mediaInfo || {};
        var id = item.progress ? item.progress.id : info.jellyfinMediaId || info.jellyfinMediaId4k;
        if (id) return details(id);
        lastFocus = tile;
        dialog.textContent = '';
        dialog.hidden = false;
        rows = null;
        root.className = 'modal';
        el(dialog, 'h2', item.title || item.name);
        el(dialog, 'p', item.overview || 'Нет описания');
        var message = el(dialog, 'p', '');
        button(dialog, 'Закрыть', closeDialog).focus();
        if (item.progress) {
            message.textContent = item.progress.label + (item.progress.percent == null ? '' : ' · ' + item.progress.percent + '%');
            return;
        }
        if (info.status >= 2) {
            var progress = requests.state(info);
            message.textContent = progress.label + (progress.percent == null ? '' : ' · ' + progress.percent + '%');
            return;
        }
        var isSeries = item.mediaType === 'tv';
        var send = button(dialog, isSeries ? 'Запросить все сезоны' : 'Запросить фильм', function () {
            if (send.disabled) return;
            send.disabled = true;
            rows = null;
            dialog.querySelector('button').focus();
            message.textContent = 'Отправка…';
            var body = { mediaId: item.id, mediaType: item.mediaType };
            if (isSeries) body.seasons = 'all';
            var ticket = generation, account = tv.credentials();
            api(proxy + '/request', body).then(function () {
                if (account !== tv.credentials()) return;
                requests.remember(item);
                if (ticket !== generation) return;
                message.textContent = 'Заявка отправлена';
                item.mediaInfo = { status: 2 };
                tile.lastChild.textContent = 'Seerr · Заявка отправлена';
            }, function () {
                message.textContent = 'Нет подтверждения. Проверьте заявки в Seerr.';
            });
        });
    }

    function posterImage(art, url) {
        // Old webOS trust stores may reject TMDB. Only public, validated
        // poster paths can use the fallback when explicitly enabled in the profile.
        var poster = art.querySelector('img') || el(art, 'img');
        var fallback = storage.get('allowHttpPosters') === true;
        if (fallback) poster.onerror = function () {
            poster.onerror = null;
            useLocalHttpArtwork = true;
            poster.src = url.replace('https:', 'http:');
        };
        poster.alt = '';
        poster.src = fallback && useLocalHttpArtwork ? url.replace('https:', 'http:') : url;
    }

    function card(item, remote, parent) {
        var tile = button(parent || grid, '', function () {
            tile.focus();
            if (remote) inspect(item, tile);
            else details(item.Id);
        });
        tile.className = 'tile';
        var art = el(tile, 'span');
        art.className = 'art';
        var title, meta, url;
        if (remote) {
            title = item.title || item.name;
            meta = 'Seerr · ' + (item.mediaType === 'tv' ? 'Сериал' : 'Фильм') + ' ' +
                (item.releaseDate || item.firstAirDate || '').slice(0, 4);
            if (/^\/[\w.-]+$/.test(item.posterPath)) url = 'https://image.tmdb.org/t/p/w185' + item.posterPath;
        } else {
            title = item.SeriesName || item.Name;
            if (item.SeriesName) {
                var code = '';
                if (typeof item.ParentIndexNumber === 'number' && typeof item.IndexNumber === 'number') {
                    code = 'S' + item.ParentIndexNumber + 'E' + item.IndexNumber + ' · ';
                }
                meta = code + item.Name;
            } else {
                meta = (item.Type === 'Series' ? 'Сериал' : 'Фильм') + ' ' + (item.ProductionYear || '');
            }
            var percent = item.UserData && item.UserData.PlayedPercentage;
            if (percent) meta = Math.round(percent) + '% · ' + meta;
            else if (item._nextUp) meta = 'Далее · ' + meta;
            var tag = item.ImageTags && item.ImageTags.Primary;
            var imageId = item.Id;
            if (mode === 1 && (item.Type === 'Episode' || item.SeriesId)) {
                imageId = item.SeriesId;
                tag = item.SeriesPrimaryImageTag;
            } else if (!tag && item.SeriesId && item.SeriesPrimaryImageTag) {
                tag = item.SeriesPrimaryImageTag;
                imageId = item.SeriesId;
            }
            if (imageId && (tag || mode === 1)) url = tv.url('/Items/' + encodeURIComponent(imageId) +
                '/Images/Primary?maxWidth=240&maxHeight=320&quality=80' + (tag ? '&tag=' + encodeURIComponent(tag) : ''));
        }
        if (remote && url) {
            tile.dataset.path = item.posterPath;
            posterImage(art, url);
        } else if (url) art.style.backgroundImage = 'url("' + url + '")';
        el(tile, 'b', title);
        el(tile, 'small', meta);
        return tile;
    }

    // Keep independently paged sources. Switching between them needs no network round trip.
    var sources, selected = 0, offset = 0;
    function render() {
        var source = sources[selected];
        grid.textContent = footer.textContent = '';
        rows = null;
        var list = source.list;
        list.slice(offset, offset + size).forEach(function (item) { card(item, selected === 1); });
        status.textContent = source.error || (source.pending ? 'Загрузка…' :
            (list.length ? 'Страница ' + (page + 1) : 'Ничего не найдено'));
        if (mode === 5 && selected === 1 && list.length) status.textContent = 'Seerr · ' + list.length + ' на странице';
        if (mode === 5) {
            sources.forEach(function (s, i) {
                var label = (i ? 'Seerr' : 'Jellyfin') + (s.pending ? ' …' : s.error ? ' !' : ' · ' + s.list.length);
                button(footer, label, function () {
                    selected = i;
                    offset = 0;
                    render();
                    (grid.firstChild || footer.children[i]).focus();
                }).className = selected === i ? 'current' : '';
            });
        }
        function change(delta) {
            if ((delta > 0 && list.length > offset + size) || (delta < 0 && offset)) {
                offset += delta * size;
                render();
                grid.firstChild.focus();
            } else {
                page += delta;
                offset = 0;
                nav.children[mode + 1].focus();
                load(true);
            }
        }
        if (mode === 2 || mode === 3 || mode === 4) {
            button(footer, 'Порядок · ' + ['А–Я','Недавно добавлено','Год выхода','Рейтинг'][sort], function () {
                sort = (sort + 1) % 4;
                page = 0;
                nav.children[mode + 1].focus();
                load();
            });
        }
        if (page || offset) button(footer, '‹ Назад', function () { change(-1); });
        if (source.more || list.length > offset + size) button(footer, 'Дальше ›', function () { change(1); });
        if (source.error) button(footer, 'Повторить', function () { nav.children[mode + 1].focus(); load(true); });
    }

    // Keep requests separate from search. Ignore results after page changes and logout.
    var jobs = [], poll, hero, feature, queue;
    function fetchExtra(path) {
        var job = api(path);
        jobs.push(job);
        function remove() {
            var i = jobs.indexOf(job);
            if (i !== -1) jobs.splice(i, 1);
        }
        job.then(remove, remove);
        return job;
    }
    function stopExtra() {
        clearTimeout(poll);
        jobs.forEach(function (job) { job.abort(); });
        jobs = [];
    }
    function meter(tile, item) {
        var p = item.progress, art = tile.firstChild, label = tile.lastChild;
        var overlay = art.querySelector('em');
        if (!overlay) overlay = el(art,'em');
        overlay.textContent = '';
        tile.className = 'tile' + (p.id ? '' : ' waiting');
        if (p.percent != null) {
            el(overlay,'strong',p.percent + '%');
            var track = el(overlay,'i');
            el(track,'span').style.width = p.percent + '%';
        } else if (!p.id) el(overlay,'span',p.label);
        label.textContent = p.label;
        tile.children[1].textContent = item.title || 'Заявка Seerr';
        if (tile.dataset.path !== item.posterPath && /^\/[\w.-]+$/.test(item.posterPath)) {
            tile.dataset.path = item.posterPath;
            posterImage(art, 'https://image.tmdb.org/t/p/w185' + item.posterPath);
        }
    }

    function requested(token, compact) {
        function active() { return generation === token; }
        requests.list(fetchExtra, active, function (items, offline) {
            var target = compact ? queue : grid;
            var count = compact ? 2 : size;
            if (compact) {
                items = items.filter(function (x) { return !x.completed; });
                items.sort(function (a,b) { return Number(b.progress.percent != null) - Number(a.progress.percent != null); });
            }
            var visible = items.slice(page * count, (page + 1) * count);
            if (!compact) {
                status.textContent = offline ? 'Список Seerr недоступен' : items.length ? 'Мои заявки · ' + items.length : 'Пока нет заявок';
                function move(n) { page += n; nav.children[9].focus(); load(); }
                if (page) button(footer, '‹ Назад', function () { move(-1); });
                if (items.length > (page + 1) * count) button(footer, 'Дальше ›', function () { move(1); });
                if (offline) button(footer,'Обновить',function () { move(0); });
            }
            if (!visible.length) { rows = null; return; }
            if (compact) {
                queue.hidden = false;
                el(queue,'h3','Мои заявки');
            }
            var tiles = visible.map(function (item) {
                var tile = card(item, true, target);
                meter(tile, item);
                return tile;
            });
            rows = null;
            function schedule() {
                if (visible.some(function (item) { return !item.progress.id && !item.completed; }))
                    poll = setTimeout(syncQueue, 30000);
            }
            function syncQueue() {
                if (!active()) return;
                if (document.hidden || document.getElementById('screen') || document.getElementById('cinema') || !dialog.hidden) {
                    poll = setTimeout(syncQueue, 5000);
                    return;
                }
                // One request per screen, even for twelve simultaneous downloads.
                requests.list(fetchExtra, active, function (fresh, offline) {
                    var needDetails = false;
                    visible.forEach(function (item, i) {
                        if (item.progress.id || item.completed) return;
                        var match = fresh.filter(function (x) { return x.id === item.id && x.mediaType === item.mediaType; })[0];
                        if (offline || !match || !match.request || !item.title) {
                            item.retry = needDetails = true;
                            return;
                        }
                        item.request = match.request;
                        item.mediaInfo = match.mediaInfo;
                        item.progress = match.progress;
                        item.completed = match.completed;
                        meter(tiles[i],item);
                    });
                    if (needDetails) cycle(true);
                    else schedule();
                });
            }
            function cycle(retryOnly) {
                if (!active()) return;
                if (document.hidden || document.getElementById('screen') || document.getElementById('cinema') || !dialog.hidden) {
                    poll = setTimeout(function () { cycle(retryOnly); }, 5000);
                    return;
                }
                var next = 0, pending = 0;
                function pump() {
                    if (!active()) return;
                    while (next < visible.length && pending < 2) {
                        var i = next++;
                        if (retryOnly && !visible[i].retry) continue;
                        visible[i].retry = false;
                        if (visible[i].progress.id && visible[i].title) continue;
                        pending++;
                        update(i);
                    }
                    if (!pending) schedule();
                }
                function update(i) {
                    requests.refresh(visible[i], fetchExtra, function (item) {
                        if (!active()) return;
                        pending--;
                        if (!item) {
                            item = visible[i];
                            item.progress = {label:'Нет связи'};
                        }
                        meter(tiles[i],item);
                        pump();
                    });
                }
                pump();
            }
            cycle();
        });
    }

    function home(token) {
        status.textContent = 'Загрузка…';
        heading.textContent = 'Недавно добавлено';
        var suffix = '&userId=' + encodeURIComponent(user) + '&imageTypeLimit=1&fields=Overview,Genres';
        function show(item) {
            if (token !== generation || !item) return;
            feature.textContent = '';
            var tag = item.BackdropImageTags && item.BackdropImageTags[0];
            var kind = tag ? 'Backdrop/0' : 'Primary';
            var id = item.Id;
            if (tag || item.ImageTags && item.ImageTags.Primary) {
                var path = tv.url('/Items/' + id + '/Images/' + kind + '?maxWidth=1200&quality=80');
                hero.style.backgroundImage = 'url("' + path + '")';
            }
            el(feature,'small','ВЫБОР НА ВЕЧЕР');
            el(feature,'h1',item.Name);
            el(feature,'div',[item.ProductionYear, (item.Genres || []).slice(0,2).join(' · '),
                item.CommunityRating && '★ ' + item.CommunityRating].filter(Boolean).join('   ·   '));
            el(feature,'p',item.Overview || '');
            button(feature,'Подробнее',function () { details(id); });
            rows = null;
        }
        var latest = fetchExtra('/Items?recursive=true&includeItemTypes=Movie,Series&sortBy=DateCreated&sortOrder=Descending&limit=6' + suffix);
        var pick = fetchExtra('/Items?recursive=true&includeItemTypes=Movie&isPlayed=false&sortBy=Random&limit=1' + suffix)
            .then(function (d) { return d.Items && d.Items[0]; },function () { return null; });
        var fallback = latest.then(function (d) {
            if (token !== generation) return;
            var list = (d.Items || []).slice(0,6);
            list.forEach(function (item) { card(item,false); });
            status.textContent = list.length ? '' : 'Нет новых фильмов';
            rows = null;
            return list[0];
        }, function () {
            if (token !== generation) return;
            status.textContent = 'Не удалось загрузить библиотеку';
            button(footer,'Повторить',function () { nav.children[1].click(); });
            rows = null;
        });
        pick.then(function (item) { if (item) show(item); else fallback.then(show); });
        requested(token,true);
    }

    function episodeTime(item) {
        var date = item.UserData && item.UserData.LastPlayedDate;
        if (!date) return 0;
        var time = Date.parse(date);
        return isNaN(time) ? 0 : time;
    }

    function isLaterEpisode(candidate, episode) {
        var season = candidate.ParentIndexNumber, currentSeason = episode.ParentIndexNumber;
        if (!(season > 0) || !(currentSeason > 0)) return false;
        return season > currentSeason || (season === currentSeason &&
            candidate.IndexNumber > (episode.IndexNumberEnd || episode.IndexNumber));
    }

    function mergeContinue(resumeItems, nextUpItems) {
        var result = [], bySeries = {}, i, item, existing;
        for (i = 0; i < resumeItems.length; i++) {
            item = resumeItems[i];
            if (!item.SeriesId) {
                result.push(item);
                continue;
            }
            existing = bySeries[item.SeriesId];
            if (!existing) {
                bySeries[item.SeriesId] = {index: result.length, time: episodeTime(item)};
                result.push(item);
            } else {
                var time = episodeTime(item);
                if (time > existing.time) {
                    existing.time = time;
                    result[existing.index] = item;
                }
            }
        }
        for (i = 0; i < nextUpItems.length; i++) {
            item = nextUpItems[i];
            existing = item.SeriesId && bySeries[item.SeriesId];
            if (existing) {
                if (!result[existing.index]._nextUp && isLaterEpisode(item, result[existing.index])) {
                    item._nextUp = true;
                    result[existing.index] = item;
                }
                continue;
            }
            if (item.SeriesId) bySeries[item.SeriesId] = {index: result.length, time: 0};
            item._nextUp = true;
            result.push(item);
        }
        return result;
    }

    function continueWatching(token) {
        var s = sources[0];
        var suffix = '&userId=' + encodeURIComponent(user) + '&limit=50&enableImageTypes=Primary&imageTypeLimit=1';
        var results = [null, null], done = [false, false];
        function fetchPart(path, index) {
            var request = fetchExtra(path);
            var timeout = setTimeout(function () { finish(null); request.abort(); }, 15000);
            function finish(data) {
                if (token !== generation || done[index]) return;
                clearTimeout(timeout);
                done[index] = true;
                results[index] = data && Array.isArray(data.Items) ? data.Items : null;
                if (!done[0] || !done[1]) return;
                s.pending = false;
                if (!results[0] && !results[1]) {
                    s.error = 'Jellyfin недоступен';
                } else {
                    s.list = mergeContinue(results[0] || [], results[1] || []);
                    s.more = false;
                }
                var focused = Array.prototype.indexOf.call(footer.children, document.activeElement);
                render();
                if (focused >= 0) (footer.children[focused] || grid.firstChild || input).focus();
            }
            request.then(finish, function () { finish(null); });
        }
        fetchPart('/UserItems/Resume?mediaTypes=Video' + suffix, 0);
        fetchPart('/Shows/NextUp?enableResumable=false' + suffix, 1);
    }

    function cancelLists() {
        stopExtra();
        if (!sources) return;
        sources.forEach(function (s) {
            if (s.pending && s.request) s.request.abort();
            clearTimeout(s.timeout);
        });
    }

    function load(keepSource) {
        clearTimeout(debounce);
        var token = ++generation;
        cancelLists();
        if (!keepSource) selected = mode === 6 ? 1 : 0;
        offset = 0;
        heading.textContent = mode === 6 ? 'Популярное в Seerr' : tabs[mode];
        input.hidden = mode !== 5;
        for (var i = 0; i < tabs.length; i++) nav.children[i + 1].className = i === mode ? 'current' : '';
        grid.textContent = footer.textContent = '';
        rows = null;
        hero.hidden = mode !== 0;
        hero.style.backgroundImage = '';
        feature.textContent = queue.textContent = '';
        queue.hidden = true;
        root.dataset.mode = mode;
        if (mode === 0) return home(token);
        if (mode === 8) { status.textContent = 'Загрузка…'; return requested(token,false); }
        var query = encodeURIComponent(input.value.trim());
        if (mode === 5 && !query) {
            status.textContent = 'Введите название';
            return;
        }
        sources = [{list: [], pending: true}, {list: [], pending: true}];
        render();
        var initialSearch = mode === 5 && !keepSource;
        function fetchList(path, index) {
            var s = sources[index];
            function finish(data) {
                if (token !== generation || !s.pending) return;
                clearTimeout(timeout);
                s.pending = false;
                if (!data || !Array.isArray(index ? data.results : data.Items)) {
                    s.error = (index ? 'Seerr' : 'Jellyfin') + ' недоступен';
                } else if (index) {
                    s.list = data.results.filter(function (x) { return x.mediaType === 'movie' || x.mediaType === 'tv'; });
                    s.more = page + 1 < data.totalPages;
                } else {
                    s.list = data.Items;
                    s.more = (page + 1) * size < data.TotalRecordCount;
                }
                if (initialSearch && !sources[0].pending && !sources[0].list.length &&
                        sources[1].list.length && selected === 0) {
                    selected = 1;
                    index = 1;
                }
                // A late reply must not replace the other source's focused cards.
                if (index !== selected) {
                    if (mode === 5) footer.children[index].textContent = (index ? 'Seerr' : 'Jellyfin') +
                        (s.error ? ' !' : ' · ' + s.list.length);
                } else {
                    var focused = Array.prototype.indexOf.call(footer.children, document.activeElement);
                    render();
                    if (focused >= 0) (footer.children[focused] || grid.firstChild || input).focus();
                }
            }
            var request = api(path);
            var timeout = s.timeout = setTimeout(function () { finish(null); request.abort(); }, 15000);
            s.request = request;
            request.then(finish, function () { finish(null); });
        }
        if (mode === 1) {
            continueWatching(token);
            return;
        }
        if (mode === 6) {
            fetchList(proxy + '/discover/trending?page=' + (page + 1), 1);
            return;
        }
        var path = '/Items?recursive=true&includeItemTypes=' +
            (mode === 2 ? 'Movie' : mode === 3 ? 'Series' : 'Movie,Series');

        if (mode === 2 || mode === 3 || mode === 4) path += '&sortBy=' +
            ['SortName','DateCreated','PremiereDate','CommunityRating'][sort] + (sort ? '&sortOrder=Descending' : '');
        if (mode === 4) path += '&isFavorite=true';
        if (mode === 5) path += '&searchTerm=' + query;
        fetchList(path + '&userId=' + encodeURIComponent(user) + '&limit=' + size + '&startIndex=' + page * size +
            '&enableTotalRecordCount=true&enableImageTypes=Primary&imageTypeLimit=1', 0);
        if (mode === 5) fetchList(proxy + '/search?query=' + query + '&page=' + (page + 1) + '&language=ru-RU', 1);
    }

    function keys(e) {
        var k = e.keyCode, target = e.target;
        var back = k === 461 || k === 27 || e.key === 'BrowserBack';
        if ((k === 403 || k === 404) && mode === 5 && dialog.hidden && footer.children.length >= 2) {
            e.preventDefault();
            footer.children[k - 403].click();
            return;
        }
        if (k === 9) { e.preventDefault(); return; }
        if (target === input && !back && k !== 38 && k !== 40 && k !== 13) return;
        if (!back && k !== 13 && (k < 37 || k > 40)) return;
        e.preventDefault();
        e.stopPropagation();
        if (back) {
            if (!dialog.hidden) closeDialog();
            else if (target.parentNode !== nav) nav.children[mode + 1].focus();
            else if (mode !== 0 || page) nav.children[1].click();
            else webOS.platformBack();
            return;
        }
        if (k === 13) {
            if (target === input) {
                if (!grid.firstChild && !footer.firstChild) load();
                (grid.firstChild || footer.firstChild || input).focus();
            } else if (!e.repeat) target.click();
            return;
        }
        if (dialog.hidden && target.parentNode === nav) {
            if (k === 40) (input.hidden ? feature.querySelector('button') || queue.querySelector('button') ||
                grid.firstChild || footer.firstChild || target : input).focus();
            if (k === 37 && target.previousElementSibling.tagName === 'BUTTON') target.previousElementSibling.focus();
            if (k === 39 && target.nextElementSibling) target.nextElementSibling.focus();
            return;
        }
        if (!rows) {
            rows = dialog.hidden ? [] : [Array.prototype.slice.call(dialog.querySelectorAll('button:enabled'))];
            if (dialog.hidden) {
                if (!input.hidden) rows.push([input]);
                var heroButtons = hero.querySelectorAll('button');
                if (!hero.hidden && heroButtons.length) rows.push(Array.prototype.slice.call(heroButtons));
                for (var i = 0; i < grid.children.length; i += cols) rows.push(Array.prototype.slice.call(grid.children, i, i + cols));
                if (footer.children.length) rows.push(Array.prototype.slice.call(footer.children));
            }
        }
        for (var r = 0; r < rows.length; r++) {
            var c = rows[r].indexOf(target);
            if (c === -1) continue;
            if (k === 37 || k === 39) c += k === 37 ? -1 : 1;
            else r += k === 38 ? -1 : 1;
            if (c < 0 || r < 0) { if (dialog.hidden) nav.children[mode + 1].focus(); return; }
            if (rows[r]) (rows[r][Math.min(c, rows[r].length - 1)] || target).focus();
            break;
        }
    }

    function start(uid, server) {
        requests.start(server, uid);
        if (!root) build();
        root.hidden = false;
        user = uid;
        mode = page = sort = 0;
        input.value = '';
        load();
        nav.children[1].focus();
    }

    function stop() {
        generation++;
        cancelLists();
        clearTimeout(debounce);
        if (root) {
            root.parentNode.removeChild(root);
            root = sources = rows = lastFocus = null;
        }
    }

    function refreshContinue() {
        if (!root || mode !== 1) return false;
        nav.children[2].focus();
        load();
        return true;
    }

    return { start: start, stop: stop, refreshContinue: refreshContinue };
}());
