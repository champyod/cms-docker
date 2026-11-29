#!/usr/bin/env python3
# tests/test_admin_login_gates.py — the classic admin login has to READ the
# failed-login counter it already writes (WS-150).
#
# WHY this suite exists: LoginHandler.post already records every refused
# credential against LoginFailureCounters and clears them on success, and
# crossing the threshold already writes the operator's login_lockout ledger
# row — but nothing ever called is_locked(), so the lockout could never engage
# and the audit trail claimed a refusal the server never made. Five wrong
# passwords must stop the sixth attempt even when it carries the right
# password, and the refusal itself must not be counted: the count is retained
# while the window is live, so recording the refusal would slide the window and
# turn "wait a few minutes" into "never".
#
# It drives the REAL LoginHandler.post loaded by path from
# src/cms/server/admin/handlers/main.py, over a REAL Captcha with a REAL
# LoginFailureCounters(InProcessBackend()) — so the threshold, the retained
# count and the retry window are the shipped ones rather than a stub's opinion
# of them. What is replaced is only the request plumbing (session, redirect,
# arguments) and the imports this checkout cannot install, in the style of
# tests/test_admin_testcase_download_gate.py.
#
# Usage: python3 tests/test_admin_login_gates.py

import importlib.util
import os
import re
import sys
import tempfile
import types
import unittest
from urllib.parse import parse_qs, urlsplit

try:
    import jinja2
except ImportError:  # pragma: no cover - a bare runner stages no jinja2; CI installs it
    print("SKIP: jinja2 is not installed, so the login-gate suite cannot run here")
    raise SystemExit(0)

if sys.prefix == "/usr":  # pragma: no cover - the CMS modules refuse a system interpreter
    print("SKIP: the CMS modules require a virtualenv, so the login-gate suite cannot run here")
    raise SystemExit(0)

LIB_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(LIB_DIR)
SRC_ROOT = os.path.join(REPO_ROOT, "src")
HANDLERS_DIR = os.path.join(SRC_ROOT, "cms", "server", "admin", "handlers")
ADMIN_TEMPLATES = os.path.join(SRC_ROOT, "cms", "server", "admin", "templates")

# The loader rejects the sample's shipped default secret, so the generated
# config carries a non-default 16-byte hex key.
SUITE_SECRET_KEY = "0123456789abcdef0123456789abcdef"

ADMIN_USER = "root"
REMOTE_IP = "203.0.113.7"
RIGHT_PASSWORD = "right-password"
WRONG_PASSWORD = "wrong-password"
# The shipped lockout: five failures inside the window refuse outright
# (config/cms.toml `ban_threshold`, LoginFailureCounters' default).
BAN_THRESHOLD = 5


def _config_path() -> str:
    """Return a config the loader accepts: the tracked sample with a real secret.

    WHY generated: config/cms.toml is not tracked, and importing cms.conf parses
    a whole config even though this suite only reads conf.CaptchaConfig.
    """
    with open(os.path.join(REPO_ROOT, "config", "cms.sample.toml"),
              encoding="utf-8") as source:
        sample = source.read()
    sample = re.sub(r'^secret_key = ".*"$', 'secret_key = "%s"' % SUITE_SECRET_KEY,
                    sample, count=1, flags=re.MULTILINE)
    path = os.path.join(tempfile.mkdtemp(prefix="cms-ws150-config-"), "cms.toml")
    with open(path, "w", encoding="utf-8") as generated:
        generated.write(sample)
    return path


if "CMS_CONFIG" not in os.environ:
    os.environ["CMS_CONFIG"] = _config_path()
sys.path.insert(0, SRC_ROOT)


def _load(module_name, relative_path):
    """Load one module straight from the source tree under its dotted name.

    `import cms` runs the package __init__, which reaches cms.db and so needs
    sqlalchemy and the rest of the runtime. The captcha chain needs neither, so
    its files are loaded directly and the tested code stays the real one.
    """
    spec = importlib.util.spec_from_file_location(
        module_name, os.path.join(SRC_ROOT, relative_path))
    module = importlib.util.module_from_spec(spec)
    sys.modules[module_name] = module
    spec.loader.exec_module(module)
    return module


