#!/usr/bin/env python3
# tests/test_filecacher_digest_paths.py — a digest must name a file, not a path.
#
# Every method that joins a caller-supplied digest onto a storage directory is
# pinned here: FSBackend.get_file/create_file/commit_file/describe/get_size/
# delete, and FileCacher._load/drop. Malformed shapes ('../outside',
# 'a/../../outside', an absolute path, empty, uppercase) are refused with
# ValueError before open/rename/unlink/stat, a missing valid digest still
# raises KeyError, a valid SHA-1/SHA-256 digest still round trips, and the
# tombstone stays a no-op in FileCacher.delete/drop.
#
# The module imports gevent and the sqlalchemy-backed cms.db, which this
# checkout does not install, so the suite supplies those import surfaces as
# placeholders — the technique tests/test_contest_xsrf_authorization.py uses.
# The real FileCacher/FSBackend methods are what run; nothing here touches the
# database.
#
# The last class covers the integrity scan: FSBackend.list() must not report
# the '.tmp.' files create_file() stages, and check_backend_integrity() must
# report a remaining non-digest name and keep scanning instead of letting the
# validator's ValueError escape. Such a name is never passed to delete(),
# even with delete=True, so it stays in place.
#
# Usage: python3 tests/test_filecacher_digest_paths.py

import contextlib
import importlib.util
import os
import sys
import tempfile
import types
import unittest

LIB_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(LIB_DIR)
SRC_ROOT = os.path.join(REPO_ROOT, "src")

SHA1_DIGEST = "0123456789abcdef0123456789abcdef01234567"
SHA256_DIGEST = ("0123456789abcdef0123456789abcdef"
                 "0123456789abcdef0123456789abcdef")


class _Stub:
    pass


class _Digest:
    TOMBSTONE = "x"


class _Digester:
    """Stand-in for cmscommon.digest.Digester (only put_file uses it)."""

    def update(self, data):
        pass

    def digest(self):
        return SHA1_DIGEST


def install_surface():
    """Supply every non-stdlib import cms.db.filecacher performs."""

    def module(name, path=None, **attributes):
        module_object = types.ModuleType(name)
        if path is not None:
            module_object.__path__ = [path]
        for key, value in attributes.items():
            setattr(module_object, key, value)
        sys.modules[name] = module_object
        return module_object

    gevent = module("gevent", sleep=lambda *args, **kwargs: None)
    gevent.subprocess = __import__("subprocess")

    sqlalchemy = module("sqlalchemy")
    sqlalchemy.exc = module("sqlalchemy.exc", IntegrityError=type(
        "IntegrityError", (Exception,), {}))

    module("cms", os.path.join(SRC_ROOT, "cms"),
           config=types.SimpleNamespace(
               global_=types.SimpleNamespace(
                   cache_dir=tempfile.gettempdir(),
                   temp_dir=tempfile.gettempdir())),
           mkdir=lambda *args, **kwargs: True,
           rmtree=lambda *args, **kwargs: None)
    module("cms.db", os.path.join(SRC_ROOT, "cms", "db"),
           SessionGen=_Stub, Digest=_Digest, FSObject=_Stub,
           LargeObject=_Stub)
    module("cms.db.session", Session=_Stub)
    module("cmscommon", os.path.join(SRC_ROOT, "cmscommon"))
    module("cmscommon.digest", Digester=_Digester)


install_surface()

_SPEC = importlib.util.spec_from_file_location(
    "cms.db.filecacher",
    os.path.join(SRC_ROOT, "cms", "db", "filecacher.py"))
filecacher_module = importlib.util.module_from_spec(_SPEC)
sys.modules[_SPEC.name] = filecacher_module
_SPEC.loader.exec_module(filecacher_module)

FSBackend = filecacher_module.FSBackend
FileCacher = filecacher_module.FileCacher
TombstoneError = filecacher_module.TombstoneError
TOMBSTONE = _Digest.TOMBSTONE


