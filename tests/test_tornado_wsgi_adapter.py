#!/usr/bin/env python3

# Contest Management System - http://cms-dev.github.io/
#
# This program is free software: you can redistribute it and/or modify
# it under the terms of the GNU Affero General Public License as
# published by the Free Software Foundation, either version 3 of the
# License, or (at your option) any later version.
#
# This program is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU Affero General Public License for more details.
#
# You should have received a copy of the GNU Affero General Public License
# along with this program.  If not, see <http://www.gnu.org/licenses/>.

"""A Tornado Application must answer a WSGI call, method/path/query/body intact.

WHY this suite exists: tornado.wsgi.WSGIApplication — the direction that serves a Tornado
Application under a WSGI server — was removed, and its absence is not visible to an import sweep:
the services import fine and then die in WebService.__init__. The adapter in cms.io is the
replacement, so its contract is pinned here rather than discovered in production.

WHAT it proves:
  1. a GET reaches its handler and the handler's response comes back through start_response plus
     the returned body, with method, path and query string preserved;
  2. a POST carries its body to the handler;
  3. an unrouted path answers Tornado's 404 and a raising handler answers 500 instead of hanging.
"""

import io
import json
import os
import pathlib
import tempfile

import tornado.web
import tornado.wsgi

# The cms package reads its configuration at import time; the adapter's own module needs tornado
# only, but the wiring test below imports the service module, so a minimal config is provided here
# instead of assuming the caller's environment.
_CONFIG = pathlib.Path(tempfile.mkdtemp(prefix="cms-wsgi-test-")) / "cms.toml"
_CONFIG.write_text(
    '[database]\n'
    'url = "postgresql+psycopg2://cmsuser:none@127.0.0.1:1/cmsdb"\n\n'
    '[web_server]\n'
    'secret_key = "0123456789abcdef0123456789abcdef"\n\n'
    '[services]\n')
os.environ.setdefault("CMS_CONFIG", str(_CONFIG))

from cms.io.wsgi_adapter import WSGIAdapter  # noqa: E402


class Echo(tornado.web.RequestHandler):
    """Write back exactly what the request carried, so a field cannot be silently dropped."""

    def get(self):
        self.write(json.dumps({
            "method": self.request.method,
            "path": self.request.path,
            "query": self.request.query,
            "body": self.request.body.decode(),
        }))

    post = get


class Boom(tornado.web.RequestHandler):
    def get(self):
        raise RuntimeError("handler blew up")


class _Response:
    """The start_response side of one WSGI call, recorded for the assertions."""

    def __init__(self):
        self.status = None
        self.headers = []
        self.calls = 0

    def __call__(self, status, headers, exc_info=None):
        self.calls += 1
        self.status = status
        self.headers = list(headers)
        return lambda data: None

    def header(self, name):
        for key, value in self.headers:
            if key.lower() == name.lower():
                return value
        return None


def call(method="GET", path="/echo", query="", body=b""):
    """Drive the adapter the way the gevent WSGI server does, without a socket."""
    application = tornado.web.Application([(r"/echo", Echo), (r"/boom", Boom)])
    environ = {
        "REQUEST_METHOD": method,
        "PATH_INFO": path,
        "QUERY_STRING": query,
        "SERVER_PROTOCOL": "HTTP/1.1",
        "SERVER_NAME": "localhost",
        "HTTP_HOST": "localhost",
        "wsgi.input": io.BytesIO(body),
        "CONTENT_LENGTH": str(len(body)),
        "REMOTE_ADDR": "127.0.0.1",
    }
    response = _Response()
    payload = b"".join(WSGIAdapter(application)(environ, response))
    return response, payload


def test_a_get_keeps_its_method_path_and_query():
    response, payload = call(query="a=1&b=two")
    assert response.status == "200 OK"
    assert response.calls == 1
    body = json.loads(payload)
    assert body["method"] == "GET"
    assert body["path"] == "/echo"
    assert body["query"] == "a=1&b=two"


def test_a_post_keeps_its_body():
    response, payload = call(method="POST", body=b"payload-bytes")
    assert response.status == "200 OK"
    body = json.loads(payload)
    assert body["method"] == "POST"
    assert body["body"] == "payload-bytes"


def test_the_handler_response_carries_its_headers():
    response, payload = call()
    assert response.status == "200 OK"
    assert response.header("Content-Type") == "text/html; charset=UTF-8"
    assert payload


def test_an_unrouted_path_answers_404():
    response, payload = call(path="/nowhere")
    assert response.status.startswith("404")
    assert b"404" in payload


def test_a_raising_handler_answers_500_instead_of_hanging():
    response, payload = call(path="/boom")
    assert response.status.startswith("500")
    assert payload


def test_the_serving_layer_uses_the_adapter_instead_of_the_removed_helper():
    from cms.io import web_service

    assert web_service.WSGIAdapter is WSGIAdapter
    assert not hasattr(tornado.wsgi, "WSGIApplication"), \
        "tornado still ships WSGIApplication — the adapter's reason is gone"
