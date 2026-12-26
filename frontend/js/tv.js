// SPDX-License-Identifier: MPL-2.0
var tv = (function () {
    'use strict';
    var base, serverId, session, storageKey, panel, controls, back, origin, revision = 0, poll, playbackChanged;
    function url(path) { return transport.resolve(base + path); }

    function api(path, data, method) {
        var current = path.indexOf('/QuickConnect/') === 0 || path === '/Users/AuthenticateWithQuickConnect' ? null : session;
        var req = new XMLHttpRequest();
        var promise = new Promise(function (resolve, reject) {
            req.open(method || (data ? 'POST' : 'GET'), url(path));
            req.timeout = 20000;
            var device = window.FastTV ? 'Android TV' : 'LG webOS';
            var auth = 'MediaBrowser Client="Jellyfin Fast", Device="' + device + '", DeviceId="' +
                appInfo.deviceId + '", Version="' + appInfo.appVersion + '"';
            if (current) auth += ', Token="' + current.AccessToken + '"';
            req.setRequestHeader('Authorization', auth);
            if (data) req.setRequestHeader('Content-Type', 'application/json');
            req.onload = function () {
                if (req.status === 401 && current && current === session && path.indexOf('/JellyfinEnhanced/') !== 0) {
                    reset();
                    login('Сеанс истёк. Войдите заново.');
                }
                if (req.status < 200 || req.status >= 300) return reject(req.status);
                try { resolve(req.responseText ? JSON.parse(req.responseText) : null); }
                catch (err) { reject(err); }
            };
            req.onabort = req.onerror = req.ontimeout = function () { reject(0); };
            req.send(data ? JSON.stringify(data) : null);
        });
        promise.abort = function () { req.abort(); };
        return promise;
    }

    function node(tag, label) {
        var n = document.createElement(tag);
        n.textContent = label || '';
        panel.appendChild(n);
        return n;
    }

    function control(tag, label, action) {
        var n = node(tag, label);
        controls.push(n);
        if (action) n.onclick = action;
        if (controls.length === 1) n.focus();
        return n;
    }

    function btn(label, action) { return control('button', label, action); }

    function keys(e) {
        var k = e.keyCode, i = controls.indexOf(e.target);
        var editing = e.target.tagName === 'INPUT';
        e.stopPropagation();
        if (k === 461 || k === 27 || e.key === 'BrowserBack') back();
        else if (k === 13 && !editing) {
            if (!e.repeat) e.target.click();
        } else if (k === 38 || k === 40 || k === 9 || (editing && k === 13) || (!editing && (k === 37 || k === 39))) {
            var step = k === 38 || k === 37 ? -1 : 1;
            do { i += step; } while (controls[i] && controls[i].disabled);
            var next = controls[i];
            if (next) next.focus();
        } else return;
        e.preventDefault();
    }

    function screen(title, previous) {
        cancelPending();
        if (!panel) {
            origin = document.activeElement;
            panel = document.createElement('div');
            panel.id = 'screen';
            panel.onmousedown = function (e) {
                if (e.target.tagName !== 'INPUT' && e.target.tagName !== 'BUTTON') e.preventDefault();
            };
            document.body.appendChild(panel);
            panel.addEventListener('keydown', keys);
        }
        document.body.classList.remove('offeringUpdate');
        panel.className = '';
        panel.removeAttribute('role');
        panel.textContent = '';
        panel.scrollTop = 0;
        controls = [];
        back = previous || close;
        node('h1', title);
        return ++revision;
    }

    function close() {
        revision++;
        cancelPending();
        if (panel) panel.parentNode.removeChild(panel);
        document.body.classList.remove('offeringUpdate');
        panel = null;
        if (playbackChanged) {
            playbackChanged = false;
            if (fastMenu.refreshContinue()) return;
        }
        if (origin && document.body.contains(origin) && origin !== document.body) origin.focus();
        else if (document.querySelector('#fast nav button')) document.querySelector('#fast nav button').focus();
    }

    function servers() {
        syncPlay.leave();
        close();
        fastMenu.stop();
        document.querySelector('.container').style.display = '';
        startDiscovery();
        navigationInit();
    }

    function reset() {
        syncPlay.leave();
        session = null;
        storage.remove(storageKey);
        fastMenu.stop();
        close();
        player.stop();
    }

    function enter(result) {
        if (session && session.AccessToken !== result.AccessToken) {
            syncPlay.leave();
            api('/Sessions/Logout', null, 'POST').catch(function () {});
            fastMenu.stop();
        }
        session = { AccessToken: result.AccessToken, id: result.User.Id, name: result.User.Name };
        storage.set(storageKey, session);
        close();
        fastMenu.start(session.id,serverId);
    }

    function login(error) {
        var key = screen('Вход в Jellyfin', servers);
        var note = node('p', error || base);
        var paired = transport.pairing(serverId);
        btn('Быстрое подключение', function () { quick(); });
        var name = control('input');
        name.placeholder = 'Имя пользователя';
        var pw = control('input');
        pw.type = 'password';
        pw.placeholder = 'Пароль';
        var busy = false;
        btn('Войти', function () {
            if (busy) return;
            busy = true;
            cancelPending();
            if (paired) hideCode();
            note.textContent = 'Вход…';
            api('/Users/AuthenticateByName', { Username: name.value, Pw: pw.value }).then(function (result) {
                if (key === revision) enter(result);
            }, function (code) {
                if (key !== revision) return;
                busy = false;
                if (paired) begin();
                note.textContent = code === 401 ? 'Проверьте имя и пароль' : 'Ошибка подключения';
            });
            pw.value = '';
        });
        btn('Сменить сервер', servers);
        btn('Обновления', function () { updateScreen(function () { login(); }); });
        if (!paired) return;
        var card = node('aside');
        card.className = 'authPair';
        card.innerHTML = '<strong><img src="assets/authentik.svg" alt="">Authentik</strong>' +
            '<div class="qrSlot"></div><p>Отсканируйте QR-код телефоном, войдите в Authentik и подтвердите подключение телевизора.</p>' +
            '<small aria-live="polite"></small>';
        var slot = card.querySelector('.qrSlot'), status = card.querySelector('small');
        var retry = btn('Обновить QR-код', begin);
        card.appendChild(retry);
        function hideCode() {
            slot.textContent = '';
            status.textContent = '';
            if (document.activeElement === retry) controls[0].focus();
            retry.style.display = 'none';
            if (controls[controls.length - 1] === retry) controls.pop();
        }
        function begin() {
            if (busy) return;
            hideCode();
            startPairing(key, slot, status, function () {
                retry.style.display = '';
                controls.push(retry);
            });
        }
        begin();
    }

    // The QR and the TV proof are separate. No Quick Connect calls on this path.
    var cancelPairing, generation = 0;
    function cancelPending() {
        generation++;
        clearTimeout(poll);
        if (cancelPairing) {
            var cancel = cancelPairing;
            cancelPairing = null;
            cancel();
        }
    }

    function authentik(previous) {
        var key = screen('Вход через Authentik', previous);

        var label = node('p', 'Создание одноразовой ссылки…');
        btn('Отмена', back);
        startPairing(key, panel, label, function () {
            btn('Повторить', function () { authentik(previous); }).focus();
        });
    }

    function startPairing(key, target, label, retry) {
        var service = transport.pairing(serverId), current = ++generation;
        function stale() { return key !== revision || current !== generation; }
        label.textContent = 'Готовим QR-код…';
        if (!service) {
            label.textContent = 'Для этого сервера не настроен сервис входа Jellyfin Fast.';
            return;
        }
        function send(action, data) {
            if (window.androidPair) return window.androidPair(action, data);
            return new Promise(function (resolve, reject) {
                var req = new XMLHttpRequest();
                req.open('POST', service.local + '/v1/' + action);
                req.timeout = 18000;
                req.setRequestHeader('Content-Type', 'application/json');
                req.onerror = req.ontimeout = reject;
                req.onload = function () {
                    if (req.status !== 200) return reject(req.status);
                    try { resolve(JSON.parse(req.responseText)); } catch (e) { reject(e); }
                };
                req.send(JSON.stringify(data));
            });
        }
        function fail() {
            if (stale()) return;
            cancelPending();
            var img = target.querySelector('img');
            if (img) img.remove();
            label.textContent = 'Ссылка истекла или сервис входа недоступен.';
            retry();
        }
        send('new', { server:serverId, device:appInfo.deviceId }).then(function (pair) {
            function cancel() { send('cancel', pair).catch(function () {}); }
            if (stale()) return cancel();
            cancelPairing = cancel;
            if (!pair.ticket) return fail();
            label.textContent = target === panel ? 'Отсканируйте QR-код телефоном и войдите в Authentik.' : 'Код действует 5 минут';
            showQr(service.origin + '/pair#' + pair.ticket, target, stale, fail);
            function check() {
                if (stale()) return;
                send('poll', pair).then(function (result) {
                    if (stale()) return;
                    if (result.pending) poll = setTimeout(check, 2200);
                    else if (result.AccessToken && result.User && result.User.Id) {
                        cancelPairing = null;
                        enter(result);
                    } else fail();
                }, fail);
            }
            poll = setTimeout(check, 1500);
        }, fail);
    }

    function showQr(link, target, stale, fail) {
        function draw() {
            if (stale()) return;
            if (typeof qrcode !== 'function') return fail();
            var qr = qrcode(0, 'M');
            qr.addData(link);
            qr.make();
            var image = document.createElement('img');
            target.appendChild(image);
            image.alt = 'Вход на телефоне';
            image.src = qr.createDataURL(8, 32);
        }
        if (typeof qrcode === 'function') return draw();
        var script = document.createElement('script');
        script.onload = draw;
        script.onerror = fail;
        script.src = 'vendor/qrcode.js';
        document.head.appendChild(script);
    }

    function quick() {
        var key = screen('Быстрое подключение', function () { login(); });
        node('p', 'В открытом Jellyfin на телефоне выберите «Быстрое подключение» и введите код.');
        var code = node('h2', 'Получение кода…');
        btn('Отмена', back);
        function fail() {
            if (key !== revision) return;
            code.textContent = '';
            node('p', 'Код истёк или Quick Connect недоступен. Проверьте подключение и настройки Jellyfin.');
            btn('Повторить', function () { quick(); }).focus();
        }
        api('/QuickConnect/Initiate', null, 'POST').then(function (data) {
            if (key !== revision) return;
            if (!data || !data.Code || !data.Secret) return fail();
            code.textContent = data.Code;
            var tries = 0;
            function check() {
                if (key !== revision) return;
                if (++tries > 90) return fail();
                api('/QuickConnect/Connect?secret=' + encodeURIComponent(data.Secret)).then(function (state) {
                    if (key !== revision) return;
                    if (!state.Authenticated) poll = setTimeout(check, 2500);
                    else api('/Users/AuthenticateWithQuickConnect', { Secret: data.Secret }).then(function (result) {
                        if (key === revision) enter(result);
                    }, fail);
                }, fail);
            }
            check();
        }, fail);
    }

    function connect(address, id) {
        serverId = id;
        var oldKey = 'fast:' + address.replace(/\/+$/, '') + ':' + id;
        address = transport.canonical(address, id);
        base = address.replace(/\/+$/, '');
        storageKey = 'fast:' + base + ':' + id;
        if (oldKey !== storageKey && storage.exists(oldKey)) {
            if (!storage.exists(storageKey)) storage.set(storageKey, storage.get(oldKey));
            storage.remove(oldKey);
        }
        session = storage.get(storageKey);
        if (!session) return login();
        var key = screen('Проверка входа…', servers);
        btn('Назад', servers);
        api('/Users/Me').then(function (me) {
            if (revision !== key) return;
            session.id = me.Id;
            session.name = me.Name;
            close();
            fastMenu.start(me.Id,serverId);
        }, function () { if (revision === key) servers(); });
    }

    function fullWeb() {
        syncPlay.leave();
        if (window.FastTV) { window.FastTV.web(url('/web/index.html')); return; }
        var original = session;
        getTextToInject(function (bundle) {
            if (session !== original) return;
            close();
            fastMenu.stop();
            handoff(url('/web/index.html'), bundle);
        }, function () {
            if (session !== original) return;
            screen('Jellyfin Web');
            node('p', 'Не удалось загрузить интерфейс телевизора.');
            btn('К каталогу', close).focus();
        });
    }

    var offered, manualCheck = false;
    function checkOnLaunch() {
        updates.check(function (item) {
            if (!updates.newer(item.version, appInfo.appVersion)) return;
            function offer() {
                if (offered || manualCheck || syncPlay.group()) return;
                if (panel || document.hidden || document.activeElement.tagName === 'INPUT' ||
                        document.querySelector('#cinema, #fast.modal') || document.querySelector('#busy').offsetWidth) {
                    setTimeout(offer, 3000);
                    return;
                }
                if (!transport.canUpgrade()) return;
                offered = true;
                screen('Доступно обновление Jellyfin Fast');
                document.body.classList.add('offeringUpdate');
                panel.className = 'updateOffer';
                panel.setAttribute('role','dialog');
                node('p', 'Версия ' + item.version + ' · Сервер, вход и настройки сохранятся. При установке приложение закроется.');
                btn('Обновить', function () { updateScreen(close, item); });
                btn('Позже', close);
            }
            setTimeout(offer, 1000);
        });
    }

    function updateScreen(previous, installNow) {
        manualCheck = true;
        var key = screen('Обновления', previous);
        node('p', (window.FastTV ? 'Android TV' : 'webOS') + '  ·  Jellyfin Fast ' + appInfo.appVersion);
        var status = node('p', 'Проверяем подписанный список версий…');
        var action = btn('Назад', previous);
        function retry(text) {
            status.textContent = text;
            action.textContent = 'Проверить ещё раз';
            action.onclick = function () { updateScreen(previous); };
        }
        function report(r) {
            if (key !== revision) return;
            if (r.busy) return retry('Проверка или установка уже запущена.');
            if (r.error) {
                var reasons = {tls:'Ошибка сертификата GitHub. Проверьте дату на устройстве.',
                    signature:'Подпись списка обновлений не прошла проверку.', format:'Некорректный список версий.',
                    timeout:'Сервер обновлений не ответил вовремя.', http:'GitHub не вернул список версий.',
                    network:'Не удалось подключиться к GitHub.'};
                return retry(reasons[r.reason] || 'Не удалось получить или проверить обновление. Проверьте сеть и дату на устройстве.');
            }
            if (r.profileError) return retry('Не удалось сохранить профиль. Обновление остановлено.');
            if (r.manual) {
                status.textContent = 'Homebrew Channel не смог установить обновление. Проверьте его доступность или установите IPK поверх текущей версии через webOS Dev Manager.';
                node('p','github.com/shehatesdenis/jellyfin-webos-fast/releases/latest').className = 'ssoLink';
                return;
            }
            if (r.installer) return retry('Подтвердите обновление в системном окне Android.');
            if (r.installed) { status.textContent = 'Обновление установлено. Откройте приложение заново.'; return; }
            if (typeof r.progress === 'number') {
                status.textContent = 'Загрузка и проверка пакета… ' + (r.progress ? r.progress + '%' : '');
                return;
            }
            if (!updates.newer(r.version, appInfo.appVersion)) return retry('Установлена актуальная версия.');
            if (!transport.canUpgrade()) return report({profileError:true});
            status.textContent = 'Доступна версия ' + r.version + '. Обновление сохранит сервер, вход и настройки профиля.';
            node('p','Во время установки приложение закроется. Не удаляйте текущую версию.');
            btn('Установить ' + r.version, function () {
                this.disabled = true;
                action.focus();
                beginInstall(r);
            });
        }
        function beginInstall(item) {
            status.textContent = 'Подготовка обновления…';
            updates.install(item, report);
        }
        if (installNow) beginInstall(installNow);
        else updates.check(report);
    }

    function serverUpdates() {
        updateScreen(close);
    }

    function settings() {
        screen(session.name);
        node('p', base);
        btn('К каталогу', close);
        btn('SyncPlay · ' + (syncPlay.group() ? syncPlay.group().GroupName : 'Совместный просмотр'), function () { syncScreen(); });
        btn('Обновления', function () { updateScreen(settings); });
        if (transport.pairing(serverId)) btn('Войти через Authentik', function () { authentik(settings); });
        btn('Jellyfin Web · полный интерфейс', fullWeb);
        function artworkLabel() {
            return 'Разрешить HTTP для постеров TMDB · ' + (storage.get('allowHttpPosters') ? 'Да' : 'Нет');
        }
        var artwork = btn(artworkLabel(), function () {
            storage.set('allowHttpPosters', !storage.get('allowHttpPosters'));
            artwork.textContent = artworkLabel();
        });
        btn('Сменить сервер', servers);
        btn('Выйти из аккаунта', function () {
            syncPlay.leave();
            api('/Sessions/Logout', null, 'POST').catch(function () {});
            reset();
            login();
        });
    }

    function syncScreen(message) {
        var key = screen('SyncPlay', close);
        var group = syncPlay.group();
        if (group) {
            node('p', 'Вы в группе «' + group.GroupName + '». Выберите фильм или серию в каталоге, чтобы начать совместный просмотр.');
            btn('К каталогу', close);
            btn('Выйти из группы', function () { syncPlay.leave(); close(); });
            return;
        }
        var status = node('p', message || 'Выберите группу или создайте свою.');
        btn('К каталогу', close);
        function join(id, name) {
            screen('Подключение к SyncPlay…', cancel);
            function cancel() { syncPlay.leave(); syncScreen(); }
            btn('Отмена', cancel);
            syncPlay.join(base, id, name, function () { syncScreen(); });
        }
        btn('Создать группу', function () { join(null, name.value.trim() || session.name); });
        btn('Обновить список', function () { syncScreen(); });
        var name = control('input');
        name.placeholder = 'Название группы';
        name.maxLength = 100;
        api('/SyncPlay/List').then(function (groups) {
            if (key !== revision) return;
            node('p', groups.length ? 'Доступные группы' : 'Пока нет доступных групп.');
            groups.forEach(function (g) {
                btn('Войти · ' + g.GroupName + ' (' + (g.Participants || []).length + ')', function () { join(g.GroupId); });
            });
        }, function (code) {
            if (key === revision) status.textContent = code === 403 ? 'Нет прав для SyncPlay.' : 'Список групп недоступен.';
        });
    }

    function failed(key, retry) {
        return function () {
            if (revision !== key) return;
            node('p', 'Не удалось загрузить данные');
            btn('Повторить', retry).focus();
        };
    }

    function listing(series, season, start, previous) {
        var key = screen(season ? season.Name : series.Name, previous);
        btn('Назад', back);
        var path = '/Shows/' + series.Id + (season ? '/Episodes?seasonId=' + season.Id +
            '&startIndex=' + start + '&limit=18' : '/Seasons?isMissing=false');
        function reload() { listing(series, season, start, previous); }
        api(path + '&userId=' + session.id).then(function (data) {
            if (key !== revision) return;
            data.Items.forEach(function (item, i) {
                var label = (item.UserData && item.UserData.Played ? '✓ ' : '') +
                    (season ? item.IndexNumber + '. ' : '') + item.Name;
                var b = btn(label, function () {
                    if (season) details(item.Id, reload);
                    else listing(series, item, 0, reload);
                });
                if (!i) b.focus();
            });
            if (!data.Items.length) node('p', 'Нет доступных серий');
            if (start) btn('Предыдущие серии', function () { listing(series, season, start - 18, previous); });
            if (season && data.TotalRecordCount > start + 18) btn('Следующие серии', function () { listing(series, season, start + 18, previous); });
        }, failed(key, reload));
    }

    // Jellyfin can omit the embedded title from the generated DisplayTitle.
    function audioOptions(item) {
        var source = (item.MediaSources || [])[0] || {};
        var tracks = [];
        function collect(stream) {
            if (stream.Type !== 'Audio' || typeof stream.Index !== 'number') return;
            var track = tracks.filter(function (t) { return t.Index === stream.Index; })[0];
            if (!track) {
                track = {Index:stream.Index};
                tracks.push(track);
            }
            ['Title','DisplayTitle','Language','Codec','ChannelLayout','Channels'].forEach(function (field) {
                var value = String(stream[field] || '').trim();
                if (value && !track[field]) track[field] = value;
            });
        }
        (source.MediaStreams || []).forEach(collect);
        (item.MediaStreams || []).forEach(collect);
        return tracks.map(function (track) {
            var title = track.Title || '';
            var display = track.DisplayTitle || [track.Language, track.Codec && track.Codec.toUpperCase(),
                track.ChannelLayout || (track.Channels && track.Channels + ' кан.')].filter(Boolean).join(' · ');
            var name = display || title;
            if (title && display) {
                if (title.toLowerCase().indexOf(display.toLowerCase()) !== -1) name = title;
                else if (display.toLowerCase().indexOf(title.toLowerCase()) === -1) name = title + ' · ' + display;
            }
            return {index:track.Index, name:name || 'Дорожка ' + track.Index,
                title:audioKey(title), display:audioKey(display), language:audioKey(track.Language)};
        });
    }

    function audioKey(value) {
        return (value || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9\u00c0-\u02af\u0370-\u052f\u0590-\uffef]+/g, ' ').trim();
    }

    // Stream indices belong to a file. Only match the same dub across episodes.
    function matchAudio(choices, saved) {
        if (!saved) return null;
        var matches = choices.filter(function (c) {
            if (saved.language && c.language && saved.language !== c.language) return false;
            if (saved.title) return c.title === saved.title || (!c.title && c.display === saved.display &&
                (' ' + c.display + ' ').indexOf(' ' + saved.title + ' ') !== -1);
            return saved.display && c.display === saved.display;
        });
        if (matches.length === 1) return matches[0];
        var exact = matches.filter(function (c) { return c.display === saved.display; });
        return exact.length === 1 ? exact[0] : null;
    }

    function savedAudio(item) {
        if (!item.SeriesId) return;
        try {
            var saved = storage.get(storageKey + ':audio:' + session.id + ':' + item.SeriesId);
            var choice = matchAudio(audioOptions(item), saved);
            if (choice) return choice.index;
        } catch (ignore) { /* default audio */ }
    }

    function audioPicker(item, selection) {
        var choices = audioOptions(item);
        if (!choices.length) return;
        var pref = item.SeriesId && storageKey + ':audio:' + session.id + ':' + item.SeriesId;
        var saved;
        if (pref) {
            try { saved = storage.get(pref); } catch (ignore) { /* unavailable storage */ }
        }
        var current = choices.filter(function (choice) { return choice.index === selection.audio; })[0] ||
            matchAudio(choices, saved);
        var fallback = saved && !current;
        choices.unshift({index:undefined, name:'Авто'});
        current = current || choices[0];
        selection.audio = current.index;
        var trigger = btn('Звук · ' + current.name, function () {
            var saved = controls, previous = back, scroll = panel.scrollTop;
            var list = node('div');
            list.className = 'audioPicker';
            function dismiss() {
                list.parentNode.removeChild(list);
                controls = saved;
                back = previous;
                panel.scrollTop = scroll;
                trigger.focus();
            }
            back = dismiss;
            controls = [];
            var heading = document.createElement('h1');
            heading.textContent = pref ? 'Озвучка сериала' : 'Аудиодорожка';
            list.appendChild(heading);
            if (pref) {
                var hint = document.createElement('p');
                hint.textContent = fallback ? 'Сохранённая озвучка не найдена. Для этой серии выбран автоматический режим.' :
                    'Выбор действует для всех сезонов. «Авто» сбрасывает сохранённую озвучку.';
                list.appendChild(hint);
            }
            choices.forEach(function (choice, i) {
                var option = document.createElement('button');
                option.textContent = (choice === current ? '✓  ' : '') + (i ? i + '.  ' : '') + choice.name;
                option.onclick = function () {
                    current = choice;
                    selection.audio = choice.index;
                    fallback = false;
                    if (pref) {
                        try {
                            if (choice.index == null) storage.remove(pref);
                            else storage.set(pref, {title:choice.title, display:choice.display, language:choice.language});
                        } catch (ignore) { /* The local choice still applies to this episode. */ }
                    }
                    trigger.textContent = 'Звук · ' + choice.name;
                    dismiss();
                };
                controls.push(option);
                list.appendChild(option);
                if (choice === current) option.focus();
            });
        });
        trigger.className = 'audioChoice';
    }

    function details(id, previous, selection) {
        selection = selection || {};
        var key = screen('Загрузка…', previous);
        btn('Назад', back);
        function reload() { details(id, previous, selection); }
        api('/Items/' + encodeURIComponent(id) + '?userId=' + session.id + '&fields=MediaStreams,MediaSources,Overview').then(function (item) {
            if (key !== revision) return;
            panel.firstChild.textContent = item.Name;
            var poster = node('img');
            poster.src = url('/Items/' + (item.SeriesId || item.Id) + '/Images/Primary?maxWidth=400');
            poster.onerror = function () { poster.hidden = true; };
            node('small', [item.ProductionYear, item.CommunityRating && '★ ' + item.CommunityRating,
                item.RunTimeTicks && Math.round(item.RunTimeTicks / 600000000) + ' мин'].filter(Boolean).join('   ·   '));
            var state = item.UserData || {};
            if (item.Type === 'Series') {
                btn('Сезоны и серии', function () { listing(item, null, 0, reload); }).focus();
            } else {
                var subtitle = -1, problem = node('p'), playing = false;
                function play(start, force) {
                    if (playing) return;
                    if (syncPlay.group()) {
                        problem.textContent = 'Запрашиваем воспроизведение для группы…';
                        syncPlay.play(item, start, selection.audio, subtitle);
                        return;
                    }
                    playing = true;
                    problem.textContent = 'Подготовка видео…';
                    player.play(item, start, selection.audio, subtitle, force, function (error, ticks, saveStop) {
                        if (revision !== key) return;
                        function saved() {
                            playbackChanged = true;
                            reload();
                        }
                        if (saveStop) {
                            problem.textContent = 'Jellyfin не подтвердил сохранение просмотра';
                            var retry = btn('Сохранить просмотр', function () {
                                retry.disabled = true;
                                saveStop().then(function () {
                                    if (revision === key) saved();
                                }, function () {
                                    if (revision !== key) return;
                                    retry.disabled = false;
                                    retry.focus();
                                });
                            });
                            retry.focus();
                            return;
                        }
                        playing = false;
                        if (!error) return saved();
                        problem.textContent = 'Не удалось воспроизвести видео';
                        if (!force) btn('Попробовать через сервер', function () { play(ticks, true); }).focus();
                    });
                }
                var playButton = btn('С начала', function () { play(0); });
                if (state.PlaybackPositionTicks) playButton = btn('Продолжить · ' + player.time(state.PlaybackPositionTicks / 1e7),
                    function () { play(state.PlaybackPositionTicks); });
                else playButton.textContent = 'Смотреть';
                if (syncPlay.group()) {
                    node('p', 'SyncPlay · ' + syncPlay.group().GroupName + ' · Воспроизведение для всей группы');
                    btn('Выйти из группы', function () { syncPlay.leave(); reload(); });
                }
                playButton.focus();
                var streams = item.MediaStreams && item.MediaStreams.length ? item.MediaStreams : (item.MediaSources && item.MediaSources[0] && item.MediaSources[0].MediaStreams) || [];
                audioPicker(item, selection);
                var subs = streams.filter(function (s) { return s.Type === 'Subtitle'; });
                if (subs.length) {
                    var pos = -1;
                    var sub = btn('Субтитры · Выкл', function () {
                        pos = (pos + 1) % (subs.length + 1);
                        var s = subs[pos];
                        subtitle = s ? s.Index : -1;
                        sub.textContent = 'Субтитры · ' + (s ? s.DisplayTitle || s.Language || s.Index : 'Выкл');
                    });
                }
            }
            function favorite() { return state.IsFavorite ? 'Убрать из избранного' : 'В избранное'; }
            var saving = false;
            var fav = btn(favorite(), function () {
                if (saving) return;
                saving = true;
                api('/UserFavoriteItems/' + item.Id + '?userId=' + session.id, null, state.IsFavorite ? 'DELETE' : 'POST')
                    .then(function () { saving = false; state.IsFavorite = !state.IsFavorite; fav.textContent = favorite(); },
                        function () { saving = false; fav.textContent = 'Повторить изменение избранного'; });
            });
            function watchedLabel() { return state.Played ? 'Отметить непросмотренным' : 'Отметить просмотренным'; }
            if (item.Type !== 'Series') {
                var watched = btn(watchedLabel(), function () {
                    if (saving) return;
                    saving = true;
                    api('/UserPlayedItems/' + item.Id + '?userId=' + session.id, null, state.Played ? 'DELETE' : 'POST')
                        .then(function () { saving = false; reload(); },
                            function () { saving = false; watched.textContent = 'Повторить изменение статуса'; });
                });
            }
            node('p', item.Overview);
        }, failed(key, reload));
    }

    return { playbackChanged:function () { playbackChanged = true; }, syncScreen:syncScreen, savedAudio:savedAudio, checkOnLaunch:checkOnLaunch, serverUpdates:serverUpdates, connect: connect, api: api, url: url, details: details, settings: settings, fullWeb: fullWeb,
        credentials: function () { return session; } };
}());