@contextlib.contextmanager
def forbid_calls(target, names):
    """Make the named functions on target fail loudly if they are called.

    A guard that raises after open/rename/unlink/stat has already run cannot
    prove the operation was refused before it. Replacing the function for the
    duration of the call turns any attempt into the failure the test reports.
    """
    sentinel = object()
    originals = {}

    def refuse(name):
        def _refuse(*args, **kwargs):
            raise AssertionError(
                "%s() was called with a refused digest: %r" % (name, args))
        return _refuse

    try:
        for name in names:
            originals[name] = target.__dict__.get(name, sentinel)
            setattr(target, name, refuse(name))
        yield
    finally:
        for name, original in originals.items():
            if original is sentinel:
                delattr(target, name)
            else:
                setattr(target, name, original)


class DigestPathTestCase(unittest.TestCase):
    """A storage directory, a sibling file outside it, and helpers."""

    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp_dir.cleanup)
        self.storage = os.path.join(self.temp_dir.name, "storage")
        self.backend = FSBackend(self.storage)
        # A real subdirectory makes 'a/../../outside' resolvable: a filesystem
        # cannot walk '..' through a directory that does not exist, so without
        # it the traversal case would fail for the wrong reason.
        os.makedirs(os.path.join(self.storage, "a"))
        # A file just outside the storage directory: '../outside' resolves to
        # it from inside storage/.
        self.outside = os.path.join(self.temp_dir.name, "outside")
        with open(self.outside, "wb") as fobj:
            fobj.write(b"outside-secret")

    def plant(self, name):
        path = os.path.join(self.temp_dir.name, name)
        with open(path, "wb") as fobj:
            fobj.write(b"planted")
        return path

    def temp_fobj(self, prefix="pending"):
        fobj = tempfile.NamedTemporaryFile("wb", delete=False,
                                           dir=self.temp_dir.name,
                                           prefix=prefix)
        fobj.write(b"pending")
        fobj.flush()
        return fobj

    def store(self, digest=SHA1_DIGEST, payload=b"payload"):
        fobj = self.backend.create_file(digest)
        fobj.write(payload)
        self.assertTrue(self.backend.commit_file(fobj, digest))

    def invalid_shapes(self, absolute):
        """The non-digest shapes, with a caller-safe absolute path."""
        return (
            ("parent traversal", "../outside"),
            ("hidden traversal", "a/../../outside"),
            ("absolute path", absolute),
            ("empty digest", ""),
            ("uppercase digest", SHA1_DIGEST.upper()),
        )


