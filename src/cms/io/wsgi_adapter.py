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

"""Serve a Tornado Application as a WSGI callable.

WHY this lives here: CMS runs its Tornado handlers under gevent's WSGI server, which needs a
WSGI callable, while the handler model is Tornado's. ``tornado.wsgi.WSGIApplication`` used to
supply exactly that direction; it is gone, and ``tornado.wsgi.WSGIContainer`` is the opposite
one (mount a WSGI app inside Tornado). Every web service in this package therefore adapts
through this module instead of carrying a copy.
"""

import asyncio
import logging

from tornado.httputil import HTTPHeaders, HTTPServerRequest, RequestStartLine
from tornado.web import Application


logger = logging.getLogger(__name__)


class _WSGIConnection:
    """The connection stand-in a ``RequestHandler`` writes to.

    A WSGI call has no socket of its own: gevent owns it and hands the response back through
    ``start_response`` plus the iterable this adapter returns. Every write the handler makes is
    recorded here and replayed to the WSGI server.
    """

    def __init__(self, start_response):
        self._start_response = start_response
        self._status = None
        self._headers = []
        self._chunks = []
        self._finished = False

    def write_headers(self, start_line, headers, chunk=None, callback=None):
        if self._status is None:
            self._status = "%d %s" % (start_line.code, start_line.reason)
            self._headers = list(headers.get_all())
            self._start_response(self._status, self._headers)
        if chunk is not None:
            self.write(chunk)
        return None

    def write(self, chunk, callback=None):
        if self._status is None:
            raise RuntimeError("the handler wrote a body before its headers")
        self._chunks.append(chunk)
        return None

    def finish(self):
        if self._status is None:
            raise RuntimeError("the handler finished without writing headers")
        self._finished = True

    def set_close_callback(self, callback):
        """Accepted and dropped: a WSGI call cannot outlive the response it returns."""

    def detach(self):
        raise RuntimeError("a WSGI response cannot be detached from its connection")


class WSGIAdapter:
    """Adapt a ``tornado.web.Application`` to the WSGI calling convention."""

    def __init__(self, application: Application):
        self.application = application

    def __call__(self, environ, start_response):
        connection = _WSGIConnection(start_response)
        request = self._build_request(environ, connection)
        loop = asyncio.new_event_loop()
        try:
            # The loop has to exist before Tornado schedules the handler, because that is where
            # its coroutine is created (gen.convert_yielded uses the current event loop).
            asyncio.set_event_loop(loop)
            delegate = self.application.find_handler(request)
            self._run(loop, delegate.execute())
        finally:
            asyncio.set_event_loop(None)
            loop.close()
        connection.finish()
        # Only Tornado's own HTTP server strips a HEAD body; a WSGI server forwards every chunk.
        return [] if request.method == "HEAD" else connection._chunks

    @staticmethod
    def _build_request(environ, connection):
        """Recreate the parts of a Tornado request that a handler reads."""
        headers = HTTPHeaders()
        for key, value in environ.items():
            if key.startswith("HTTP_"):
                headers.add(key[5:].replace("_", "-"), value)
        for key, name in (("CONTENT_TYPE", "Content-Type"),
                          ("CONTENT_LENGTH", "Content-Length")):
            if environ.get(key):
                headers[name] = environ[key]
        body = b""
        length = environ.get("CONTENT_LENGTH")
        if length:
            body = environ["wsgi.input"].read(int(length))
        uri = environ.get("PATH_INFO", "/")
        if environ.get("QUERY_STRING"):
            uri += "?" + environ["QUERY_STRING"]
        # The host travels in the Host header, which this request carries like a real one.
        request = HTTPServerRequest(
            start_line=RequestStartLine(
                environ.get("REQUEST_METHOD", "GET"),
                uri,
                environ.get("SERVER_PROTOCOL", "HTTP/1.1")),
            headers=headers,
            body=body,
            connection=connection,
        )
        request.remote_ip = environ.get("REMOTE_ADDR")
        request.files = {}
        return request

    @staticmethod
    def _run(loop, prepared):
        """Drive the coroutine Tornado created for the handler to completion.

        Tornado 6 runs every handler as a coroutine, and there is no asyncio loop under the
        gevent server, so the adapter owns the loop for the duration of one request. A handler
        that waits on real I/O would block here — the CMS handlers are synchronous, and a
        future one that is not needs the loop to be given to it explicitly rather than being
        silently half-run.
        """
        if prepared is not None:
            loop.run_until_complete(prepared)
        tasks = [task for task in asyncio.all_tasks(loop) if not task.done()]
        if tasks:
            loop.run_until_complete(asyncio.gather(*tasks))