# The package shells, so a by-path module can be imported under the name its
# own imports expect without executing the package initializers.
_cms = types.ModuleType("cms")
_cms.__path__ = [SRC_ROOT]
sys.modules["cms"] = _cms

_server = types.ModuleType("cms.server")
_server.__path__ = [os.path.join(SRC_ROOT, "cms", "server")]
sys.modules["cms.server"] = _server

# conf.py imports cms.log, which reaches the whole runtime; only
# set_detailed_logs is used here.
_log = types.ModuleType("cms.log")
_log.set_detailed_logs = lambda *_args, **_kwargs: None
sys.modules["cms.log"] = _log

conf = _load("cms.conf", "cms/conf.py")
provider = _load("cms.server.captcha_provider", "cms/server/captcha_provider.py")
backend = _load("cms.server.login_counter_backend",
                "cms/server/login_counter_backend.py")
counters = _load("cms.server.login_counters", "cms/server/login_counters.py")
health = _load("cms.server.captcha_health", "cms/server/captcha_health.py")
captcha = _load("cms.server.captcha", "cms/server/captcha.py")
refusal = _load("cms.server.login_refusal", "cms/server/login_refusal.py")


class HTTPError(Exception):
    """Mirror of tornado.web.HTTPError, carrying the status a gate raised."""

    def __init__(self, status_code, log_message=None, *args, **kwargs):
        super().__init__(log_message or "HTTP %d" % status_code)
        self.status_code = status_code
        self.log_message = log_message


def _stub(name, is_package=False, **attributes):
    """Register a placeholder module under name and return it."""
    module = types.ModuleType(name)
    if is_package:
        module.__path__ = [os.path.join(SRC_ROOT, *name.split("."))]
    module.__dict__.update(attributes)
    sys.modules[name] = module
    return module


def install_surface():
    """Supply every non-stdlib import handlers/base.py and main.py perform."""
    tornado = _stub("tornado", is_package=True)
    tornado.web = _stub(
        "tornado.web",
        HTTPError=HTTPError,
        RequestHandler=object,
        authenticated=lambda method: method)

    sqlalchemy = _stub("sqlalchemy", is_package=True)
    sqlalchemy.exc = _stub("sqlalchemy.exc", IntegrityError=Exception)
    sqlalchemy.orm = _stub(
        "sqlalchemy.orm", Query=object, subqueryload=lambda *args: None)

    _cms.__version__ = "test"
    _cms.config = types.SimpleNamespace()
    _cms.ServiceCoord = lambda *args: args
    _cms.get_service_shards = lambda *args: []
    _cms.get_service_address = lambda *args: types.SimpleNamespace(ip="127.0.0.1")

    entities = {
        name: type(name, (), {})
        for name in (
            "Admin", "Base", "Contest", "Dataset", "Manager", "Message",
            "Participation", "Question", "Session", "Submission",
            "SubmissionResult", "Task", "Team", "Testcase", "User", "UserTest")
    }
    # The login handler compares Admin.username before asking the session for
    # the row; the stand-in entity carries the class attribute that comparison
    # reads, and FakeQuery hands back the row regardless of what it decided.
    entities["Admin"] = type("Admin", (), {"username": ADMIN_USER})
    database = _stub("cms.db", is_package=True, **entities)
    _cms.db = database
    database.session = _stub("cms.db.session", Session=object, AdminSecuritySessionGen=object)
    database.permissions = _stub(
        "cms.db.permissions",
        AdminGroup=object, AdminPermissionOverride=object, Group=object,
        GroupPermission=object, Permission=object)

    grading = _stub("cms.grading", is_package=True)
    _cms.grading = grading
    grading.scoretypes = _stub(
        "cms.grading.scoretypes", get_score_type_class=lambda *args: None)
    grading.tasktypes = _stub(
        "cms.grading.tasktypes", get_task_type_class=lambda *args: None)
    grading.scoring = _stub(
        "cms.grading.scoring", compute_changes_for_dataset=lambda *a: [])

    _server.CommonRequestHandler = object
    _server.FileHandlerMixin = object
    _stub("cms.server.login_exemption", is_login_exempt=lambda *args: False)
    _stub("cms.server.login_lockout_ledger",
          record_login_lockout=lambda *args: None)
    _stub("cms.server.credits", get_surface=lambda *args: {},
          load_credits=lambda *args: {})
    _stub("cms.server.jinja2_toolbox", markdown_filter=lambda value: value)
    _stub("cms.server.admin", is_package=True)
    _stub("cms.server.admin.handlers", is_package=True)

    cmscommon = _stub("cmscommon", is_package=True)
    cmscommon.crypto = _stub(
        "cmscommon.crypto",
        hash_password=lambda *args: "",
        parse_authentication=lambda *args: None,
        validate_password=lambda *args: False)
    cmscommon.datetime = _stub(
        "cmscommon.datetime",
        make_datetime=lambda *args: None,
        make_timestamp=lambda *args: 0.0)