class TestFileCacherDigestPaths(DigestPathTestCase):
    # --- the behaviour that must survive ------------------------------------

    def test_a_valid_sha1_digest_round_trips(self):
        fobj = self.backend.create_file(SHA1_DIGEST)
        self.assertIsNotNone(fobj)
        fobj.write(b"payload")
        self.assertTrue(self.backend.commit_file(fobj, SHA1_DIGEST))
        with self.backend.get_file(SHA1_DIGEST) as src:
            self.assertEqual(src.read(), b"payload")
        self.assertEqual(self.backend.get_size(SHA1_DIGEST), len(b"payload"))
        self.backend.delete(SHA1_DIGEST)
        with self.assertRaises(KeyError):
            self.backend.get_file(SHA1_DIGEST)

    def test_a_valid_sha256_digest_is_accepted(self):
        fobj = self.backend.create_file(SHA256_DIGEST)
        fobj.write(b"sha256-payload")
        self.assertTrue(self.backend.commit_file(fobj, SHA256_DIGEST))
        with self.backend.get_file(SHA256_DIGEST) as src:
            self.assertEqual(src.read(), b"sha256-payload")

    def test_create_file_still_reports_an_existing_file(self):
        fobj = self.backend.create_file(SHA1_DIGEST)
        fobj.write(b"payload")
        self.assertTrue(self.backend.commit_file(fobj, SHA1_DIGEST))
        self.assertIsNone(self.backend.create_file(SHA1_DIGEST))

    def test_a_missing_valid_digest_still_raises_keyerror(self):
        with self.assertRaises(KeyError):
            self.backend.get_file("f" * 40)

    # --- the defect: a digest that is a path --------------------------------

    def test_get_file_refuses_parent_traversal_before_open(self):
        with forbid_calls(filecacher_module, ("open",)):
            with self.assertRaises(ValueError) as raised:
                self.backend.get_file("../outside")
        self.assertIn("digest", str(raised.exception).lower())
        self.assertTrue(os.path.exists(self.outside))

    def test_get_file_refuses_a_hidden_traversal(self):
        with forbid_calls(filecacher_module, ("open",)):
            with self.assertRaises(ValueError):
                self.backend.get_file("a/../../outside")

    def test_get_file_refuses_an_absolute_digest(self):
        with forbid_calls(filecacher_module, ("open",)):
            with self.assertRaises(ValueError):
                self.backend.get_file("/etc/passwd")

    def test_get_file_refuses_an_empty_digest(self):
        with forbid_calls(filecacher_module, ("open",)):
            with self.assertRaises(ValueError):
                self.backend.get_file("")

    def test_get_file_refuses_an_uppercase_digest(self):
        with forbid_calls(filecacher_module, ("open",)):
            with self.assertRaises(ValueError):
                self.backend.get_file(SHA1_DIGEST.upper())

    def test_create_file_refuses_parent_traversal(self):
        target = os.path.join(self.temp_dir.name, "ws53-written.txt")
        self.assertFalse(os.path.exists(target))
        with self.assertRaises(ValueError):
            self.backend.create_file("../ws53-written.txt")
        self.assertFalse(os.path.exists(target),
                         "create_file() wrote outside the storage directory")

    def test_create_file_refuses_a_hidden_traversal(self):
        with self.assertRaises(ValueError):
            self.backend.create_file("a/../../outside")

    def test_create_file_refuses_an_absolute_digest(self):
        with self.assertRaises(ValueError):
            self.backend.create_file("/etc/passwd")

    def test_create_file_refuses_an_empty_digest(self):
        with self.assertRaises(ValueError):
            self.backend.create_file("")

    def test_delete_refuses_parent_traversal_before_unlink(self):
        with self.assertRaises(ValueError):
            self.backend.delete("../outside")
        self.assertTrue(os.path.exists(self.outside),
                        "delete() unlinked a file outside the storage directory")

    def test_delete_refuses_a_stored_absolute_path(self):
        planted = self.plant("ws53-delete-me")
        with self.assertRaises(ValueError):
            self.backend.delete(planted)
        self.assertTrue(os.path.exists(planted),
                        "delete() unlinked the absolute path it was given")

    def test_delete_refuses_an_empty_digest(self):
        with self.assertRaises(ValueError):
            self.backend.delete("")


class TestFSBackendSiblingDigestPaths(DigestPathTestCase):
    """commit_file, describe and get_size joined the digest too."""

    def test_commit_file_refuses_non_digests_before_rename_or_unlink(self):
        planted = self.plant("ws53-commit-target")
        for label, digest in self.invalid_shapes(planted):
            with self.subTest(shape=label):
                fobj = self.temp_fobj()
                with forbid_calls(filecacher_module.os, ("rename", "unlink")):
                    with self.assertRaises(ValueError):
                        self.backend.commit_file(fobj, digest)
                self.assertTrue(os.path.exists(fobj.name),
                                "commit_file() renamed or unlinked its temp file")
                fobj.close()
        self.assertTrue(os.path.exists(self.outside))
        self.assertTrue(os.path.exists(planted))

    def test_describe_refuses_non_digests_before_stat(self):
        for label, digest in self.invalid_shapes("/etc/passwd"):
            with self.subTest(shape=label):
                with forbid_calls(filecacher_module.os, ("stat",)):
                    with self.assertRaises(ValueError):
                        self.backend.describe(digest)

    def test_get_size_refuses_non_digests_before_stat(self):
        for label, digest in self.invalid_shapes("/etc/passwd"):
            with self.subTest(shape=label):
                with forbid_calls(filecacher_module.os, ("stat",)):
                    with self.assertRaises(ValueError):
                        self.backend.get_size(digest)

    def test_commit_file_still_commits_a_valid_digest(self):
        fobj = self.temp_fobj()
        self.assertTrue(self.backend.commit_file(fobj, SHA1_DIGEST))
        with self.backend.get_file(SHA1_DIGEST) as src:
            self.assertEqual(src.read(), b"pending")

    def test_describe_still_describes_a_valid_digest(self):
        self.store()
        self.assertEqual(self.backend.describe(SHA1_DIGEST), "")

    def test_get_size_still_reports_a_valid_digest(self):
        self.store(payload=b"twelve-bytes")
        self.assertEqual(self.backend.get_size(SHA1_DIGEST),
                         len(b"twelve-bytes"))

    def test_describe_raises_keyerror_for_a_missing_valid_digest(self):
        with self.assertRaises(KeyError):
            self.backend.describe("f" * 40)

    def test_get_size_raises_keyerror_for_a_missing_valid_digest(self):
        with self.assertRaises(KeyError):
            self.backend.get_size("f" * 40)


