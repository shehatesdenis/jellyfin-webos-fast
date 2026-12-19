// SPDX-License-Identifier: MPL-2.0
// Keep focus and rendering outside Jellyfin Web's spatial navigation tree.
var fastMenu = (function () {
    'use strict';
    var root, nav, heading, input, grid, status, footer, dialog;
    var user, mode, page, generation = 0, rows, lastFocus, debounce;
    var size = 12, cols = 6;
    var tabs = ['Новинки', 'Продолжить', 'Фильмы', 'Сериалы', 'Избранное', 'Поиск', 'Seerr', 'Профиль'];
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
        var icons = [
            'M12 2l2.8 6.7L22 12l-7.2 3.3L12 22l-2.8-6.7L2 12l7.2-3.3Z',
            'M4 6a10 10 0 1 1-1 10M3 2v5h5M10 8l6 4-6 4Z',
            'M3 4h18v16H3ZM7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4',
            'M2 4h20v13H2ZM8 21h8M12 17v4',
            'M12 21L3 12C-2 5 7 0 12 7c5-7 14-2 9 5Z',
            'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM15 15l7 7',
            'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM16 8l-2 6-6 2 2-6Z',
            'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21a8 7 0 0 1 16 0Z'
        ];
        tabs.forEach(function (name, i) {
            var tab = button(nav, name, function () {
                if (i === 7) {
                    tv.settings();
                } else {
                    mode = i;
                    page = 0;
                    load();
                    (mode === 5 ? input : nav.children[i + 1]).focus();
                }
            });
            tab.insertAdjacentHTML('afterbegin', '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="' + icons[i] + '"/></svg>');
        });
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
        var id = info.jellyfinMediaId || info.jellyfinMediaId4k;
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
        if (info.status >= 2) {
            message.textContent = ['','','Заявка на рассмотрении','В обработке','Частично доступно','В медиатеке','Удалено'][info.status] || 'Проверьте статус в Seerr';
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
            api(proxy + '/request', body).then(function () {
                message.textContent = 'Заявка отправлена';
                item.mediaInfo = { status: 2 };
                tile.lastChild.textContent = 'Seerr · Заявка отправлена';
            }, function () {
                message.textContent = 'Нет подтверждения. Проверьте заявки в Seerr.';
            });
        });
    }

    function card(item, remote) {
        var tile = button(grid, '', function () {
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
            meta = item.SeriesName ? item.Name : (item.Type === 'Series' ? 'Сериал' : 'Фильм') + ' ' + (item.ProductionYear || '');
            var percent = item.UserData && item.UserData.PlayedPercentage;
            if (percent) meta = Math.round(percent) + '% · ' + meta;
            var tag = item.ImageTags && item.ImageTags.Primary;
            if (tag) url = tv.url('/Items/' + item.Id + '/Images/Primary?maxWidth=240&maxHeight=320&quality=80&tag=' + encodeURIComponent(tag));
        }
        if (remote && url) {
            // Old webOS trust stores may reject TMDB. Only public, validated
            // poster paths can use the fallback when explicitly enabled in the profile.
            var poster = el(art, 'img');
            var fallback = storage.get('allowHttpPosters') === true;
            if (fallback) poster.onerror = function () {
                poster.onerror = null;
                useLocalHttpArtwork = true;
                poster.src = url.replace('https:', 'http:');
            };
            poster.alt = '';
            poster.src = fallback && useLocalHttpArtwork ? url.replace('https:', 'http:') : url;
        } else if (url) art.style.backgroundImage = 'url("' + url + '")';
        el(tile, 'b', title);
        el(tile, 'small', meta);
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
        if (page || offset) button(footer, '‹ Назад', function () { change(-1); });
        if (source.more || list.length > offset + size) button(footer, 'Дальше ›', function () { change(1); });
        if (source.error) button(footer, 'Повторить', function () { nav.children[mode + 1].focus(); load(true); });
    }

    function cancelLists() {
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
        if (mode === 6) {
            fetchList(proxy + '/discover/trending?page=' + (page + 1), 1);
            return;
        }
        var path = mode === 1 ? '/UserItems/Resume?mediaTypes=Video' : '/Items?recursive=true&includeItemTypes=' +
            (mode === 2 ? 'Movie' : mode === 3 ? 'Series' : 'Movie,Series');
        if (mode === 0) path += '&sortBy=DateCreated&sortOrder=Descending';
        if (mode === 2 || mode === 3 || mode === 4) path += '&sortBy=SortName';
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
            if (k === 39) (input.hidden ? grid.firstChild || footer.firstChild || target : input).focus();
            if (k === 38 && target.previousElementSibling.tagName === 'BUTTON') target.previousElementSibling.focus();
            if (k === 40 && target.nextElementSibling) target.nextElementSibling.focus();
            return;
        }
        if (!rows) {
            rows = dialog.hidden ? [] : [Array.prototype.slice.call(dialog.querySelectorAll('button:enabled'))];
            if (dialog.hidden) {
                if (!input.hidden) rows.push([input]);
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

    function start(uid) {
        if (!root) build();
        root.hidden = false;
        user = uid;
        mode = page = 0;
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

    return { start: start, stop: stop };
}());
