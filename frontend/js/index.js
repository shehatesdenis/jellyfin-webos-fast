/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 *
*/

var curr_req = false;
var server_info = false;
var manifest = false;

var appInfo = {
    deviceId: null,
    deviceName: 'LG Smart TV',
    appName: 'Jellyfin for WebOS',
    appVersion: '0.0.0'
};

var deviceInfo;
var deviceInfoCallback;
webOS.deviceInfo(function (info) {
    deviceInfo = info;
    if (deviceInfoCallback) {
        deviceInfoCallback(info);
        deviceInfoCallback = null;
    }
});

function waitForDeviceInfo(callback) {
    if (deviceInfo) {
        callback(deviceInfo);
    } else {
        deviceInfoCallback = callback;
    }
}

//Adds .includes to string to do substring matching
if (!String.prototype.includes) {
  String.prototype.includes = function(search, start) {
    'use strict';

    if (search instanceof RegExp) {
      throw TypeError('first argument must not be a RegExp');
    }
    if (start === undefined) { start = 0; }
    return this.indexOf(search, start) !== -1;
  };
}

function isVisible(element) {
    return element.offsetWidth > 0 && element.offsetHeight > 0;
}

function findIndex(array, currentNode) {
    //This just implements the following function which is not available on some LG TVs
    //Array.from(allElements).findIndex(function (el) { return currentNode.isEqualNode(el); })
    for (var i = 0, item; item = array[i]; i++) {
        if (currentNode.isEqualNode(item))
            return i;
    }
}

function navigate(amount) {
    var element = document.activeElement;
    if (element === null) {
        navigationInit();
    } else if (!isVisible(element) || element.tagName == 'BODY') {
        navigationInit();
    } else {
        //Isolate the node that we're after
        const currentNode = element;

        //find all tab-able elements
        const allElements = document.querySelectorAll('input, button, a, area, object, select, textarea, [contenteditable]');

        //Find the current tab index.
        const currentIndex = findIndex(allElements, currentNode);

        //focus the following element
        if (allElements[currentIndex + amount])
            allElements[currentIndex + amount].focus();
    }
}

function upArrowPressed() {
    navigate(-1);
}

function downArrowPressed() {
    navigate(1);
}
function leftArrowPressed() {
    // Your stuff here
}

function rightArrowPressed() {
    // Your stuff here
}

function backPressed() {
    webOS.platformBack();
}

document.onkeydown = function (evt) {
    evt = evt || window.event;
    switch (evt.keyCode) {
        case 37:
            leftArrowPressed();
            break;
        case 39:
            rightArrowPressed();
            break;
        case 38:
            upArrowPressed();
            break;
        case 40:
            downArrowPressed();
            break;
        case 461: // Back
            backPressed();
            break;
    }
};

function handleCheckbox(elem, evt) {
    if (evt === true) {
        return true; // webos should be capable of toggling the checkbox by itself
    } else {
        evt = evt || window.event; //keydown event
        if (evt.keyCode == 13 || evt.keyCode == 32) { //OK button or Space
            elem.checked = !elem.checked;
        }
    }
    return false;
}

// Similar to jellyfin-web
function generateDeviceId() {
    if (window.FastTV) return "android-" + Array.from(window.crypto.getRandomValues(new Uint32Array(4))).join("-");
    return btoa([navigator.userAgent, new Date().getTime()].join('|')).replace(/=/g, '1');
}

function getDeviceId() {
    // Use variable '_deviceId2' to mimic jellyfin-web

    var deviceId = storage.get('_deviceId2');

    if (!deviceId) {
        deviceId = generateDeviceId();
        storage.set('_deviceId2', deviceId);
    }

    return deviceId;
}

function navigationInit() {
    if (isVisible(document.querySelector('#connect'))) {
        document.querySelector('#connect').focus()
    } else if (isVisible(document.querySelector('#abort'))) {
        document.querySelector('#abort').focus()
    }
}

function Init() { transport.init(initServer); }

