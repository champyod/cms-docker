#!/usr/bin/env python3
# tests/test_contest_xsrf_authorization.py — a bare X-CMS-Authorization must not skip XSRF.
#
# WHY this suite exists: ContestHandler.check_xsrf_cookie() skipped Tornado's XSRF check for
# any request that carried an X-CMS-Authorization header. A header is set by whoever sends the
# request, so any cross-site page could bypass the only CSRF guard on the form endpoints by
# adding a junk header. The bypass exists for API clients, and what those hold is a value the
# server signed (the contest's login cookie), so the bypass is pinned here to a value that
# decodes: garbage is refused, a value signed for another contest's cookie is refused, a valid
# one still skips, and a request without the header still needs the token.
#
# Tornado calls check_xsrf_cookie() before prepare(), so self.contest is still None there and
# the cookie name comes from the shape the server was started in: the contest in the URL when
# it serves all contests, the registry row when it serves one. Both shapes are exercised.
#
# The handler module imports the sqlalchemy-backed cms.db, which this checkout does not
# install, so the suite supplies those import surfaces as placeholders — the technique
# tests/test_service_contest_binding.py uses. The real ContestHandler.check_xsrf_cookie(),
# the real helper, the real tornado.web.RequestHandler XSRF check and real
# tornado.web.create_signed_value() values are what run. A full request through the database,
# prepare() and authenticate_request() is NOT exercised here.
#
# Usage: python3 tests/test_contest_xsrf_authorization.py

import importlib.util
import os
import sys
import types
import unittest
import warnings

try:
    import tornado.web
    from tornado.httputil import HTTPHeaders, HTTPServerRequest
except ImportError:  # pragma: no cover - a bare `make test` stages no tornado; CI installs it
    print("SKIP: tornado is not installed, so the XSRF suite cannot run here")
    raise SystemExit(0)

LIB_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(LIB_DIR)
SRC_ROOT = os.path.join(REPO_ROOT, "src")

SECRET = b"ws156-secret-0123456789abcdefghij"  # 32 bytes, as config's hex-decoded secret is
CONTEST = "ws156"
COOKIE_NAME = CONTEST + "_login"
HEADER = "X-CMS-Authorization"


class FakeBaseHandler(tornado.web.RequestHandler):
    """Stand-in for handlers/base.BaseHandler and CommonRequestHandler.

    Carries the two things ContestHandler reads before a contest is chosen: the contest
    attribute CommonRequestHandler.__init__ leaves as None, and the service whose
    contest_id decides the URL shape.
    """

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.contest = None
        self.sql_session = None
        self.service = types.SimpleNamespace(contest_id=None)

    def is_multi_contest(self):
        return self.service.contest_id is None


class FakeContest:
    """Stand-in for cms.db.Contest: get_from_id answers the registry row's contest."""

    name = CONTEST

    @classmethod
    def get_from_id(cls, contest_id, session):
        if cls.name is None:
            return None
        return types.SimpleNamespace(name=cls.name)


class _Stub:
    pass


def install_surface():
    """Supply every non-stdlib import cms.server.contest.handlers.contest performs."""

    def module(name, path=None, **attributes):
        module_object = types.ModuleType(name)
        if path is not None:
            module_object.__path__ = [path]
        for key, value in attributes.items():
            setattr(module_object, key, value)
        sys.modules[name] = module_object
        return module_object

    module("cms", os.path.join(SRC_ROOT, "cms"),
           config=types.SimpleNamespace(
               contest_web_server=types.SimpleNamespace(cookie_duration=3600)),
           TOKEN_MODE_MIXED="mixed")
    module("cms.db", os.path.join(SRC_ROOT, "cms", "db"),
           Contest=FakeContest, ContestTask=_Stub, Submission=_Stub,
           Task=_Stub, UserTest=_Stub)
    module("cms.db.user", Participation=_Stub)
    module("cms.db.username", get_display_name=lambda *args, **kwargs: None)
    module("cms.locale", filter_language_codes=lambda codes, allowed: codes)
    module("cms.server", os.path.join(SRC_ROOT, "cms", "server"),
           FileHandlerMixin=_Stub)
    module("cms.server.util", Url=_Stub)
    module("cms.server.captcha", Captcha=_Stub)
    module("cms.server.login_exemption", is_login_exempt=lambda *args, **kwargs: False)
    module("cms.server.login_lockout_ledger",
           record_login_lockout=lambda *args, **kwargs: None)
    module("cms.server.credits", load_credits=lambda *args, **kwargs: None)
    module("cms.server.contest", os.path.join(SRC_ROOT, "cms", "server", "contest"))
    module("cms.server.contest.authentication",
           authenticate_request=lambda *args, **kwargs: (None, None, False))
    module("cms.server.contest.phase_management",
           compute_actual_phase=lambda *args, **kwargs: 0)
    module("cms.server.contest.handlers",
           os.path.join(SRC_ROOT, "cms", "server", "contest", "handlers"))
    module("cms.server.contest.handlers.base", BaseHandler=FakeBaseHandler)
    module("cmscommon", os.path.join(SRC_ROOT, "cmscommon"))
    module("cmscommon.datetime", get_timezone=lambda *args, **kwargs: None)


install_surface()