class TestFileCacherCacheDigestPaths(DigestPathTestCase):
    """_load and drop joined the digest onto the local cache directory."""

    def setUp(self):
        super().setUp()
        globals_ = filecacher_module.config.global_
        self.addCleanup(setattr, globals_, "temp_dir", globals_.temp_dir)
        self.addCleanup(setattr, globals_, "cache_dir", globals_.cache_dir)
        globals_.temp_dir = self.temp_dir.name
        globals_.cache_dir = self.temp_dir.name
        self.cacher = FileCacher(path=self.storage)
        os.makedirs(os.path.join(self.cacher.file_dir, "a"), exist_ok=True)

    def cache_file_path(self, name):
        return os.path.join(self.cacher.file_dir, name)

    def test_load_refuses_non_digests_before_open(self):
        for label, digest in self.invalid_shapes("/etc/passwd"):
            with self.subTest(shape=label):
                with forbid_calls(filecacher_module, ("open",)):
                    with self.assertRaises(ValueError):
                        self.cacher._load(digest, False)

    def test_cache_file_refuses_a_non_digest(self):
        with forbid_calls(filecacher_module, ("open",)):
            with self.assertRaises(ValueError):
                self.cacher.cache_file("../outside")

    def test_get_file_refuses_a_non_digest(self):
        with forbid_calls(filecacher_module, ("open",)):
            with self.assertRaises(ValueError):
                self.cacher.get_file("../outside")

    def test_drop_refuses_non_digests_before_unlink(self):
        # The absolute shape is a planted file: a red run must not be able to
        # unlink a system file through the very defect under test.
        planted = self.plant("ws53-drop-target")
        for label, digest in self.invalid_shapes(planted):
            with self.subTest(shape=label):
                with forbid_calls(filecacher_module.os, ("unlink",)):
                    with self.assertRaises(ValueError):
                        self.cacher.drop(digest)
        self.assertTrue(os.path.exists(self.outside))
        self.assertTrue(os.path.exists(planted))

    def test_load_still_returns_a_valid_cached_digest(self):
        with open(self.cache_file_path(SHA1_DIGEST), "wb") as fobj:
            fobj.write(b"cached-payload")
        with self.cacher._load(SHA1_DIGEST, False) as src:
            self.assertEqual(src.read(), b"cached-payload")

    def test_load_still_raises_keyerror_for_a_missing_valid_digest(self):
        with self.assertRaises(KeyError):
            self.cacher._load("f" * 40, False)

    def test_drop_still_removes_a_valid_cached_digest(self):
        path = self.cache_file_path(SHA1_DIGEST)
        with open(path, "wb") as fobj:
            fobj.write(b"cached-payload")
        self.cacher.drop(SHA1_DIGEST)
        self.assertFalse(os.path.exists(path))

    def test_drop_of_a_missing_valid_digest_is_a_no_op(self):
        self.cacher.drop("f" * 40)

    def test_tombstone_is_not_validated_as_a_digest(self):
        path = self.cache_file_path(TOMBSTONE)
        with open(path, "wb") as fobj:
            fobj.write(b"tombstone-placeholder")
        self.cacher.drop(TOMBSTONE)
        self.cacher.delete(TOMBSTONE)
        self.assertTrue(os.path.exists(path),
                        "the tombstone must stay a no-op, not unlink a file")
        with self.assertRaises(TombstoneError):
            self.cacher.cache_file(TOMBSTONE)
        with self.assertRaises(TombstoneError):
            self.cacher.get_file(TOMBSTONE)


