"""Serve the static web directory for local use and the managed preview."""
import argparse
import functools
import http.server
import os
from pathlib import Path
p=argparse.ArgumentParser()
p.add_argument("--port",type=int,default=int(os.environ.get("PORT",8000)))
p.add_argument("--host",default="127.0.0.1")
p.add_argument("--strictPort",action="store_true",help=argparse.SUPPRESS)
a=p.parse_args()
handler=functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(Path(__file__).resolve().parents[1]/"web"))
http.server.ThreadingHTTPServer((a.host,a.port),handler).serve_forever()
