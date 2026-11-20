#!/usr/bin/env python3
# tests/test_sandbox_path_traversal.py — a file name must not escape the sandbox root.
#
# WHY this suite exists: SandboxBase.relative_path() was a plain
# os.path.join(root, path), and IsolateSandbox overrode it with the same shape
# against its home directory. Both accept an absolute path ('/etc/passwd') or a
# path with '..' ('../escape', 'a/../../escape'), so a file name that comes from
# a submission or a task definition can read or write outside the sandbox — the
# path is used to create input files, to read user output and to stat/remove
# files. The guard is pinned here: a path that normalises to something outside
# the root is refused with ValueError before any file operation, while ordinary
# relative paths (including ones that use '..' but stay inside, like 'a/../b')
# keep working.
#
# The grading module imports gevent and the sqlalchemy-backed cms.db, which this
# checkout does not install, so the suite supplies those import surfaces as
# placeholders — the technique tests/test_contest_xsrf_authorization.py uses.
# The real SandboxBase.relative_path(), the real create_file() and the real
# IsolateSandbox.relative_path() override are what run.
#
# Usage: python3 tests/test_sandbox_path_traversal.py

import importlib.util
import os
import sys
import tempfile
import types
import unittest

LIB_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(LIB_DIR)
SRC_ROOT = os.path.join(REPO_ROOT, "src")


class _Stub:
    pass


def install_surface():
    """Supply every non-stdlib import cms.grading.Sandbox performs."""

    def module(name, path=None, **attributes):
        module_object = types.ModuleType(name)
        if path is not None:
            module_object.__path__ = [path]
        for key, value in attributes.items():
            setattr(module_object, key, value)
        sys.modules[name] = module_object
        return module_object

    # The sandbox only needs gevent at execution time; importing it must succeed.
    gevent = module("gevent", sleep=lambda *args, **kwargs: None)
    gevent.subprocess = __import__("subprocess")

    module("cms", os.path.join(SRC_ROOT, "cms"),
           config=types.SimpleNamespace(
               global_=types.SimpleNamespace(temp_dir=tempfile.gettempdir()),
               sandbox=types.SimpleNamespace(
                   sandbox_implementation="stupid")),
           rmtree=lambda *args, **kwargs: None)
    module("cms.db", os.path.join(SRC_ROOT, "cms", "db"))
    module("cms.db.filecacher", FileCacher=_Stub)
    module("cmscommon", os.path.join(SRC_ROOT, "cmscommon"))
    module("cmscommon.commands", pretty_print_cmdline=lambda *args, **kwargs: None)


install_surface()

_SPEC = importlib.util.spec_from_file_location(
    "cms.grading.Sandbox",
    os.path.join(SRC_ROOT, "cms", "grading", "Sandbox.py"))
sandbox_module = importlib.util.module_from_spec(_SPEC)
sys.modules[_SPEC.name] = sandbox_module
_SPEC.loader.exec_module(sandbox_module)

SandboxBase = sandbox_module.SandboxBase
StupidSandbox = sandbox_module.StupidSandbox
IsolateSandbox = sandbox_module.IsolateSandbox


class TestSandboxPathStaysInsideRoot(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp_dir.cleanup)
        self.sandbox = StupidSandbox(
            None, name="ws52", temp_dir=self.temp_dir.name)
        self.root = self.sandbox.get_root_path()

    # --- the behaviour that must survive ------------------------------------

    def test_a_relative_path_joins_under_the_root(self):
        self.assertEqual(self.sandbox.relative_path("a/b"),
                         os.path.join(self.root, "a", "b"))

    def test_a_dotdot_that_stays_inside_is_still_accepted(self):
        self.assertEqual(self.sandbox.relative_path("a/../b"),
                         os.path.join(self.root, "a/../b"))

    def test_create_file_still_writes_a_relative_path_under_the_root(self):
        with self.sandbox.create_file("plain.txt") as fobj:
            fobj.write(b"payload")
        self.assertTrue(os.path.exists(os.path.join(self.root, "plain.txt")))
        with open(os.path.join(self.root, "plain.txt"), "rb") as src:
            self.assertEqual(src.read(), b"payload")

    # --- the defect: paths that escape the root -----------------------------

    def test_parent_traversal_is_refused(self):
        with self.assertRaises(ValueError) as raised:
            self.sandbox.relative_path("../escape")
        self.assertIn("escape", str(raised.exception))

    def test_absolute_path_is_refused(self):
        with self.assertRaises(ValueError):
            self.sandbox.relative_path("/etc/passwd")

    def test_traversal_hidden_behind_a_component_is_refused(self):
        with self.assertRaises(ValueError):
            self.sandbox.relative_path("a/../../escape")

    def test_bare_parent_is_refused(self):
        with self.assertRaises(ValueError):
            self.sandbox.relative_path("..")

    def test_create_file_refuses_traversal_before_touching_the_filesystem(self):
        outside = os.path.join(os.path.dirname(self.root), "ws52-escape.txt")
        self.assertFalse(os.path.exists(outside))
        with self.assertRaises(ValueError):
            self.sandbox.create_file("../ws52-escape.txt")
        self.assertFalse(os.path.exists(outside),
                         "create_file() touched a path outside the sandbox")

    # --- the override the shipped sandbox uses ------------------------------

    def test_the_isolate_override_also_refuses_traversal(self):
        # object.__new__ skips IsolateSandbox.__init__ (it needs the isolate
        # binary); relative_path() only reads _home, which is what the real
        # constructor joins its files against.
        isolate_sandbox = object.__new__(IsolateSandbox)
        isolate_sandbox._home = self.root
        self.assertEqual(isolate_sandbox.relative_path("a/b"),
                         os.path.join(self.root, "a", "b"))
        with self.assertRaises(ValueError):
            isolate_sandbox.relative_path("../escape")


if __name__ == "__main__":
    unittest.main(verbosity=2)
