"""Realism audit upload sink: the page POSTs captures here; they land under the given folder.
py tools/audit/server.py <out_dir> [port=8793]"""
import http.server, os, sys

ROOT = os.path.abspath(sys.argv[1])
PORT = int(sys.argv[2]) if len(sys.argv) > 2 else 8793


class H(http.server.BaseHTTPRequestHandler):
    def _cors(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', '*')

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_POST(self):
        p = os.path.abspath(os.path.join(ROOT, self.path.lstrip('/')))
        if not p.startswith(ROOT + os.sep):
            self.send_response(403)
            self._cors()
            return self.end_headers()
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, 'wb') as f:
            f.write(self.rfile.read(int(self.headers['Content-Length'])))
        self.send_response(200)
        self._cors()
        self.end_headers()


http.server.ThreadingHTTPServer(('127.0.0.1', PORT), H).serve_forever()
