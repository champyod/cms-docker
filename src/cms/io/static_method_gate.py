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

"""Refuse methods other than GET and HEAD on the static mount."""

STATIC_PREFIX = "/static"
READ_METHODS = ("GET", "HEAD")
ALLOW = ", ".join(READ_METHODS)


class StaticMethodGate:
    """Wrap the static file mount so only read methods reach it.

    Werkzeug's file middleware answers a mounted path with the file for every method, and it
    writes the body a HEAD must not carry, so both decisions are made here.
    """

    def __init__(self, wsgi_app, prefix: str = STATIC_PREFIX):
        self.wsgi_app = wsgi_app
        self.prefix = prefix

    def __call__(self, environ, start_response):
        path = environ.get("PATH_INFO", "")
        if path != self.prefix and not path.startswith(self.prefix + "/"):
            return self.wsgi_app(environ, start_response)
        method = environ.get("REQUEST_METHOD", "GET")
        if method not in READ_METHODS:
            start_response("405 Method Not Allowed", [
                ("Allow", ALLOW),
                ("Content-Length", "0"),
            ])
            return [b""]
        body = self.wsgi_app(environ, start_response)
        return [] if method == "HEAD" else body
