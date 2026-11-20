#!/usr/bin/env python3

# Contest Management System - http://cms-dev.github.io/
# Copyright © 2010-2014 Giovanni Mascellani <mascellani@poisson.phc.unipi.it>
# Copyright © 2010-2016 Stefano Maggiolo <s.maggiolo@gmail.com>
# Copyright © 2010-2012 Matteo Boscariol <boscarim@hotmail.com>
# Copyright © 2012-2017 Luca Wehrstedt <luca.wehrstedt@gmail.com>
# Copyright © 2013 Bernard Blackham <bernard@largestprime.net>
# Copyright © 2014 Artem Iglikov <artem.iglikov@gmail.com>
# Copyright © 2014 Fabian Gundlach <320pointsguy@gmail.com>
# Copyright © 2015-2016 William Di Luigi <williamdiluigi@gmail.com>
# Copyright © 2016 Myungwoo Chun <mc.tamaki@gmail.com>
# Copyright © 2016 Amir Keivan Mohtashami <akmohtashami97@gmail.com>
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

"""Contest handler classes for CWS.

"""

from collections.abc import Callable
import functools
import ipaddress
import json
import logging
import typing

import collections

from cms.db.user import Participation
from cms.server.util import Url

try:
    collections.MutableMapping
except:
    # Monkey-patch: Tornado 4.5.3 does not work on Python 3.11 by default
    collections.MutableMapping = collections.abc.MutableMapping

import tornado.web

from cms import config, TOKEN_MODE_MIXED
from cms.db import Contest, ContestTask, Submission, Task, UserTest
from cms.db.username import get_display_name
from cms.locale import filter_language_codes
from cms.server import FileHandlerMixin
from cms.server.captcha import Captcha
from cms.server.login_exemption import is_login_exempt
from cms.server.login_lockout_ledger import record_login_lockout
from cms.server.contest.authentication import authenticate_request
from cms.server.credits import load_credits
from cmscommon.cookies import session_cookie_attributes
from cmscommon.datetime import get_timezone
from .base import BaseHandler
from ..phase_management import compute_actual_phase


logger = logging.getLogger(__name__)


NOTIFICATION_ERROR = "error"
NOTIFICATION_WARNING = "warning"
NOTIFICATION_SUCCESS = "success"


