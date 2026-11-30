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

"""Adapt a tornado ``web.Application`` to WSGI.

Tornado removed the WSGI side of its API: ``tornado.wsgi.WSGIApplication``
was dropped in 5.0 and ``WSGIAdapter`` with the rest of ``tornado.wsgi`` in
6.6, which leaves only ``WSGIContainer`` — the opposite direction. CMS serves
its tornado handlers behind werkzeug middlewares on gevent's ``WSGIServer``,
so the adapter is what the web services need; this module provides it.

Why a local adapter rather than a version pin: the WSGI glue is ~90 lines of
tornado's own code and a pin would drag 24 advisories back for it. The bridge
stays synchronous, which is also WSGI's contract: an asynchronous handler
raises instead of returning before its response exists.
"""

import asyncio
import logging
import time
import urllib.parse

from tornado.httputil import HTTPConnection, HTTPHeaders, HTTPOutputError, \
    HTTPServerRequest, RequestStartLine
from tornado.ioloop import IOLoop
from tornado.web import Application

logger = logging.getLogger(__name__)

# A handler that has not finished within this budget is reported rather than
# left to hold a WSGI worker forever.
FINISH_TIMEOUT = 60.0


def _from_wsgi_str(value):
    """Decode a WSGI string (PEP 3333: latin-1 over the raw bytes)."""
    return value.encode("latin-1").decode("utf-8", "replace")


class _RequestContext:
    """The two facts a tornado request reads off its connection's context."""

    def __init__(self, remote_ip, protocol):
        self.remote_ip = remote_ip
        self.protocol = protocol


class _WSGIConnection(HTTPConnection):
    """Collects what a tornado handler writes, for one WSGI request."""

    def __init__(self, method, start_response, context):
        self.method = method
        self.start_response = start_response
        self.context = context
        self._write_buffer = []
        self._finished = False
        self._expected_content_remaining = None
        self._error = None

    def set_close_callback(self, callback):
        # WSGI cannot report a client that went away mid-request.
        pass

    def write_headers(self, start_line, headers, chunk=None, callback=None):
        if self.method == "HEAD":
            self._expected_content_remaining = 0
        elif "Content-Length" in headers:
            self._expected_content_remaining = int(headers["Content-Length"])
        else:
            self._expected_content_remaining = None
        self.start_response(
            "%s %s" % (start_line.code, start_line.reason),
            [(str(k), str(v)) for (k, v) in headers.get_all()])
        if chunk is not None:
            self.write(chunk, callback)
        elif callback is not None:
            callback()
        return None

    def write(self, chunk, callback=None):
        if self._expected_content_remaining is not None:
            self._expected_content_remaining -= len(chunk)
            if self._expected_content_remaining < 0:
                self._error = HTTPOutputError(
                    "Tried to write more data than Content-Length")
                raise self._error
        self._write_buffer.append(chunk)
        if callback is not None:
            callback()
        return None

    def finish(self):
        if (self._expected_content_remaining is not None
                and self._expected_content_remaining != 0):
            self._error = HTTPOutputError(
                "Tried to write %d bytes less than Content-Length"
                % self._expected_content_remaining)
            raise self._error
        self._finished = True


async def _wait_async(connection):
    """Yield to the loop until the handler has written its response."""
    deadline = time.monotonic() + FINISH_TIMEOUT
    while not connection._finished and connection._error is None:
        if time.monotonic() >= deadline:
            return
        await asyncio.sleep(0)


def _wait_for_finish(connection):
    """Run the loop while tornado 6's scheduled handler completes.

    Tornado 6 runs a handler on the asyncio loop instead of inline, so a WSGI
    call has to drive that loop before it can return the response.
    """
    if connection._finished:
        return
    IOLoop.current().run_sync(lambda: _wait_async(connection))


class WSGIAdapter:
    """Serve a ``tornado.web.Application`` as a WSGI application."""

    def __init__(self, application):
        self.application = application

    def __call__(self, environ, start_response):
        method = environ["REQUEST_METHOD"]
        uri = urllib.parse.quote(_from_wsgi_str(environ.get("SCRIPT_NAME", "")))
        uri += urllib.parse.quote(_from_wsgi_str(environ.get("PATH_INFO", "")))
        if environ.get("QUERY_STRING"):
            uri += "?" + environ["QUERY_STRING"]
        headers = HTTPHeaders()
        if environ.get("CONTENT_TYPE"):
            headers["Content-Type"] = environ["CONTENT_TYPE"]
        if environ.get("CONTENT_LENGTH"):
            headers["Content-Length"] = environ["CONTENT_LENGTH"]
        for key in environ:
            if key.startswith("HTTP_"):
                headers[key[5:].replace("_", "-")] = environ[key]
        if "Host" not in headers:
            headers["Host"] = environ.get("SERVER_NAME", "localhost")
        body = b""
        if headers.get("Content-Length"):
            body = environ["wsgi.input"].read(int(headers["Content-Length"]))
        connection = _WSGIConnection(
            method, start_response,
            _RequestContext(environ.get("REMOTE_ADDR", ""),
                            environ.get("wsgi.url_scheme", "http")))
        try:
            request = HTTPServerRequest(
                start_line=RequestStartLine(method, uri, "HTTP/1.1"),
                headers=headers, body=body, connection=connection)
        except TypeError:
            # Tornado before 6.7 takes the method and uri as separate arguments.
            request = HTTPServerRequest(
                method, uri, "HTTP/1.1", headers=headers, body=body,
                connection=connection)
        request._parse_body()
        # WHY before dispatch: tornado 6 hands the handler to the asyncio loop, which needs
        # a loop bound to this thread or dispatch raises on interpreters that do not create
        # one implicitly (3.14 raises where 3.12 still guessed).
        IOLoop.current()
        self.application(request)
        _wait_for_finish(connection)
        if connection._error:
            raise connection._error
        if not connection._finished:
            raise RuntimeError(
                "the handler did not finish within %ss" % FINISH_TIMEOUT)
        return connection._write_buffer