function initServer() {
    appInfo.deviceId = getDeviceId();

    webOS.fetchAppInfo(function (info) {
        if (info) {
            appInfo.appVersion = info.version;
            tv.checkOnLaunch();
        } else {
            console.error('Error occurs while getting appinfo.json.');
        }
    });

    navigationInit();

    if (sessionStorage.getItem('fast:reconnect')) {
        sessionStorage.removeItem('fast:reconnect');
        if (transport.defaultServer()) {
            document.querySelector('#baseurl').value = transport.defaultServer();
            document.querySelector('#auto_connect').checked = true;
            handleServerSelect();
        } else renderServerList(getConnectedServers());
    } else if (storage.exists('connected_servers')) {
        connected_servers = storage.get('connected_servers')
        var first_server = connected_servers[Object.keys(connected_servers)[0]]
        document.querySelector('#baseurl').value = transport.canonical(first_server.baseurl, first_server.id);
        document.querySelector('#auto_connect').checked = first_server.auto_connect;
        var navigation = window.performance && window.performance.navigation;
        var returning = navigation && navigation.type === navigation.TYPE_BACK_FORWARD;
        if (first_server.auto_connect && !returning) handleServerSelect();
        renderServerList(connected_servers);
    } else if (transport.defaultServer()) {
        // Only a trusted profile can supply an initial server.
        document.querySelector('#baseurl').value = transport.defaultServer();
        document.querySelector('#auto_connect').checked = true;
        handleServerSelect();
    }
}
// Only remember server addresses, never credentials or tokens pasted into URLs.
function validURL(str) {
    try {
        var address = new URL(str);
        return /^https?:$/.test(address.protocol) && !!address.hostname &&
            !address.username && !address.password && !address.search && !address.hash;
    } catch (error) {
        return false;
    }
}

function normalizeUrl(url) {
    url = url.trimLeft ? url.trimLeft() : url.trimStart();
    if (url.indexOf("http://") != 0 && url.indexOf("https://") != 0) {
        // assume http
        url = "http://" + url;
    }
    // normalize multiple slashes as this trips WebOS in some cases
    var parts = url.split("://");
    for (var i = 1; i < parts.length; i++) {
        var part = parts[i];
        while (true) {
            var newpart = part.replace("//", "/");
            if (newpart.length == part.length) break;
            part = newpart;
        }
        parts[i] = part;
    }
    return parts.join("://");
}

function handleServerSelect() {
    var baseurl = normalizeUrl(document.querySelector('#baseurl').value);
    var auto_connect = document.querySelector('#auto_connect').checked;

    if (validURL(baseurl)) {
        displayConnecting();

        if (curr_req) {
            abort();
        }
        hideError();
        getServerInfo(baseurl, auto_connect);
    } else {
        displayError("Введите адрес сервера без логина, пароля и параметров. Например, https://jellyfin.example.org");
    }
}

function displayError(error) {
    var errorElem = document.querySelector('#error')
    errorElem.style.display = '';
    errorElem.textContent = error;
}
function hideError() {
    var errorElem = document.querySelector('#error')
    errorElem.style.display = 'none';
    errorElem.innerHTML = '&nbsp;';
}

function displayConnecting() {
    document.querySelector('#serverInfoForm').style.display = 'none';
    document.querySelector('#busy').style.display = '';
    navigationInit();
}
function hideConnecting() {
    document.querySelector('#serverInfoForm').style.display = '';
    document.querySelector('#busy').style.display = 'none';
    navigationInit();
}
function getServerInfo(baseurl, auto_connect) {
    curr_req = ajax.request(transport.resolve(normalizeUrl(baseurl + "/System/Info/Public")), {
        method: "GET",
        success: function (data) {
            handleSuccessServerInfo(data, baseurl, auto_connect);
        },
        error: handleFailure,
        abort: handleAbort,
        timeout: baseurl === transport.defaultServer() ? 13000 : 5000
    });
}

function getManifest(baseurl) {
    curr_req = ajax.request(normalizeUrl(baseurl + "/web/manifest.json"), {
        method: "GET",
        success: function (data) {
            handleSuccessManifest(data, baseurl);
        },
        error: handleFailure,
        abort: handleAbort,
        timeout: 5000
    });
}

function getConnectedServers() {
    connected_servers = storage.get('connected_servers');
    if (!connected_servers) {
        connected_servers = {};
    }
    return connected_servers;
}

function handleSuccessServerInfo(data, baseurl, auto_connect) {
    curr_req = false;

    connected_servers = getConnectedServers();
    for (var server_id in connected_servers) {
        var server = connected_servers[server_id]
        if (server.baseurl == baseurl) {
            if (server.id != data.Id && server.id !== false) {
                //server has changed warn user.
                hideConnecting();
                displayError("The server ID has changed since the last connection, please check if you are reaching your own server. To connect anyway, click connect again.");
                delete connected_servers[server_id]
                connected_servers[data.Id] = ({ 'baseurl': baseurl, 'auto_connect': false, 'id': false })
                storage.set('connected_servers', connected_servers)
                return false
            }
        }
    }

    var old = connected_servers[data.Id];
    var previous = old && transport.canonical(old.baseurl, data.Id) === baseurl ? old.baseurl : baseurl;
    connected_servers = lruStrategy(connected_servers,4, { 'baseurl': baseurl, 'auto_connect': auto_connect, 'id': data.Id, 'Name':data.ServerName })

    storage.set('connected_servers', connected_servers);

    stopDiscovery();
    hideConnecting();
    document.querySelector(".container").style.display = "none";
    tv.connect(previous, data.Id);
    return true;
}