_SPEC = importlib.util.spec_from_file_location(
    "cms.server.contest.handlers.contest",
    os.path.join(SRC_ROOT, "cms", "server", "contest", "handlers", "contest.py"))
contest_module = importlib.util.module_from_spec(_SPEC)
sys.modules[_SPEC.name] = contest_module
_SPEC.loader.exec_module(contest_module)

ContestHandler = contest_module.ContestHandler


class FakeConnection:
    """The only connection method RequestHandler.__init__ calls."""

    def set_close_callback(self, callback):
        pass


def make_request(headers):
    with warnings.catch_warnings():
        # Tornado 6.6 deprecates the method/uri arguments in favour of start_line, which
        # older Tornado releases do not accept; the deprecated pair keeps the suite
        # loadable on both.
        warnings.simplefilter("ignore", DeprecationWarning)
        return HTTPServerRequest(
            method="POST",
            uri="/%s/submission" % CONTEST,
            headers=HTTPHeaders(headers or {}),
            body=b"",
            connection=FakeConnection())


def signed(value, cookie_name=COOKIE_NAME):
    """A header value minted the way the server mints a login cookie."""
    return tornado.web.create_signed_value(SECRET, cookie_name, value).decode()


class TestXsrfBypassNeedsSignedHeader(unittest.TestCase):
    def setUp(self):
        FakeContest.name = CONTEST
        self.application = tornado.web.Application(
            cookie_secret=SECRET, xsrf_cookies=True)

    def handler(self, headers=None, contest_id=None, path_args=()):
        """A ContestHandler as check_xsrf_cookie() sees it: before prepare().

        contest is None because Tornado runs the XSRF check before prepare() picks the
        contest; the name has to come from the URL shape or the registry row. No one is
        signed in: the real get_current_user() needs the database, and Tornado's
        xsrf_token only reads current_user to pick the cookie's lifetime.
        """
        handler = ContestHandler(self.application, make_request(headers))
        handler.service.contest_id = contest_id
        handler.path_args = list(path_args)
        handler._current_user = None
        return handler

    def assert_xsrf_refused(self, handler):
        """The real XSRF check ran and refused the request for the missing token."""
        with self.assertRaises(tornado.web.HTTPError) as raised:
            handler.check_xsrf_cookie()
        self.assertEqual(raised.exception.status_code, 403)
        self.assertEqual(raised.exception.log_message,
                         "'_xsrf' argument missing from POST")

    # --- the defect: a bare header used to skip the check -------------------

    def test_a_bare_authorization_header_does_not_skip_xsrf(self):
        self.assert_xsrf_refused(self.handler(
            {HEADER: "anything-a-client-can-type"}, contest_id=None,
            path_args=[CONTEST]))

    def test_a_value_signed_for_another_cookie_name_does_not_skip_xsrf(self):
        self.assert_xsrf_refused(self.handler(
            {HEADER: signed(b"participation", cookie_name="another_login")},
            contest_id=None, path_args=[CONTEST]))

    def test_the_single_contest_shape_refuses_a_bare_header(self):
        self.assert_xsrf_refused(self.handler(
            {HEADER: "not-signed"}, contest_id=7))

    # --- the behaviour that must survive ------------------------------------

    def test_a_signed_authorization_header_still_skips_xsrf(self):
        handler = self.handler({HEADER: signed(b"participation")},
                               contest_id=None, path_args=[CONTEST])
        self.assertIsNone(handler.check_xsrf_cookie())

    def test_the_single_contest_shape_still_accepts_a_signed_header(self):
        handler = self.handler({HEADER: signed(b"participation")}, contest_id=7)
        self.assertIsNone(handler.check_xsrf_cookie())

    def test_a_post_without_the_header_needs_the_xsrf_token(self):
        self.assert_xsrf_refused(self.handler(contest_id=None, path_args=[CONTEST]))

    def test_a_post_without_the_header_passes_with_a_valid_token(self):
        # The paired control: the ordinary browser path still works, so a refusal
        # cannot be read as "the endpoint refuses everything".
        handler = self.handler(contest_id=None, path_args=[CONTEST])
        handler.request.headers["X-Xsrftoken"] = handler.xsrf_token.decode()
        self.assertIsNone(handler.check_xsrf_cookie())

    # --- the helper get_current_user() now reuses ---------------------------

    def test_the_helper_decodes_a_value_signed_for_the_contest_cookie(self):
        handler = self.handler({HEADER: signed(b"participation")})
        handler.contest = types.SimpleNamespace(name=CONTEST)  # after prepare()
        self.assertEqual(handler._signed_authorization_header(), b"participation")

    def test_the_helper_returns_none_for_a_value_we_did_not_sign(self):
        handler = self.handler({HEADER: "garbage"})
        handler.contest = types.SimpleNamespace(name=CONTEST)
        self.assertIsNone(handler._signed_authorization_header())

    def test_the_helper_returns_none_without_a_header(self):
        handler = self.handler()
        handler.contest = types.SimpleNamespace(name=CONTEST)
        self.assertIsNone(handler._signed_authorization_header())

    def test_the_helper_fails_closed_when_the_registry_row_is_gone(self):
        FakeContest.name = None
        handler = self.handler({HEADER: signed(b"participation")}, contest_id=7)
        self.assertIsNone(handler._signed_authorization_header())


if __name__ == "__main__":
    unittest.main(verbosity=2)
