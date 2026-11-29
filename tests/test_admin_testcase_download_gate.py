#!/usr/bin/env python3
# tests/test_admin_testcase_download_gate.py — the testcase archive is gated on
# the testcase read key, not on a session (WS-184).
#
# WHY this suite exists: DownloadTestcasesHandler used to require only
# AUTHENTICATED, so any signed-in admin could pull a zip holding every hidden
# input and expected output of a task — including operators whose key set holds
# nothing but task:list. Both methods now demand testcase:read, the same key the
# panel gates the testcase input/output fields on, and the task page hides the
# download link from callers who lack it. This suite is the witness: a caller
# holding task:list alone must be refused with 403 on GET and POST, while a
# caller holding testcase:read must reach the handler body.
#
# It drives the REAL require_permission decorator and the REAL handler methods,
# both loaded from the tree, so the decorators under test are the ones the admin
# server serves. Only what those modules import is supplied: sqlalchemy, the
# cms.db entities and cms.server are not installed in the checkout `make test`
# runs in, and tornado is not either — its `authenticated` wrapper is stubbed
# because every caller here is already signed in, which is the only case that
# wrapper decides. The effective-permission resolver is fed the set each case
# names, because what is under test is which key the handler demands, not how a
# group's grants resolve; that resolution has its own suites.
#
# Usage: python3 tests/test_admin_testcase_download_gate.py

import importlib.util
import io
import os
import sys
import types
import unittest
import zipfile

LIB_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(LIB_DIR)
SRC_ROOT = os.path.join(REPO_ROOT, "src")
HANDLERS_DIR = os.path.join(SRC_ROOT, "cms", "server", "admin", "handlers")
TASK_TEMPLATE = os.path.join(
    SRC_ROOT, "cms", "server", "admin", "templates", "task.html")

READ_KEY = "testcase:read"
LIST_KEY = "task:list"


class HTTPError(Exception):
    """Mirror of tornado.web.HTTPError, carrying the status the gate raised."""

    def __init__(self, status_code, log_message=None, *args, **kwargs):
        super().__init__(log_message or "HTTP %d" % status_code)
        self.status_code = status_code
        self.log_message = log_message


def register(name, is_package=False, **attributes):
    """Install a placeholder module under name and return it.

    A registered name short-circuits the import system, so the cms package
    initializers never run and only the modules named here are placeholders.
    """
    module = types.ModuleType(name)
    if is_package:
        module.__path__ = [os.path.join(SRC_ROOT, *name.split("."))]
    for attribute, value in attributes.items():
        setattr(module, attribute, value)
    sys.modules[name] = module
    return module


def load_by_path(name, path):
    """Load a module from its own file, under the dotted name its imports expect."""
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


