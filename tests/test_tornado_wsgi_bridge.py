#!/usr/bin/env python3

# tests/test_tornado_wsgi_bridge.py — the WSGI adapter CMS needs after tornado 6.
#
# WHY this suite exists: tornado removed the WSGI side of its API (WSGIApplication in
# 5.0, WSGIAdapter and the rest of tornado.wsgi in 6.6), while CMS still serves its
# tornado handlers behind werkzeug middlewares on gevent's WSGIServer. The pin raise to
# tornado 6.6.1 without this bridge crash-looped both web servers on 2026-11-30 with
# `AttributeError: module 'tornado.wsgi' has no attribute 'WSGIApplication'`.
#
# WHY it drives a real Application instead of mocking: the two facts that broke were
# tornado 6 scheduling the handler on the asyncio loop instead of running it inline, and
# routing reading the request's start line. Both are invisible to a mock and fatal in
# production, so each case drives a real handler through a real WSGI environ.
#
# Usage: python3 tests/test_tornado_wsgi_bridge.py   (SKIPs when tornado is absent)

import importlib.util
import io
import os
import sys

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
# Both layouts matter: the repo checkout that CI uses, and the installed package that
# runs inside the core image.
REPO_ROOT = os.environ.get("CMS_TEST_ROOT") or os.path.dirname(SCRIPT_DIR)

passes = 0
failures = 0


def ok(name):
    global passes
    passes += 1
    print("  ok   %s" % name)


def no(name, detail=""):
    global failures
    failures += 1
    print("  FAIL %s%s" % (name, (": " + detail) if detail else ""))


try:
    import tornado.web
except ImportError:
    print("SKIP: tornado is not installed")
    sys.exit(0)


def load_module(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


BRIDGE_CANDIDATES = (
    os.path.join(REPO_ROOT, "src", "cms", "io", "tornado_wsgi.py"),
    os.path.join(REPO_ROOT, "cms", "io", "tornado_wsgi.py"),
)
WEB_SERVICE_CANDIDATES = (
    os.path.join(REPO_ROOT, "src", "cms", "io", "web_service.py"),
    os.path.join(REPO_ROOT, "cms", "io", "web_service.py"),
)
BRIDGE = next((p for p in BRIDGE_CANDIDATES if os.path.exists(p)), BRIDGE_CANDIDATES[0])
WEB_SERVICE = next((p for p in WEB_SERVICE_CANDIDATES if os.path.exists(p)), WEB_SERVICE_CANDIDATES[0])

tornado_wsgi = load_module("cms_tornado_wsgi", BRIDGE)


class Root(tornado.web.RequestHandler):
    def get(self):
        self.set_header("X-Protocol", self.request.protocol)
        self.set_header("X-Remote-Ip", self.request.remote_ip)
        self.write("root")


class Post(tornado.web.RequestHandler):
    def post(self):
        self.write("posted %s" % self.get_body_argument("name", "?"))


class Async(tornado.web.RequestHandler):
    async def get(self):
        self.set_header("X-Async", "yes")
        self.write("async")


class Boom(tornado.web.RequestHandler):
    def get(self):
        raise tornado.web.HTTPError(418)


application = tornado.web.Application([
    (r"/", Root), (r"/post", Post), (r"/async", Async), (r"/boom", Boom)])


def call(path, method="GET", body=b"", content_type=None, scheme="https"):
    seen = {}

    def start_response(status, headers):
        seen["status"] = status
        seen["headers"] = dict(headers)

    environ = {
        "REQUEST_METHOD": method, "SCRIPT_NAME": "", "PATH_INFO": path,
        "QUERY_STRING": "", "SERVER_NAME": "example.org", "SERVER_PORT": "80",
        "SERVER_PROTOCOL": "HTTP/1.1", "HTTP_HOST": "example.org",
        "wsgi.url_scheme": scheme, "REMOTE_ADDR": "203.0.113.9",
        "wsgi.input": io.BytesIO(body),
    }
    if content_type:
        environ["CONTENT_TYPE"] = content_type
    if body:
        environ["CONTENT_LENGTH"] = str(len(body))
    chunks = tornado_wsgi.WSGIAdapter(application)(environ, start_response)
    return seen, b"".join(chunks)


print("a handler answers inside one WSGI call")
seen, body = call("/")
if seen.get("status", "").startswith("200"):
    ok("GET / answers 200")
else:
    no("GET / answers 200", str(seen.get("status")))
if body == b"root":
    ok("the body is the handler's response")
else:
    no("the body is the handler's response", repr(body))
if seen["headers"].get("X-Remote-Ip") == "203.0.113.9":
    ok("remote_ip comes from REMOTE_ADDR")
else:
    no("remote_ip comes from REMOTE_ADDR", str(seen["headers"].get("X-Remote-Ip")))
if seen["headers"].get("X-Protocol") == "https":
    ok("protocol comes from wsgi.url_scheme")
else:
    no("protocol comes from wsgi.url_scheme", str(seen["headers"].get("X-Protocol")))

print("routing and the request body survive the bridge")
seen, body = call("/post", "POST", b"name=champ", "application/x-www-form-urlencoded")
if body == b"posted champ":
    ok("the POST body reaches the handler")
else:
    no("the POST body reaches the handler", repr(body))
seen, body = call("/missing")
if seen.get("status", "").startswith("404"):
    ok("an unknown path answers 404, not a 200 from the root handler")
else:
    no("an unknown path answers 404", str(seen.get("status")))
seen, body = call("/boom")
if "418" in seen.get("status", ""):
    ok("HTTPError reaches the client as a status")
else:
    no("HTTPError reaches the client as a status", str(seen.get("status")))

print("an async handler is driven to completion")
seen, body = call("/async")
if body == b"async" and seen["headers"].get("X-Async") == "yes":
    ok("an async handler answers in the same call")
else:
    no("an async handler answers in the same call", repr(body))

print("the web service is wired to the bridge")
source = open(WEB_SERVICE, encoding="utf-8").read()
if "tornado_wsgi.WSGIAdapter" in source:
    ok("web_service builds its app through WSGIAdapter")
else:
    no("web_service builds its app through WSGIAdapter")
if "WSGIApplication" not in source:
    ok("no tornado-4-era WSGIApplication call is left")
else:
    no("no tornado-4-era WSGIApplication call is left")

print()
print("%s passed, %s failed" % (passes, failures))
sys.exit(1 if failures else 0)