install_surface()

# The real handler modules, loaded from their own source.
handlers_base = _load("cms.server.admin.handlers.base",
                      "cms/server/admin/handlers/base.py")
handlers_main = _load("cms.server.admin.handlers.main",
                      "cms/server/admin/handlers/main.py")

LoginHandler = handlers_main.LoginHandler
ORIGINAL_VALIDATE_PASSWORD = handlers_main.validate_password


class ManualClock:
    """A clock the test moves by hand.

    The retry window is measured in minutes, so asserting that a refusal did
    NOT restart it otherwise means either waiting or reading private state.
    Driving the clock the backend already accepts keeps the assertion on the
    behaviour — the window does not move — rather than on the storage detail.
    """

    def __init__(self, now=1000.0):
        self.now = now

    def __call__(self):
        return self.now

    def advance(self, seconds):
        self.now += seconds


def make_captcha(clock, enabled=False, verify=None):
    """A real Captcha over real counters, with only the network stubbed out.

    enabled=False is the shipped configuration (config/cms.toml
    `captcha.enabled`), and the case that proves the lockout does not depend on
    the captcha being configured. is_exempt answers "not exempt" so the guard
    reads the counters; verify answers through the stub, since no case is about
    the provider itself.
    """
    counts = counters.LoginFailureCounters(
        backend=backend.InProcessBackend(clock=clock))
    return captcha.Captcha(
        conf.CaptchaConfig(
            enabled=enabled,
            provider="turnstile",
            site_key="site-key" if enabled else "",
            secret_key="secret" if enabled else "",
            threshold=3,
            ban_threshold=BAN_THRESHOLD),
        counters=counts,
        verify=verify if verify is not None else (lambda *_: True),
        is_exempt=lambda *_: False)


class FakeRequest:
    """The request facts the login path reads."""

    def __init__(self):
        self.remote_ip = REMOTE_IP
        self.path = "/login"
        self.headers = {"User-Agent": "test-suite"}


class FakeAuthHandler:
    """Records the session the handler writes, and nothing else."""

    def __init__(self):
        self.ids = []

    def set(self, admin_id):
        self.ids.append(admin_id)


class FakeService:
    def __init__(self):
        self.auth_handler = FakeAuthHandler()


class FakeAdminRow:
    """The admin row the session hands back for the known username."""

    username = ADMIN_USER

    def __init__(self, admin_id=1, enabled=True):
        self.id = admin_id
        self.authentication = "hashed-password"
        self.enabled = enabled


class FakeQuery:
    """Ignores the filter: every case names the same admin row."""

    def __init__(self, row):
        self.row = row

    def filter(self, *criteria):
        return self

    def first(self):
        return self.row


