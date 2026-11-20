#!/usr/bin/env python3

# Contest Management System - http://cms-dev.github.io/
# Copyright © 2010-2013 Giovanni Mascellani <mascellani@poisson.phc.unipi.it>
# Copyright © 2010-2015 Stefano Maggiolo <s.maggiolo@gmail.com>
# Copyright © 2010-2012 Matteo Boscariol <boscarim@hotmail.com>
# Copyright © 2012-2016 Luca Wehrstedt <luca.wehrstedt@gmail.com>
# Copyright © 2014 Artem Iglikov <artem.iglikov@gmail.com>
# Copyright © 2014 Fabian Gundlach <320pointsguy@gmail.com>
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

"""Non-categorized handlers for AWS.

"""

import json
import logging

from cms import ServiceCoord, get_service_shards, get_service_address
from cms.db import Admin, Contest, Question
from cms.server import login_refusal
from cms.server.captcha import Captcha, extract_provider, extract_token
from cms.server.credits import get_surface
from cms.server.jinja2_toolbox import markdown_filter
from cms.server.login_counters import login_attempt_context
from cmscommon.crypto import validate_password
from cmscommon.datetime import make_datetime, make_timestamp
from .base import BaseHandler, SimpleHandler, require_permission


logger = logging.getLogger(__name__)


class LoginHandler(SimpleHandler("login.html", authenticated=False)):
    """Login handler.

    """
    def get(self):
        # WHY the page needs the client's own state: the captcha is adaptive,
        # so the form has to carry the widget when this client is already over
        # the threshold, instead of making it fail once more to find out.
        self.r_params = self.render_params()
        self.r_params.update(self.captcha.render_params(
            self.get_argument("username", ""), self.request.remote_ip))
        self.render("login.html", **self.r_params)

    def post(self):
        username: str = self.get_argument("username", "")
        # WHY the username rides in the error redirect: the login page recomputes
        # the captcha from the counters, and a loopback client has no address
        # bucket to read, so without the username the account's own count would
        # be invisible and the widget would stay away while the next attempt is
        # refused for lacking its token.
        error_args = {"login_error": "true"}
        if len(username) > 0:
            error_args["username"] = username
        next_page: str = self.get_argument("next", None)
        if next_page is not None:
            error_args["next"] = next_page
            if next_page != "/":
                next_page = self.url(*next_page.strip("/").split("/"))
            else:
                next_page = self.url()
        else:
            next_page = self.url()
        error_page = self.url("login", **error_args)

        password: str = self.get_argument("password", "")
        client_ip: str = self.request.remote_ip

        # WHY the lockout is read before the captcha and before the account
        # lookup: while it holds it is what refused the attempt, and asking the
        # provider first would add a network round trip and could report an
        # outage as the obstacle instead. is_locked is not gated on the captcha
        # being configured, so a deployment with it off is still refused.
        # WHY the refusal is not recorded as a failure: the count is retained
        # while the window is live, so counting the refusal would slide the
        # window on every attempt and turn "wait a few minutes" into "never".
        if self.captcha.is_locked(username, client_ip):
            logger.info("Login refused for admin %r from IP %s: locked out.",
                        username, client_ip)
            error_args["login_error"] = login_refusal.LOCKED_REASON
            self.redirect(self.url("login", **error_args))
            return

        # WHY check the captcha before the password: a wrong or forged answer
        # must not be worth anything to an attacker, so the credential is not
        # even examined until the captcha has passed.
        refusal = login_refusal.refusal_for_outcome(self.captcha.verify(
            username, client_ip, extract_token(self), extract_provider(self)))
        if refusal is not None:
            logger.info("CAPTCHA refused for admin %r from IP %s: %s.", username,
                        client_ip, refusal.reason)
            error_args["login_error"] = refusal.reason
            self.redirect(self.url("login", **error_args))
            return

        admin: Admin | None = (
            self.sql_session.query(Admin).filter(Admin.username == username).first()
        )

        if admin is None:
            logger.warning("Nonexistent admin account: %s", username)
            self.captcha.record_failure(username, client_ip, login_attempt_context("admin-classic", self.request))
            self.redirect(error_page)
            return

        try:
            allowed = validate_password(admin.authentication, password,
                                        username)
        except ValueError:
            logger.warning("Unable to validate password for admin %r", username,
                           exc_info=True)
            allowed = False

        if not allowed or not admin.enabled:
            if not allowed:
                logger.info("Login error for admin %r from IP %s.", username,
                            client_ip)
                self.captcha.record_failure(username, client_ip, login_attempt_context("admin-classic", self.request))
            elif not admin.enabled:
                logger.info("Login successful for admin %r from IP %s, but "
                            "account is disabled.", username, client_ip)
            self.redirect(error_page)
            return

        logger.info("Admin logged in: %r from IP %s.", username, client_ip)
        self.captcha.record_success(username, client_ip)
        self.service.auth_handler.set(admin.id)
        self.redirect(next_page)