def install_surface():
    """Supply every non-stdlib import base.py and dataset.py perform."""
    # tornado.web.authenticated only decides whether a caller is signed in. Every
    # case here signs one in, so the passthrough keeps the module loadable where
    # tornado is absent without touching the branch under test.
    tornado = register("tornado", is_package=True)
    tornado.web = register(
        "tornado.web",
        HTTPError=HTTPError,
        authenticated=lambda method: method)

    sqlalchemy = register("sqlalchemy", is_package=True)
    sqlalchemy.exc = register("sqlalchemy.exc", IntegrityError=Exception)
    sqlalchemy.orm = register(
        "sqlalchemy.orm", Query=object, subqueryload=lambda *args: None)

    cms = register(
        "cms", is_package=True, __version__="test",
        config=types.SimpleNamespace())
    # A distinct class per entity, so the stand-in a handler asks safe_get_item
    # for identifies the row it gets back.
    entities = {
        name: type(name, (), {})
        for name in (
            "Admin", "Base", "Contest", "Dataset", "Manager", "Message",
            "Participation", "Question", "Session", "Submission",
            "SubmissionResult", "Task", "Team", "Testcase", "User", "UserTest")
    }
    database = register("cms.db", is_package=True, **entities)
    setattr(cms, "db", database)
    setattr(database, "session", register("cms.db.session", Session=object, AdminSecuritySessionGen=object))
    setattr(database, "permissions", register(
        "cms.db.permissions",
        AdminGroup=object, AdminPermissionOverride=object, Group=object,
        GroupPermission=object, Permission=object))

    grading = register("cms.grading", is_package=True)
    setattr(grading, "scoretypes", register(
        "cms.grading.scoretypes", get_score_type_class=lambda *args: None))
    setattr(grading, "tasktypes", register(
        "cms.grading.tasktypes", get_task_type_class=lambda *args: None))
    setattr(grading, "scoring", register(
        "cms.grading.scoring", compute_changes_for_dataset=lambda *a: []))
    setattr(cms, "grading", grading)

    server = register(
        "cms.server", is_package=True,
        CommonRequestHandler=object, FileHandlerMixin=object)
    setattr(cms, "server", server)
    setattr(server, "captcha", register(
        "cms.server.captcha", Captcha=type("Captcha", (), {})))
    setattr(server, "login_exemption", register(
        "cms.server.login_exemption", is_login_exempt=lambda *args: False))
    setattr(server, "login_lockout_ledger", register(
        "cms.server.login_lockout_ledger",
        record_login_lockout=lambda *args: None))
    setattr(server, "credits", register(
        "cms.server.credits", load_credits=lambda *a: {}))
    # The handlers package initializer pulls in AdminWebServer; the two modules
    # under test are loaded by path below, so the packages stay empty.
    admin = register("cms.server.admin", is_package=True)
    setattr(server, "admin", admin)
    setattr(admin, "handlers", register("cms.server.admin.handlers", is_package=True))

    cmscommon = register("cmscommon", is_package=True)
    setattr(cmscommon, "crypto", register(
        "cmscommon.crypto", hash_password=lambda *args: "",
        parse_authentication=lambda *args: None))
    setattr(cmscommon, "datetime", register(
        "cmscommon.datetime", make_datetime=lambda *args: None,
        make_timestamp=lambda *args: 0.0))
    setattr(cmscommon, "importers", register(
        "cmscommon.importers",
        import_testcases_from_zipfile=lambda *args: ("", "")))


install_surface()

# The real modules under test, loaded from their own source.
handlers_base = load_by_path(
    "cms.server.admin.handlers.base",
    os.path.join(HANDLERS_DIR, "base.py"))
dataset_handlers = load_by_path(
    "cms.server.admin.handlers.dataset",
    os.path.join(HANDLERS_DIR, "dataset.py"))

DownloadTestcasesHandler = dataset_handlers.DownloadTestcasesHandler


class FakeAdmin:
    """An admin whose request handler resolved the effective keys a case names."""

    def __init__(self, admin_id, effective):
        self.id = admin_id
        self.effective_permissions = frozenset(effective)


class FakeFileCacher:
    """Serves one input/output pair per digest recorded on the testcase."""

    def __init__(self):
        self.reads = []

    def get_file_to_fobj(self, digest, fout):
        self.reads.append(digest)
        fout.write(b"content of " + digest.encode())


class FakeTask:
    contests = []


class FakeTestcase:
    def __init__(self, codename, input_digest, output_digest):
        self.codename = codename
        self.input = input_digest
        self.output = output_digest


class FakeDataset:
    def __init__(self, testcases):
        self.task = FakeTask()
        self.testcases = testcases


class FakeService:
    def __init__(self):
        self.file_cacher = FakeFileCacher()


class Harness(DownloadTestcasesHandler):
    """DownloadTestcasesHandler with its request plumbing replaced.

    The body runs untouched; only the parts that would touch a request or the
    database (safe_get_item, render, write) are recorded here.
    """

    def __init__(self, admin, dataset):
        self.current_user = admin
        self.sql_session = None
        self.service = FakeService()
        self.items = {dataset_handlers.Dataset: dataset}
        self.rendered = []
        self.written = []
        self.headers = {}
        self.arguments = {}

    def safe_get_item(self, cls, key, *args, **kwargs):
        return self.items[cls]

    def render_params(self):
        return {}

    def render(self, template, **kwargs):
        self.rendered.append((template, kwargs))

    def set_header(self, name, value):
        self.headers[name] = value

    def write(self, chunk):
        self.written.append(chunk)

    def get_argument(self, name, default=None):
        return self.arguments.get(name, default)

    def url(self, *parts):
        return "/" + "/".join(str(part) for part in parts)