class FakeSession:
    def __init__(self, row):
        self.row = row

    def query(self, entity):
        if entity is not handlers_main.Admin:
            raise AssertionError("handler looked up %r, not the admin row"
                                 % (entity,))
        return FakeQuery(self.row)


class Harness(LoginHandler):
    """LoginHandler.post with its request plumbing replaced.

    The method body runs untouched; only the parts that would touch a request,
    a session or the response are recorded here.
    """

    def __init__(self, row, arguments):
        self.sql_session = FakeSession(row)
        self.service = FakeService()
        self.request = FakeRequest()
        self.arguments = dict(arguments)
        self.redirected = []

    def get_argument(self, name, default=None):
        return self.arguments.get(name, default)

    def redirect(self, target, permanent=False, status=None):
        self.redirected.append(target)

    def set_header(self, name, value):
        self.headers = getattr(self, "headers", {})
        self.headers[name] = value

    def url(self, *parts, **arguments):
        path = "/" + "/".join(str(part) for part in parts)
        if not arguments:
            return path
        return path + "?" + "&".join(
            "%s=%s" % (key, value) for key, value in arguments.items())


def login_error_of(target):
    """Return the login_error the redirect target carries, or None."""
    values = parse_qs(urlsplit(target).query).get("login_error")
    return values[0] if values else None


class LockoutTest(unittest.TestCase):
    """The failed-login counter the handler already writes has to be read."""

    def setUp(self):
        self.clock = ManualClock()
        self.captcha = make_captcha(self.clock)
        self.install(self.captcha)
        self.addCleanup(setattr, handlers_base.BaseHandler, "_aws_captcha", None)
        self.addCleanup(setattr, handlers_main, "validate_password",
                        ORIGINAL_VALIDATE_PASSWORD)
        # One known password is accepted, so a refusal can never be the password
        # check's doing; every other password fails as an ordinary wrong one.
        handlers_main.validate_password = (
            lambda authentication, password, username:
                password == RIGHT_PASSWORD)

    def install(self, subject):
        """Install subject where BaseHandler.captcha reads it.

        The property is read-only on the handler (`base.py` caches the instance
        on the class), so the class attribute is what the case sets.
        """
        handlers_base.BaseHandler._aws_captcha = subject

    def record_failures(self, times, subject=None):
        for _ in range(times):
            (subject or self.captcha).record_failure(ADMIN_USER, REMOTE_IP)

    def post(self, password, username=ADMIN_USER, row=None):
        harness = Harness(row or FakeAdminRow(),
                          {"username": username, "password": password})
        harness.post()
        return harness

    def test_five_failures_refuse_the_correct_password(self):
        # The register witness: the fifth wrong password must close the door on
        # the sixth attempt even though it carries the right one.
        self.record_failures(BAN_THRESHOLD)

        harness = self.post(RIGHT_PASSWORD)

        self.assertEqual(harness.service.auth_handler.ids, [],
                         "a locked-out account was given a session")
        self.assertEqual(login_error_of(harness.redirected[0]), "locked_out")
        # The refusal is not a failure: the count must stay where it was.
        self.assertEqual(
            self.captcha.counters.count(ADMIN_USER, REMOTE_IP), BAN_THRESHOLD)

    def test_four_failures_still_let_the_right_password_in(self):
        # The threshold is where it says it is: one short of it is an ordinary
        # mistype, and the success has to clear the count as before.
        self.record_failures(BAN_THRESHOLD - 1)

        harness = self.post(RIGHT_PASSWORD)

        self.assertEqual(harness.service.auth_handler.ids, [1],
                         "the right password was refused below the threshold")
        self.assertEqual(
            self.captcha.counters.count(ADMIN_USER, REMOTE_IP), 0,
            "a successful login did not clear the failure count")

    def test_a_refused_attempt_does_not_slide_the_window(self):
        # WHY: recording the refusal would restart the window on every attempt,
        # so an attacker who keeps trying would never serve it out. The retry
        # time is read after the clock moved, so a recorded failure would show
        # up both as a bigger count and as a fresh full window.
        self.record_failures(BAN_THRESHOLD)
        self.clock.advance(60)
        before = self.captcha.counters.retry_after(ADMIN_USER, REMOTE_IP)

        harness = self.post(WRONG_PASSWORD)

        self.assertEqual(login_error_of(harness.redirected[0]), "locked_out")
        self.assertEqual(
            self.captcha.counters.count(ADMIN_USER, REMOTE_IP), BAN_THRESHOLD,
            "the refused attempt was counted, sliding the lockout window")
        self.assertEqual(
            self.captcha.counters.retry_after(ADMIN_USER, REMOTE_IP), before,
            "the refused attempt restarted the retry window")

    def test_the_refusal_comes_before_the_captcha_provider(self):
        # With the captcha on, a locked-out attempt must not reach the provider:
        # the lockout is the reason for the refusal, and a provider outage would
        # otherwise be reported as the obstacle instead.
        seen = []

        subject = make_captcha(
            self.clock, enabled=True,
            verify=lambda *arguments: seen.append(arguments) or True)
        self.install(subject)
        self.record_failures(BAN_THRESHOLD, subject=subject)

        harness = self.post(WRONG_PASSWORD)

        self.assertEqual(seen, [], "the captcha provider was asked anyway")
        self.assertEqual(login_error_of(harness.redirected[0]), "locked_out")
        self.assertEqual(harness.service.auth_handler.ids, [])

    def test_five_wrong_passwords_refuse_the_sixth_correct_one(self):
        # The R2 scenario at the threshold: a correct login must no longer
        # follow a run of failures once the run reaches five.
        for attempt in range(BAN_THRESHOLD):
            harness = self.post(WRONG_PASSWORD)
            self.assertEqual(harness.service.auth_handler.ids, [],
                             "wrong password %d opened a session" % attempt)

        self.assertEqual(
            self.captcha.counters.count(ADMIN_USER, REMOTE_IP), BAN_THRESHOLD)

        harness = self.post(RIGHT_PASSWORD)

        self.assertEqual(harness.service.auth_handler.ids, [],
                         "the sixth attempt was let in after five failures")
        self.assertEqual(login_error_of(harness.redirected[0]), "locked_out")


