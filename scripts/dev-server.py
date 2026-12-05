# Local dev server that tells the browser to always re-check files (no stale cache).
# Run:  python scripts/dev-server.py        then open http://localhost:8080
import http.server, socketserver, os, sys
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
# Serve the deployable folder (web/); run `npm run build` after editing src/.
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'web'))
class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, must-revalidate')
        super().end_headers()
socketserver.TCPServer.allow_reuse_address = True
with socketserver.ThreadingTCPServer(('', PORT), Handler) as httpd:
    print(f'SplitEasy dev server on http://localhost:{PORT}')
    httpd.serve_forever()
