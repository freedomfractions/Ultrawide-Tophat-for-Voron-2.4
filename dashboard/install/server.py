#!/usr/bin/env python3
"""Serves the dashboard to the screen on this board, and passes its questions on to Moonraker.

Only this board can reach it. Going through here means Moonraker needs no extra cors_domains, an API key never
reaches the page, and port 80 stays free for Mainsail or Fluidd.

  server.py <screen.conf>                  run
  server.py <screen.conf> --get rotation   print one setting
"""
import configparser, http.client, json, os, select, socket, sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

ROOT = os.path.dirname(os.path.abspath(__file__))
DEFAULTS = dict(moonraker='127.0.0.1:7125', api_key='', web='', settings_file='dashboard.conf',
                controls='yes', port='7199', rotation='0', engine='cog', output='')


def load(path):
    c = configparser.ConfigParser(inline_comment_prefixes=('#',), interpolation=None)
    c.read(path, encoding='utf8')
    s = {**DEFAULTS, **(dict(c['screen']) if c.has_section('screen') else {})}
    h = s['moonraker'].strip()
    h = h.split('://', 1)[-1].strip('/')
    s['moonraker'] = h if ':' in h else h + ':7125'
    s['web'] = s['web'].strip() or 'http://' + s['moonraker'].rsplit(':', 1)[0]
    return s


class Handler(SimpleHTTPRequestHandler):
    conf = {}

    def __init__(self, *a, **k):
        super().__init__(*a, directory=ROOT, **k)

    def log_message(self, *a):
        pass

    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    # Other web pages must not be able to reach the printer through here.
    def allowed(self):
        mine = {f'{n}:{self.conf["port"]}' for n in ('127.0.0.1', 'localhost')}
        origin = self.headers.get('Origin')
        if self.headers.get('Host') in mine and (not origin or urlsplit(origin).netloc in mine):
            return True
        self.send_error(403)
        return False

    def do_GET(self):
        if not self.allowed():
            return
        path = urlsplit(self.path).path
        if path == '/websocket':
            self.tunnel()
        elif path.startswith('/server/files/'):
            self.forward()
        elif path == '/app/local.js':
            c = self.conf
            ro = c['controls'].lower() not in ('yes', 'true', 'on', '1')
            body = 'window.LOCAL=' + json.dumps(dict(proxy=True, readonly=ro, web=c['web'], file=c['settings_file'])) + ';\n'
            self.reply(body.encode(), 'text/javascript')
        elif path in ('/', '/index.html') or (path.startswith('/app/') and '..' not in path):
            super().do_GET()
        else:
            self.send_error(404)

    do_HEAD = do_GET

    def do_POST(self):
        if not self.allowed():
            return
        if urlsplit(self.path).path != '/server/files/upload' or self.conf['controls'].lower() not in ('yes', 'true', 'on', '1'):
            return self.send_error(403)
        self.forward()

    def reply(self, body, kind):
        self.send_response(200)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def upstream_headers(self, keep):
        h = {k: v for k, v in self.headers.items() if k.lower() in keep}
        h['Host'] = self.conf['moonraker']
        if self.conf['api_key']:
            h['X-Api-Key'] = self.conf['api_key']
        return h

    def forward(self):
        sent = False
        c = http.client.HTTPConnection(self.conf['moonraker'], timeout=15)
        try:
            n = int(self.headers.get('Content-Length') or 0)
            c.request(self.command, self.path, self.rfile.read(n) if n else None,
                      self.upstream_headers({'content-type', 'range', 'accept'}))
            r = c.getresponse()
            self.send_response(r.status)
            for k in ('Content-Type', 'Content-Length', 'Content-Range', 'Last-Modified'):
                if r.getheader(k):
                    self.send_header(k, r.getheader(k))
            self.end_headers()
            sent = True
            while True:
                b = r.read(65536)
                if not b:
                    break
                self.wfile.write(b)
        except (OSError, http.client.HTTPException):
            if not sent:
                self.send_error(502, 'Moonraker does not answer')
        finally:
            c.close()

    # After the greeting a websocket is just bytes going both ways.
    def tunnel(self):
        host, port = self.conf['moonraker'].rsplit(':', 1)
        try:
            up = socket.create_connection((host, int(port)), timeout=5)
        except (OSError, http.client.HTTPException):
            return self.send_error(502, 'Moonraker does not answer')
        self.close_connection = True
        down = self.connection
        try:
            up.settimeout(30)
            up.setsockopt(socket.SOL_SOCKET, socket.SO_KEEPALIVE, 1)
            for name, v in (('TCP_KEEPIDLE', 10), ('TCP_KEEPINTVL', 5), ('TCP_KEEPCNT', 3)):  # notice a printer that lost power
                if hasattr(socket, name):
                    up.setsockopt(socket.IPPROTO_TCP, getattr(socket, name), v)
            h = self.upstream_headers({'upgrade', 'connection', 'sec-websocket-key', 'sec-websocket-version', 'sec-websocket-extensions', 'sec-websocket-protocol'})
            up.sendall(('GET /websocket HTTP/1.1\r\n' + ''.join(f'{k}: {v}\r\n' for k, v in h.items()) + '\r\n').encode('latin1'))
            while True:
                for s in select.select([up, down], [], [])[0]:
                    b = s.recv(65536)
                    if not b:
                        return
                    (down if s is up else up).sendall(b)
        except (OSError, http.client.HTTPException):
            pass
        finally:
            up.close()


if __name__ == '__main__':
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    conf = load(sys.argv[1])
    if sys.argv[2:3] == ['--get']:
        print(conf.get(sys.argv[3], ''))
    else:
        Handler.conf = conf
        ThreadingHTTPServer.daemon_threads = True
        ThreadingHTTPServer(('127.0.0.1', int(conf['port'])), Handler).serve_forever()