def drive(method, admin, testcases=None):
    """Call one handler method and return (handler, raised exception or None)."""
    # The gate resolves the caller's effective set from the database; the cases
    # feed it directly so the key the handler demands is the only variable.
    handlers_base.get_effective_permissions = (
        lambda admin_id, sql_session: admin.effective_permissions)
    dataset = FakeDataset(testcases if testcases is not None else {})
    harness = Harness(admin, dataset)
    raised = None
    try:
        getattr(harness, method)("42")
    except HTTPError as error:
        raised = error
    return harness, raised


class TestTestcaseDownloadGate(unittest.TestCase):
    """A task:list-only caller must not reach the archive; testcase:read may."""

    def test_get_refuses_ranking_operator(self):
        _, raised = drive("get", FakeAdmin(7, {LIST_KEY}))
        self.assertIsNotNone(raised, "GET reached the handler without testcase:read")
        self.assertEqual(raised.status_code, 403)

    def test_post_refuses_ranking_operator(self):
        _, raised = drive("post", FakeAdmin(7, {LIST_KEY}))
        self.assertIsNotNone(raised, "POST reached the handler without testcase:read")
        self.assertEqual(raised.status_code, 403)

    def test_get_reaches_handler_with_read_key(self):
        harness, raised = drive("get", FakeAdmin(8, {LIST_KEY, READ_KEY}))
        self.assertIsNone(raised, "GET was refused to a caller holding testcase:read")
        self.assertEqual(
            [template for template, _ in harness.rendered],
            ["download_testcases.html"])

    def test_post_reaches_handler_with_read_key(self):
        testcases = {"001": FakeTestcase("001", "input-digest", "output-digest")}
        harness, raised = drive(
            "post", FakeAdmin(8, {LIST_KEY, READ_KEY}), testcases)
        self.assertIsNone(raised, "POST was refused to a caller holding testcase:read")

        # Reaching the body is not enough: the archive it builds is the payload.
        self.assertEqual(len(harness.written), 1)
        with zipfile.ZipFile(io.BytesIO(harness.written[0])) as archive:
            names = sorted(archive.namelist())
            self.assertEqual(names, ["input.001", "output.001"])
            self.assertEqual(archive.read("input.001"), b"content of input-digest")
            self.assertEqual(archive.read("output.001"), b"content of output-digest")

    def test_all_all_reaches_handler(self):
        """The wildcard is the other way in; it must keep working."""
        harness, raised = drive("get", FakeAdmin(9, {"all:all"}))
        self.assertIsNone(raised, "all:all was refused the testcase archive")


class TestTaskPageDownloadLink(unittest.TestCase):
    """The task page must not offer a link the caller cannot use."""

    def setUp(self):
        with open(TASK_TEMPLATE, encoding="utf-8") as template:
            self.lines = template.read().splitlines()

    def block_around(self, marker):
        """Return (guard key, body lines) of the template guard holding marker."""
        index = next(
            (i for i, line in enumerate(self.lines) if marker in line), None)
        self.assertIsNotNone(index, "%r is missing from task.html" % marker)
        guard = next(
            (i for i in range(index, -1, -1)
             if self.lines[i].lstrip().startswith("{% if ")), None)
        self.assertIsNotNone(guard, "%r is not inside a permission guard" % marker)
        close = next(
            (i for i in range(index, len(self.lines))
             if self.lines[i].strip() == "{% endif %}"), None)
        self.assertIsNotNone(close, "%r has no closing endif" % marker)
        return self.lines[guard], self.lines[guard + 1:close]

    def test_download_link_is_gated_on_testcase_read(self):
        guard, body = self.block_around("Download all testcases")
        self.assertIn(
            "admin.has_permission('%s')" % READ_KEY, guard,
            "the download link is not gated on testcase:read: %s" % guard)
        self.assertEqual(len(body), 1, "unexpected lines inside the download guard")

    def test_add_links_stay_on_task_list(self):
        for marker in ("Add a testcase", "Add multiple testcases"):
            guard, body = self.block_around(marker)
            self.assertIn(
                "admin.has_permission('%s')" % LIST_KEY, guard,
                "%r is not gated on task:list: %s" % (marker, guard))
            self.assertFalse(
                any("Download all testcases" in line for line in body),
                "%r shares the guard with the download link" % marker)


if __name__ == "__main__":
    unittest.main(verbosity=2)