class Attributes:
    """A bag of attributes for the names a template reads off an object."""

    def __init__(self, **attributes):
        self.__dict__.update(attributes)


def render_login(login_error: str) -> str:
    """Render the classic admin login page with one login_error value.

    The admin page is a standalone template with its own root, so it needs its
    own environment; the context is the smallest set the unauthenticated branch
    reads.
    """
    environment = jinja2.Environment(
        trim_blocks=True, lstrip_blocks=True, autoescape=True,
        undefined=jinja2.StrictUndefined,
        loader=jinja2.FileSystemLoader(ADMIN_TEMPLATES))
    return environment.get_template("login.html").render(
        url=lambda *_args, **_kwargs: "/static/x",
        handler=Attributes(
            get_argument=lambda name, default="":
                login_error if name == "login_error" else default),
        xsrf_form_html="",
        captcha_widget="")


class LockoutMessageTest(unittest.TestCase):
    """The page a refused client lands on has to say what happened."""

    def test_the_lockout_is_explained(self):
        page = render_login("locked_out")

        self.assertIn(
            "Too many failed attempts. Try again in a few minutes.", page)

    def test_the_existing_refusals_keep_their_own_messages(self):
        cases = {
            "captcha_failed":
                "The challenge could not be verified. Please try again.",
            "captcha_unavailable":
                "The challenge service is unreachable. Please try again in a "
                "moment.",
            "true": "Failed to log in.",
        }
        for reason, message in cases.items():
            with self.subTest(login_error=reason):
                page = render_login(reason)

                self.assertIn(message, page)
                self.assertNotIn("Too many failed attempts.", page)


if __name__ == "__main__":
    unittest.main(verbosity=2)