class TestBackendIntegrityScan(unittest.TestCase):
    """check_backend_integrity must survive a non-digest store entry.

    FSBackend.list() reports the names found in the storage directory, and
    create_file() stages a file under a '.tmp.' prefix until commit_file()
    renames it to the digest. The scan validates every name it reads, so one
    staging name — or one stray name that is not a digest — used to raise the
    validator's ValueError out of the scan and stop it before the remaining
    files were checked.
    """

    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp_dir.cleanup)
        globals_ = filecacher_module.config.global_
        self.addCleanup(setattr, globals_, "temp_dir", globals_.temp_dir)
        self.addCleanup(setattr, globals_, "cache_dir", globals_.cache_dir)
        globals_.temp_dir = self.temp_dir.name
        globals_.cache_dir = self.temp_dir.name
        self.storage = os.path.join(self.temp_dir.name, "storage")
        self.cacher = FileCacher(path=self.storage)

    def write_store_file(self, name, payload=b"payload"):
        path = os.path.join(self.storage, name)
        with open(path, "wb") as fobj:
            fobj.write(payload)
        return path

    def store(self, digest=SHA1_DIGEST):
        fobj = self.cacher.backend.create_file(digest)
        fobj.write(b"payload")
        self.assertTrue(self.cacher.backend.commit_file(fobj, digest))

    def test_a_tmp_file_is_not_listed_and_does_not_abort_the_scan(self):
        path = self.write_store_file(".tmp.stale")
        self.assertNotIn(".tmp.stale",
                         [name for name, _ in self.cacher.backend.list()])
        self.assertNotIn(".tmp.stale",
                         [name for name, _ in self.cacher.list()])
        self.assertTrue(self.cacher.check_backend_integrity())
        self.assertTrue(os.path.exists(path),
                        "the scan removed the staging file")

    def test_an_uncommitted_create_file_is_not_listed(self):
        pending = self.cacher.backend.create_file(SHA256_DIGEST)
        self.addCleanup(pending.close)
        pending.write(b"in-flight")
        pending.flush()
        name = os.path.basename(pending.name)
        self.assertTrue(name.startswith(".tmp."))
        self.assertNotIn(name, [entry for entry, _ in self.cacher.list()])
        self.assertTrue(self.cacher.check_backend_integrity())

    def test_a_valid_file_still_verifies_clean(self):
        self.store()
        self.assertTrue(self.cacher.check_backend_integrity())
        self.assertTrue(self.cacher.check_backend_integrity(delete=True))

    def test_an_invalid_name_is_reported_and_the_scan_continues(self):
        self.write_store_file("not-a-digest")
        self.write_store_file(SHA256_DIGEST, b"named-after-another-digest")
        original_get_file = self.cacher.backend.get_file
        requested = []

        def record_get_file(digest):
            requested.append(digest)
            return original_get_file(digest)

        self.cacher.backend.get_file = record_get_file
        with self.assertLogs(filecacher_module.logger, level="ERROR") as logs:
            self.assertFalse(self.cacher.check_backend_integrity())
        self.assertIn("not-a-digest", "\n".join(logs.output))
        self.assertIn("not-a-digest", requested)
        self.assertIn(SHA256_DIGEST, requested,
                      "the scan stopped at the invalid name")

    def test_delete_does_not_remove_an_invalid_name(self):
        path = self.write_store_file("not-a-digest")

        def refuse_delete(digest):
            raise AssertionError("delete() was called for %r" % (digest,))

        self.cacher.delete = refuse_delete
        with self.assertLogs(filecacher_module.logger, level="ERROR") as logs:
            self.assertFalse(self.cacher.check_backend_integrity(delete=True))
        self.assertIn("not-a-digest", "\n".join(logs.output))
        self.assertTrue(os.path.exists(path),
                        "delete=True removed a name it cannot validate")
        self.assertIn("not-a-digest",
                      [name for name, _ in self.cacher.list()])


if __name__ == "__main__":
    unittest.main(verbosity=2)