function lruStrategy(old_items,max_items,new_item) {
    var result = {}
    var id = new_item.id

    delete old_items[id] // LRU: re-insert entry (in front) each time it is used
    result[id] =  new_item
    var keys = Object.keys(old_items)
    for (var i=0; i<max_items-1; i++){
        var current_key=keys[i]
        result[current_key] = old_items[current_key]
    }
    return result
}

function handleSuccessManifest(data, baseurl) {
    if(data.start_url.includes("/web")){
        var hosturl = normalizeUrl(baseurl + "/" + data.start_url);
    } else {
        var hosturl = normalizeUrl(baseurl + "/web/" + data.start_url);
    }

    curr_req = false;

    for (var server_id in connected_servers) {
        var info = connected_servers[server_id]
        if (info['baseurl' ] == baseurl) {
            info['hosturl'] = hosturl
            info['Address'] = info['Address'] || baseurl

            storage.set('connected_servers', connected_servers)

        // avoid Promise as it's buggy in some WebOS
            getTextToInject(function (bundle) {
                handoff(hosturl, bundle);
            }, function (error) {
                console.error(error);
                displayError(error);
                hideConnecting();
                curr_req = false;
            });
            return;
        }
    }
    //no id, unshoft generates unique(?) index
    connected_servers.unshift({
        'baseurl': baseurl,
        'hosturl': hosturl,
        'Name': data.shortname,
        'Address': new URL(baseurl).hostname.slice(0,8),
    })
    storage.set('connected_server', servers)

}

function handleAbort() {
    hideConnecting();
    curr_req = false;
}

function handleFailure(data) {
    if (data.error == 'timeout') {
        displayError("The request timed out.")
    } else if (data.error == 'abort') {
        displayError("The request was aborted.")
    } else if (typeof data.error === 'string') {
        displayError(data.error);
    } else if (typeof data.error === 'number' && data.error > 0) {
        displayError("Got HTTP error " + data.error.toString() + " from server, are you connecting to a Jellyfin Server?")
    } else {
        displayError("Unknown error occured, are you connecting to a Jellyfin Server?")
    }

    hideConnecting();
    storage.remove('connected_server');
    curr_req = false;
}

function abort() {
    if (curr_req) {
        curr_req.abort()
    } else {
        hideConnecting();
    }

}

function loadUrl(url, success, failure) {
    var xhr = new XMLHttpRequest();

    xhr.open('GET', url);

    xhr.onload = function () {
        success(xhr.responseText);
    };

    xhr.onerror = function () {
        failure("Failed to load '" + url + "'");
    }

    xhr.send();
}

function getTextToInject(success, failure) {
    var bundle = {};

    var urls = ['js/webOS.js', 'css/webOS.css'];

    // imitate promises as they're borked in at least WebOS 2
    var looper = function (idx) {
        if (idx >= urls.length) {
            success(bundle);
        } else {
            var url = urls[idx];
            var ext = url.split('.').pop();
            loadUrl(url, function (data) {
                bundle[ext] = (bundle[ext] || '') + data;
                looper(idx + 1);
            }, failure);
        }
    };
    looper(0);
}

function injectScriptText(document, text) {
    var script = document.createElement('script');
    script.type = 'text/javascript';
    script.innerHTML = text;
    document.head.appendChild(script);
}

function injectStyleText(document, text) {
    var style = document.createElement('style');
    style.innerHTML = text;
    document.body.appendChild(style);
}