class LogoutHandler(BaseHandler):
    """Logout handler.

    """
    def post(self):
        self.service.auth_handler.clear()
        self.redirect(self.url())


class ResourcesHandler(BaseHandler):
    @require_permission(BaseHandler.AUTHENTICATED)
    def get(self, shard=None, contest_id=None):
        if contest_id is not None:
            self.contest = self.safe_get_item(Contest, contest_id)
            contest_address = [contest_id]
        else:
            contest_address = []

        if shard is None:
            shard = "all"

        self.r_params = self.render_params()
        self.r_params["resource_shards"] = \
            get_service_shards("ResourceService")
        self.r_params["resource_addresses"] = {}
        if shard == "all":
            for i in range(self.r_params["resource_shards"]):
                self.r_params["resource_addresses"][i] = get_service_address(
                    ServiceCoord("ResourceService", i)).ip
        else:
            shard = int(shard)
            try:
                address = get_service_address(
                    ServiceCoord("ResourceService", shard))
            except KeyError:
                self.redirect(self.url(*(["resourceslist"] + contest_address)))
                return
            self.r_params["resource_addresses"][shard] = address.ip

        self.render("resources.html", **self.r_params)


class NotificationsHandler(BaseHandler):
    """Displays notifications.

    """
    @require_permission(BaseHandler.AUTHENTICATED)
    def get(self):
        res = []
        last_notification = make_datetime(
            float(self.get_argument("last_notification", "0")))

        questions: list[Question] = (
            self.sql_session.query(Question)
            .filter(Question.reply_timestamp.is_(None))
            .filter(Question.question_timestamp > last_notification)
            .all()
        )

        for question in questions:
            res.append({
                "type": "new_question",
                "timestamp": make_timestamp(question.question_timestamp),
                "subject": question.subject,
                "text": question.text,
                "contest_id": question.participation.contest_id
            })

        # Simple notifications
        for notification in self.service.notifications:
            res.append({"type": "notification",
                        "timestamp": make_timestamp(notification[0]),
                        "subject": notification[1],
                        "text": notification[2]})
        self.service.notifications = []

        self.write(json.dumps(res))

class MarkdownRenderHandler(BaseHandler):
    """Renders Markdown for AWS message previews."""

    @require_permission(BaseHandler.AUTHENTICATED)
    def post(self):
        data = self.get_argument("input")
        rendered = markdown_filter(data)
        self.write(rendered)


class CreditsHandler(BaseHandler):
    """Displays the licence and the bundled third-party software.

    The admin web is reachable only by staff, so the section 13 offer is made
    by the notice the sidebar repeats on every page, and this page is what that
    notice points at for the full list. Nothing rendered here is contest- or
    admin-specific.
    """

    @require_permission(BaseHandler.AUTHENTICATED)
    def get(self):
        self.r_params = self.render_params()
        self.render("credits.html",
                    credits_surface=get_surface("admin"),
                    **self.r_params)

