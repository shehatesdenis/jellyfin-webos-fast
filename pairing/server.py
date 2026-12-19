"""One-use TV pairing for Jellyfin's SSO plugin. Run behind the dedicated TLS proxy."""
import http.client
import json
import os
import secrets
import threading
import time
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit, parse_qs

HOST = os.environ['PAIR_HOST']
ORIGIN = 'https://' + HOST
ISSUER = os.environ['AUTH_HOST']
SERVER = os.environ['JELLYFIN_ID'].replace('-', '').lower()
CALLBACK = '/sso/OID/redirect/Authentik'
sessions = {}
lock = threading.Lock()


def jellyfin(path, body=None):
    connection = http.client.HTTPConnection(os.environ['JELLYFIN_BACKEND'], timeout=12)
    try:
        headers = {'Host': HOST, 'X-Forwarded-Proto': 'https', 'Content-Type': 'application/json'}
        connection.request('POST' if body else 'GET', path,
                           json.dumps(body).encode() if body else None, headers)
        res = connection.getresponse()
        return res.status, res.getheader('Location'), res.read(1024 * 1024)
    finally:
        connection.close()


def token():
    return secrets.token_urlsafe(32)


def expire():
    with lock:
        for ticket in list(sessions):
            if sessions[ticket]['until'] <= time.monotonic():
                del sessions[ticket]