class ContestHandler(BaseHandler):
    """A handler that has a contest attached.

    Most of the RequestHandler classes in this application will be a
    child of this class.

    """

    _cws_captcha: Captcha | None = None

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.contest_url: Url = None
        self.contest: Contest
        self.impersonated_by_admin = False

    def set_login_cookie(self, name: str, value: str | bytes) -> None:
        """Issue or refresh the contest session with one attribute source."""
        self.set_secure_cookie(
            name,
            value,
            expires_days=None,
            max_age=config.contest_web_server.cookie_duration,
            **session_cookie_attributes(),
        )

    def clear_login_cookie(self, name: str) -> None:
        """Clear the contest session with the same attributes used to issue it."""
        self.clear_cookie(name, **session_cookie_attributes())

    @property
    def captcha(self) -> Captcha:
        """Return the CWS's adaptive login captcha.

        Built once per process and cached on the class: the failure counters it
        carries are process-wide, exactly as the admin panel's are, and
        rebuilding it per request would reset them on every page load.

        """
        if ContestHandler._cws_captcha is None:
            ContestHandler._cws_captcha = Captcha(
                config.contest_web_server.captcha,
                lockout_sink=record_login_lockout,
                is_exempt=is_login_exempt)
        return ContestHandler._cws_captcha

    def prepare(self):
        self.choose_contest()

        if self.contest.allowed_localizations:
            lang_codes = filter_language_codes(
                list(self.available_translations.keys()),
                self.contest.allowed_localizations)
            self.available_translations = dict(
                (k, v) for k, v in self.available_translations.items()
                if k in lang_codes)

        super().prepare()

        if self.is_multi_contest():
            self.contest_url = self.url[self.contest.name]
        else:
            self.contest_url = self.url

        # Run render_params() now, not at the beginning of the request,
        # because we need contest_name
        self.r_params = self.render_params()

    def choose_contest(self):
        """Fill self.contest using contest passed as argument or path.

        If a contest was specified as argument to CWS, fill
        self.contest with that; otherwise extract it from the URL path.

        """
        if self.is_multi_contest():
            # Choose the contest found in the path argument
            # see: https://github.com/tornadoweb/tornado/issues/1673
            contest_name = self.path_args[0]

            # Select the correct contest or return an error
            self.contest = self.sql_session.query(Contest)\
                .filter(Contest.name == contest_name).first()
            if self.contest is None:
                self.contest = Contest(
                    name=contest_name, description=contest_name)
                # render_params in this class assumes the contest is loaded,
                # so we cannot call it without a fully defined contest. Luckily
                # the one from the base class is enough to display a 404 page.
                super().prepare()
                self.r_params = super().render_params()
                raise tornado.web.HTTPError(404)
        else:
            # Select the contest specified on the command line
            self.contest = Contest.get_from_id(
                self.service.contest_id, self.sql_session)

    def _login_cookie_name(self) -> str | None:
        """Return the "<contest>_login" cookie name for this request.

        check_xsrf_cookie() runs before prepare(), so the contest has not
        been chosen yet; the name then comes from the same source that
        choose_contest() will read.

        return: the cookie name, or None if the contest is not knowable
            (in which case callers must act as if no signed value exists).

        """
        if self.contest is not None:
            return self.contest.name + "_login"
        contest_id = self.service.contest_id
        if contest_id is None:
            # The server serves every contest, so the URL names this one.
            if not self.path_args:
                return None
            return self.path_args[0] + "_login"
        contest = Contest.get_from_id(contest_id, self.sql_session)
        if contest is None:
            return None
        return contest.name + "_login"

    def _signed_authorization_header(self) -> bytes | None:
        """Decode the X-CMS-Authorization header, or return None.

        The header carries the value of the signed login cookie, which only
        this server can mint. A header is set by whoever sends the request,
        so only a value that decodes is evidence of an API client: that is
        what lets such a client skip the XSRF check (see
        check_xsrf_cookie()).

        return: the decoded header value, or None if the header is absent,
            the contest is unknown, or the value was not signed by us.

        """
        header_value = self.request.headers.get("X-CMS-Authorization")
        cookie_name = self._login_cookie_name()
        if header_value is None or cookie_name is None:
            return None
        return tornado.web.decode_signed_value(
            self.application.settings["cookie_secret"],
            cookie_name,
            header_value)

    def get_current_user(self) -> Participation | None:
        """Return the currently logged in participation.

        The name is get_current_user because tornado requires that
        name.

        The participation is obtained from one of the possible sources:
        - if IP autologin is enabled, the remote IP address is matched
          with the participation IP address; if a match is found, that
          participation is returned; in case of errors, None is returned;
        - if username/password authentication is enabled, and a
          "X-CMS-Authorization" header is present and valid, the
          corresponding participation is returned.
        - if username/password authentication is enabled, and the cookie
          is valid, the corresponding participation is returned, and the
          cookie is refreshed.

        After finding the participation, IP login and hidden users
        restrictions are checked.

        In case of any error, or of a login by other sources, the
        cookie is deleted.

        return: the participation object for the
            user logged in for the running contest.

        """
        cookie_name = self.contest.name + "_login"
        cookie = self.get_secure_cookie(cookie_name)
        authorization_header = self._signed_authorization_header()

        try:
            ip_address = ipaddress.ip_address(self.request.remote_ip)
        except ValueError:
            logger.warning("Invalid IP address provided by Tornado: %s",
                           self.request.remote_ip)
            return None

        participation, cookie, impersonated = authenticate_request(
            self.sql_session, self.contest,
            self.timestamp, cookie,
            authorization_header,
            ip_address)

        if cookie is None:
            self.clear_login_cookie(cookie_name)
        elif self.refresh_cookie:
            self.set_login_cookie(cookie_name, cookie)

        self.impersonated_by_admin = impersonated
        return participation

    def render_params(self):
        ret = super().render_params()

        ret["contest"] = self.contest

        if self.contest_url is not None:
            ret["contest_url"] = self.contest_url

        ret["phase"] = self.contest.phase(self.timestamp)

        ret["questions_enabled"] = self.contest.allow_questions
        ret["testing_enabled"] = self.contest.allow_user_tests

        if self.current_user is not None:
            participation = self.current_user
            ret["participation"] = participation
            ret["user"] = participation.user

            # WHY: the navbar shows the display username the
            # contestant chose for this contest when the policy
            # allows one; get_display_name falls back to the real
            # name, so every page agrees with the ranking.
            ret["display_name"] = get_display_name(
                self.sql_session, self.contest.id,
                participation.user)

            res = compute_actual_phase(
                self.timestamp, self.contest.start, self.contest.stop,
                self.contest.analysis_start if self.contest.analysis_enabled
                else None,
                self.contest.analysis_stop if self.contest.analysis_enabled
                else None,
                self.contest.per_user_time, participation.starting_time,
                participation.delay_time, participation.extra_time)

            ret["actual_phase"], ret["current_phase_begin"], \
                ret["current_phase_end"], ret["valid_phase_begin"], \
                ret["valid_phase_end"] = res

            if ret["actual_phase"] == 0:
                ret["phase"] = 0

        # the timezone must be set on the pre-login pages too, which carry no user
        user = self.current_user.user if self.current_user is not None else None
        ret["timezone"] = get_timezone(user, self.contest)

        # some information about token configuration
        ret["tokens_contest"] = self.contest.token_mode

        # WHY every CWS page carries these: the widget belongs to the login and
        # registration forms, which live in templates shared by several
        # handlers, so the facts are computed once here.
        ret.update(self.captcha.render_params(
            self.get_argument("username", ""), self.request.remote_ip))

        t_tokens = set(t.token_mode for t in self.contest.tasks)
        if len(t_tokens) == 1:
            ret["tokens_tasks"] = next(iter(t_tokens))
        else:
            ret["tokens_tasks"] = TOKEN_MODE_MIXED

        # WHY every CWS page carries these two: AGPL-13 requires the offer of
        # the Corresponding Source to reach the users interacting with this
        # server, so the footer needs the deployment's own source URL, which a
        # self-hosted fork configures, and the licence identity, which must not
        # be typed into a template where it can drift from the credits file.
        ret["config"] = config
        ret["credits"] = load_credits()

        return ret

    def get_login_url(self):
        """The login url depends on the contest name, so we can't just
        use the "login_url" application parameter.

        """
        return self.contest_url()

    def get_task(self, task_name: str) -> Task | None:
        """Return the task in the contest with the given name.

        task_name: the name of the task we are interested in.

        return: the corresponding task object, if found.

        """
        return self.sql_session.query(Task) \
            .filter(Task.contest_tasks.any(ContestTask.contest == self.contest)) \
            .filter(Task.name == task_name) \
            .one_or_none()

    def get_submission(self, task: Task, opaque_id: str | int) -> Submission | None:
        """Return the num-th contestant's submission on the given task.

        task: a task for the contest that is being served.
        submission_num: a positive number, in decimal encoding.

        return: the submission_num-th submission
            (1-based), in chronological order, that was sent by the
            currently logged in contestant on the given task (None if
            not found).

        """
        return self.sql_session.query(Submission) \
            .filter(Submission.participation == self.current_user) \
            .filter(Submission.task == task) \
            .filter(Submission.opaque_id == int(opaque_id)) \
            .first()

    def get_user_test(self, task: Task, user_test_num: int) -> UserTest | None:
        """Return the num-th contestant's test on the given task.

        task: a task for the contest that is being served.
        user_test_num: a positive number, in decimal encoding.

        return: the user_test_num-th user test, in
            chronological order, that was sent by the currently logged
            in contestant on the given task (None if not found).

        """
        return self.sql_session.query(UserTest) \
            .filter(UserTest.participation == self.current_user) \
            .filter(UserTest.task == task) \
            .order_by(UserTest.timestamp) \
            .offset(int(user_test_num) - 1) \
            .first()

    def add_notification(
        self, subject: str, text: str, level: str, text_params: object | None = None
    ):
        subject = self._(subject)
        text = self._(text)
        if text_params is not None:
            text %= text_params
        self.service.add_notification(self.current_user.user.username,
                                      self.timestamp, subject, text, level)

    def notify_success(
        self, subject: str, text: str, text_params: object | None = None
    ):
        self.add_notification(subject, text, NOTIFICATION_SUCCESS, text_params)

    def notify_warning(
        self, subject: str, text: str, text_params: object | None = None
    ):
        self.add_notification(subject, text, NOTIFICATION_WARNING, text_params)

    def notify_error(self, subject: str, text: str, text_params: object | None = None):
        self.add_notification(subject, text, NOTIFICATION_ERROR, text_params)

    def json(self, data, status_code=200):
        self.set_header("Content-type", "application/json; charset=utf-8")
        self.set_status(status_code)
        self.write(json.dumps(data))

    def check_xsrf_cookie(self):
        # A custom header is not set by the browser, so a request carrying a
        # server-minted one may skip the XSRF check. The signature is what
        # makes it server-minted: any client can send a header, so a value we
        # cannot decode still has to pass the regular check.
        if self._signed_authorization_header() is None:
            super().check_xsrf_cookie()


class FileHandler(ContestHandler, FileHandlerMixin):
    pass

_P = typing.ParamSpec("_P")
_R = typing.TypeVar("_R")
_Self = typing.TypeVar("_Self", bound="ContestHandler")

def api_login_required(
    func: Callable[typing.Concatenate[_Self, _P], _R],
) -> Callable[typing.Concatenate[_Self, _P], _R | None]:
    """A decorator filtering out unauthenticated requests.

    Unlike @tornado.web.authenticated, this returns a JSON error instead of
    redirecting.

    """

    @functools.wraps(func)
    def wrapped(self: _Self, *args: _P.args, **kwargs: _P.kwargs):
        if not self.current_user:
            self.json({"error": "An authenticated user is required"}, 403)
        else:
            return func(self, *args, **kwargs)

    return wrapped