function handoff(url, bundle) {
    //hideConnecting();

    stopDiscovery();
    document.querySelector('.container').style.display = 'none';

    var contentFrame = document.querySelector('#contentFrame');
    var contentWindow = contentFrame.contentWindow;

    var timer;

    function onLoad() {
        clearInterval(timer);
        contentFrame.contentDocument.removeEventListener('DOMContentLoaded', onLoad);
        contentFrame.removeEventListener('load', onLoad);

        injectScriptText(contentFrame.contentDocument, 'window.AppInfo = ' + JSON.stringify(appInfo) + ';');
        injectScriptText(contentFrame.contentDocument, 'window.DeviceInfo = ' + JSON.stringify(deviceInfo) + ';');

        if (bundle.js) {
            injectScriptText(contentFrame.contentDocument, bundle.js);
        }

        if (bundle.css) {
            injectStyleText(contentFrame.contentDocument, bundle.css);
        }

    }

    function onUnload() {
        contentWindow.removeEventListener('unload', onUnload);

        timer = setInterval(function () {
            var contentDocument = contentFrame.contentDocument;

            switch (contentDocument.readyState) {
                case 'loading':
                    clearInterval(timer);
                    contentDocument.addEventListener('DOMContentLoaded', onLoad);
                    break;

                // In the case of "loading" is not caught
                case 'interactive':
                    onLoad();
                    break;
            }
        }, 0);
    }

    contentWindow.addEventListener('unload', onUnload);

    // In the case of "loading" and "interactive" are not caught
    contentFrame.addEventListener('load', onLoad);

    // Ensure deviceInfo is available before loading the iframe.
    // webOS.deviceInfo() is an async Luna service call that may not have completed yet.
    waitForDeviceInfo(function () {
        contentFrame.style.display = '';
        contentFrame.src = url;
    });
}

window.addEventListener('message', function (msg) {
    var contentFrame = document.querySelector('#contentFrame');
    if (msg.source !== contentFrame.contentWindow || !msg.data) return;
    msg = msg.data;

    switch (msg.type) {
        case 'selectServer':

            startDiscovery();
            document.querySelector('.container').style.display = '';
            hideConnecting();
            contentFrame.style.display = 'none';
            contentFrame.src = '';
            break;
        case 'AppHost.exit':
            contentFrame.style.display = 'none';
            contentFrame.src = 'about:blank';
            window.location.reload();
            break;
    }
});

/* Server auto-discovery */

var discovered_servers = {};
var connected_servers = {};

function renderServerList(server_list) {
    for (var server_id in server_list) {
        var server = server_list[server_id];
        renderSingleServer(server_id, server);
    }
}

function renderSingleServer(server_id, server) {
    var server_list = document.getElementById("serverlist");
    var address = server.Address || server.baseurl;
    if (!address) return;
    var server_card = document.getElementById("server_" + server_id);

    if (!server_card) {
        server_card = document.createElement("li");
        server_card.id = "server_" + server_id;
        server_card.className = "server_card";
        server_list.appendChild(server_card);
    }
    server_card.innerHTML = "";

    // Server name
    var title = document.createElement("div");
    title.className = "server_card_title";
    title.innerText = server.Name;
    server_card.appendChild(title);

    // Server URL
    var server_url = document.createElement("div");
    server_url.className = "server_card_url";
    server_url.innerText = address;
    server_card.appendChild(server_url);

    // Button
    var btn = document.createElement("button");
    btn.innerText = "Подключиться";
    btn.type = "button";
    btn.value = address;
    btn.onclick = function () {
        var urlfield = document.getElementById("baseurl");
        urlfield.value = this.value;
        handleServerSelect();
    };
    server_card.appendChild(btn);
}

var servers_verifying = {};

function verifyThenAdd(server) {
    if (servers_verifying[server.Id]) {
        return;
    }
    servers_verifying[server.Id] = server;

    ajax.request(normalizeUrl(server.Address + "/System/Info/Public"), {
        method: "GET",
        success: function (data) {
            // TODO: Do we want to autodiscover only Jellyfin servers, or anything that responds to "who is JellyfinServer?"
            if (data.ProductName == "Jellyfin Server") {
                server.system_info_public = data;
                if (!discovered_servers[server.Id]) {
                    discovered_servers[server.Id] = server;
                    renderServerList(discovered_servers);
                }
            }
            servers_verifying[server.Id] = true;
        },
        error: function (data) {
            servers_verifying[server.Id] = false;
        },
        abort: function () {
            servers_verifying[server.Id] = false;
        },
        timeout: 5000
    });
}

var discover = null;

function startDiscovery() {
    if (discover) {
        return;
    }

    discover = webOS.service.request("luna://org.jellyfin.webos.fast.service", {
        method: "discover",
        parameters: {
            uniqueToken: 'fooo'
        },
        subscribe: true,
        resubscribe: true,
        onSuccess: function (args) {
            if (args.results) {
                for (var server_id in args.results) {
                    verifyThenAdd(args.results[server_id]);
                }
            }
        },
        onFailure: function (args) {
        }
    });
}

function stopDiscovery() {
    if (discover) {
        try {
            discover.cancel();
        } catch (err) {
            console.warn(err);
        }
        discover = null;
    }
}

startDiscovery();
