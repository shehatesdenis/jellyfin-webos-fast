"""Exercise the browser and TV halves without a real login or stored credentials."""
import http.client
import json
import os
import threading
import unittest
from unittest.mock import patch
from urllib.parse import urlencode

os.environ.update(PAIR_HOST='pair.example.org', AUTH_HOST='auth.example.org', JELLYFIN_ID='example')
import server


class Flow(unittest.TestCase):
    def setUp(self):
        self.http = server.ThreadingHTTPServer(('127.0.0.1', 0), server.Pairing)
        threading.Thread(target=self.http.serve_forever, daemon=True).start()
        self.addCleanup(self.http.server_close)
        self.addCleanup(self.http.shutdown)
        server.sessions.clear()

    def request(self, path, data=None, browser=False, cookie=None):
        c = http.client.HTTPConnection(*self.http.server_address, timeout=3)
        headers = {}
        if cookie:
            headers['Cookie'] = cookie
        if data is not None:
            if browser:
                headers.update({'Origin': server.ORIGIN, 'Content-Type': 'application/x-www-form-urlencoded'})
                data = urlencode(data)
            else:
                headers['Content-Type'] = 'application/json'
                data = json.dumps(data)
        c.request('POST' if data else 'GET', path, data, headers)
        res = c.getresponse()
        raw = res.read()
        c.close()
        return res.status, res.getheader('Set-Cookie'), raw

    @patch.object(server, 'jellyfin')
    def test_confirm(self, jf):
        redirect = 'https://auth.example.org/authorize?' + urlencode(dict(
            state='mock-state', redirect_uri=server.ORIGIN + server.CALLBACK))
        jf.side_effect = [(302, redirect, b''), (200, None, b'mock-state'),
                          (200, None, b'{"User":{"Id":"id","Name":"test"},"AccessToken":"mock","ServerId":"example"}')]
        pair = json.loads(self.request('/v1/new', dict(server='example', device='test'))[2])
        status, cookie, _ = self.request('/start', dict(ticket=pair['ticket']), True)
        self.assertEqual(status, 303)
        cookie = cookie.split(';')[0]
        self.assertEqual(self.request(server.CALLBACK+'?state=mock-state&code=ok', cookie=cookie)[0], 303)
        self.assertEqual(self.request('/confirm', cookie=cookie)[0], 200)
        self.assertTrue(json.loads(self.request('/v1/poll', pair)[2])['pending'])
        csrf = server.sessions[pair['ticket']]['csrf']
        self.assertEqual(self.request('/approve', dict(csrf=csrf), True, cookie)[0], 200)
        self.assertEqual(json.loads(self.request('/v1/poll', pair)[2])['User']['Name'], 'test')
        self.assertEqual(self.request('/v1/poll', pair)[0], 410)
        self.assertEqual(jf.call_args[0][0], '/sso/OID/Auth/Authentik')

    def test_cancel(self):
        pair = json.loads(self.request('/v1/new', dict(server='example', device='test'))[2])
        self.assertEqual(self.request('/v1/cancel', pair)[0], 200)
        self.assertEqual(self.request('/v1/poll', pair)[0], 410)


if __name__ == '__main__':
    unittest.main()
