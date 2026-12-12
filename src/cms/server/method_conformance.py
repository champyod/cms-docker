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

"""The HTTP method contract every CMS handler keeps, in one place.

"""

import logging

from tornado.web import RequestHandler


logger = logging.getLogger(__name__)

_METHOD_NOT_ALLOWED = 405


def _implemented_methods(handler_class: type[RequestHandler]) -> list[str]:
    """Return the verbs this handler answers, for the Allow header of a 405.

    """
    verbs = [verb for verb in RequestHandler.SUPPORTED_METHODS
             if getattr(handler_class, verb.lower(), None)
             is not RequestHandler._unimplemented_method]
    # HEAD is answered only where GET is, so a route without GET must not advertise it.
    if "HEAD" in verbs and "GET" not in verbs:
        verbs.remove("HEAD")
    return verbs


class MethodConformance(RequestHandler):
    """Answer HEAD wherever GET is answered, and name the methods on a 405.

    """

    def head(self, *args, **kwargs):
        """Answer HEAD with the GET handler's status and headers, which RFC 9110 9.3.2 requires.

        """
        get = getattr(type(self), "get", None)
        if get is None or get is RequestHandler._unimplemented_method:
            super().head(*args, **kwargs)
            return
        return get(self, *args, **kwargs)

    def send_error(self, status_code: int = 500, **kwargs: object) -> None:
        """Send the error response, naming the allowed methods on a 405.

        """
        if status_code != _METHOD_NOT_ALLOWED or self._headers_written:
            super().send_error(status_code, **kwargs)
            return
        allowed = _implemented_methods(type(self))
        # tornado's clear() drops every header, so Allow has to be set after it, not before.
        self.clear()
        self.set_status(_METHOD_NOT_ALLOWED)
        if allowed:
            self.set_header("Allow", ", ".join(allowed))
        try:
            self.write_error(_METHOD_NOT_ALLOWED, **kwargs)
        except Exception:
            logger.error("Uncaught exception in write_error", exc_info=True)
        if not self._finished:
            self.finish()