class Pairing(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, status, body, mime='application/json', **headers):
        if mime == 'application/json':
            body = json.dumps(body)
        data = body.encode()
        self.send_response(status)
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Referrer-Policy', 'same-origin')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Type', mime + '; charset=utf-8')
        self.send_header('Content-Length', str(len(data)))
        for key, value in headers.items():
            self.send_header(key.replace('_', '-'), value)
        self.end_headers()
        self.wfile.write(data)

    def page(self, title, content='', status=200):
        nonce = token()
        html = """<!doctype html><html lang="ru"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Jellyfin Fast</title><style nonce="%s">
body{background:#0b1220;color:#e9f2ff;font:18px/1.5 system-ui;margin:12vh auto;padding:24px;max-width:440px}
strong{color:#7ee6fa}h1{font-size:29px;line-height:1.2}
button{color:#081427;background:#91edff;border:0;border-radius:12px;padding:17px;width:100%%;font:inherit;font-weight:bold}
</style><strong>Jellyfin Fast</strong><h1>%s</h1>%s</html>""" % (nonce, title, content.replace('@NONCE@', nonce))
        self.reply(status, html, 'text/html', Content_Security_Policy=(
            "default-src 'none'; script-src 'nonce-%s'; style-src 'nonce-%s'; "
            "frame-ancestors 'none'; base-uri 'none'; form-action 'self' https://%s" % (nonce, nonce, ISSUER)))

    def fail(self):
        self.page('Не удалось выполнить вход', 'Откройте новый QR-код на телевизоре и повторите вход.', 400)

    def do_GET(self):
        expire()
        url = urlsplit(self.path)
        if url.path == '/pair':
            return self.page('Вход на телевизоре', """
<p>Продолжайте, только если сами открыли вход на своём устройстве.</p>
<form action="/start" method="post"><input type="hidden" name="ticket"><button disabled>Войти через Authentik</button></form>
<script nonce="@NONCE@">
const id=location.hash.slice(1);history.replaceState(null,'','/pair');
if (/^[A-Za-z0-9_-]{43}$/.test(id)) {
 document.querySelector('input').value=id;document.querySelector('button').disabled=false;
}
</script>""")
        if url.path == '/confirm':
            try:
                _, session = self.browser_session()
                if session['phase'] != 'confirm':
                    return self.fail()
                return self.page('Подключить телевизор?', '<p>Подтвердите вход в Jellyfin Fast только на своём телевизоре.</p>'
                    '<form action="/approve" method="post"><input type="hidden" name="csrf" value="' +
                    session['csrf'] + '"><button>Подключить устройство</button></form>')
            except Exception:
                return self.fail()
        if url.path != CALLBACK:
            return self.reply(404, {})
        try:
            ticket, session = self.browser_session()
            params = parse_qs(url.query, max_num_fields=12)
            if params.get('state') != [session['state']] or len(params.get('code', [])) != 1:
                return self.fail()
            with lock:
                if session['phase'] != 'login':
                    return self.fail()
                session['phase'] = 'checking'
            status, _, body = jellyfin(CALLBACK + '?' + url.query)
            if status != 200 or session['state'].encode() not in body:
                return self.fail()
            session['phase'] = 'confirm'
            return self.reply(303, {}, Location='/confirm')
        except Exception:
            return self.fail()

    def browser_session(self):
        cookies = SimpleCookie(self.headers.get('Cookie', ''))
        ticket, proof = cookies['__Host-fast'].value.split('.', 1)
        with lock:
            session = sessions[ticket]
            if not secrets.compare_digest(session['browser'], proof):
                raise ValueError()
        return ticket, session

    def do_POST(self):
        expire()
        try:
            size = int(self.headers.get('Content-Length', '0'))
            if not 0 < size <= 4096:
                return self.reply(400, {})
            raw = self.rfile.read(size)
            if self.path in ('/start', '/approve'):
                if self.headers.get('Origin') != ORIGIN:
                    return self.fail()
                form = parse_qs(raw.decode(), max_num_fields=3)
                if self.path == '/start':
                    return self.start(form['ticket'][0])
                ticket, session = self.browser_session()
                with lock:
                    if session['phase'] != 'confirm' or not secrets.compare_digest(form['csrf'][0], session['csrf']):
                        return self.fail()
                    session['phase'] = 'approved'
                return self.page('Вход подтверждён', 'Вернитесь к телевизору. Эту вкладку можно закрыть.')
            if self.headers.get_content_type() != 'application/json' or self.headers.get('Origin'):
                return self.reply(403, {})
            data = json.loads(raw)
            if self.path == '/v1/new':
                if data['server'].replace('-', '').lower() != SERVER:
                    return self.reply(409, {})
                ticket, secret = token(), token()
                with lock:
                    if len(sessions) >= 128:
                        return self.reply(429, {})
                    sessions[ticket] = dict(until=time.monotonic() + 300, secret=secret,
                                            phase='new', device=data['device'][:200])
                return self.reply(200, dict(ticket=ticket, secret=secret))
            if self.path not in ('/v1/poll', '/v1/cancel'):
                return self.reply(404, {})
            with lock:
                session = sessions.get(data['ticket'])
                if not session or not secrets.compare_digest(session['secret'], data['secret']):
                    return self.reply(410, {})
                if self.path == '/v1/cancel':
                    del sessions[data['ticket']]
                    return self.reply(200, {})
                if session['phase'] != 'approved':
                    return self.reply(200, {'pending': True})
                del sessions[data['ticket']]
            status, _, result = jellyfin('/sso/OID/Auth/Authentik', {
                'DeviceID': session['device'], 'DeviceName': 'Android TV' if session['device'].startswith('android-') else 'LG webOS', 'AppName': 'Jellyfin Fast',
                'AppVersion': '1.2.5', 'Data': session['state']})
            if status != 200:
                return self.reply(502, {})
            result = json.loads(result)
            user = result['User']
            if result['ServerId'].replace('-', '').lower() != SERVER:
                return self.reply(502, {})
            return self.reply(200, {'AccessToken': result['AccessToken'], 'User': {'Id': user['Id'], 'Name': user['Name']}})
        except Exception:
            return self.fail()

    def start(self, ticket):
        with lock:
            session = sessions[ticket]
            if session['phase'] != 'new':
                return self.fail()
            session['phase'] = 'starting'
        status, location, _ = jellyfin('/sso/OID/start/Authentik')
        redirect = urlsplit(location)
        params = parse_qs(redirect.query)
        if (status != 302 or redirect.scheme != 'https' or redirect.netloc != ISSUER or
                params['redirect_uri'] != [ORIGIN + CALLBACK]):
            return self.fail()
        session.update(browser=token(), csrf=token(), state=params['state'][0], phase='login')
        cookie = '__Host-fast=' + ticket + '.' + session['browser'] + '; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=300'
        self.reply(303, {}, Location=location, Set_Cookie=cookie)


if __name__ == '__main__':
    class Server(ThreadingHTTPServer):
        def service_actions(self):
            expire()

        def handle_error(self, request, client_address):
            pass

    Server(('0.0.0.0', 8080), Pairing).serve_forever()
