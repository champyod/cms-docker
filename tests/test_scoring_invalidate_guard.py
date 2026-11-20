#!/usr/bin/env python3
# tests/test_scoring_invalidate_guard.py — a full invalidation must be asked for.
#
# WHY this suite exists: ScoringService.invalidate_submission() takes five
# optional selectors, and get_submission_results() reads "no selector" as "every
# submission result in the database". A caller that passes no selector at all —
# a mistyped RPC payload, a caller that lost its id — therefore invalidated and
# re-scored every result in the database instead of failing. The guard pinned
# here refuses that call with ValueError before any session is opened, and keeps
# the existing behaviour for a call with a selector and for a call that says
# all_submissions=True explicitly.
#
# It drives the REAL ScoringService.invalidate_submission. The rpc_method
# decorator only tags the function (rpc_callable) rather than wrapping it, so
# the method is called directly; a case pins that, and is what names the change
# if a future decorator starts wrapping. Only the third-party import surface and
# the database access are supplied: proxy_surface already provides gevent, cms,
# cms.io and cmscommon plus a SessionGen stand-in, and this suite adds the
# cms.db names ScoringService and scoringoperations import, with
# get_submission_results and SessionGen replaced so no database is needed.
#
# Usage: python3 tests/test_scoring_invalidate_guard.py

import inspect
import sys
import unittest

from __lib.fatal_quit_surface import register
from __lib.proxy_surface import install_proxy_surface

LOCAL_NAMES = (
    "submission_id", "dataset_id", "participation_id", "task_id", "contest_id")

install_proxy_surface("http://user:password@ranking.example/rws/")


class _Predicate:
    """A SQLAlchemy-style filter expression: only its construction is imported.

    scoringoperations builds FILTER_DATASETS_TO_JUDGE and
    FILTER_SUBMISSION_RESULTS_TO_SCORE at import time, and those compose
    column comparisons with &, |, ~ and .is_(). Nothing here executes them; the
    Suite only needs the module to import, so every operator folds into one
    placeholder.
    """

    def __eq__(self, other): return self
    def __ne__(self, other): return self
    def __lt__(self, other): return self
    def __gt__(self, other): return self
    def __or__(self, other): return self
    def __and__(self, other): return self
    def __invert__(self): return self
    def is_(self, other): return self
    def __hash__(self): return 0


class _Table:
    """Stand-in for a cms.db entity carrying the columns scoringoperations names."""

    id = _Predicate()
    active_dataset_id = _Predicate()
    autojudge = _Predicate()


class _SubmissionResult(_Table):
    """Stand-in exposing the scored/compilation/evaluated filters."""

    @classmethod
    def filter_scored(cls): return _Predicate()

    @classmethod
    def filter_compilation_failed(cls): return _Predicate()

    @classmethod
    def filter_evaluated(cls): return _Predicate()


_database = sys.modules["cms.db"]
_database.Dataset = _Table
_database.Task = _Table
_database.SubmissionResult = _SubmissionResult
# Imported by ScoringService at module load; replaced per test with a recorder.
_database.get_submission_results = None
# cms.db is a plain module in this surface, not a package, so the submodule the
# type annotation imports has to be registered rather than resolved from disk.
register("cms.db.session", Session=object)

from cms.service import ScoringService as scoring_module  # noqa: E402
from cms.service.ScoringService import ScoringService  # noqa: E402

# rpc_method only tags the function (rpc_callable) and returns it unchanged, so
# the class attribute is the function the RPC server invokes; the test below
# pins that, and it is also what fails if a future decorator starts wrapping.
METHOD = ScoringService.invalidate_submission


class _Query:
    """One recorded call of get_submission_results, and its result."""

    def __init__(self, arguments, results):
        self.arguments = arguments
        self.results = results

    def all(self):
        return self.results


class _Session:
    """A session that records that it was opened and committed."""

    def __init__(self):
        self.commit_count = 0

    def __enter__(self):
        return self

    def __exit__(self, unused_type, unused_value, unused_traceback):
        return False

    def commit(self):
        self.commit_count += 1


class TestInvalidateSubmissionGuard(unittest.TestCase):
    """invalidate_submission() refuses an unselectored call unless told to."""

    def setUp(self):
        self.reset()

        def session_gen():
            session = _Session()
            self.sessions.append(session)
            return session

        def get_submission_results(session, contest_id, participation_id,
                                   task_id, submission_id, dataset_id):
            query = _Query({
                "contest_id": contest_id,
                "participation_id": participation_id,
                "task_id": task_id,
                "submission_id": submission_id,
                "dataset_id": dataset_id,
            }, [])
            self.queries.append(query)
            return query

        self._saved_session_gen = scoring_module.SessionGen
        self._saved_get_submission_results = \
            scoring_module.get_submission_results
        scoring_module.SessionGen = session_gen
        scoring_module.get_submission_results = get_submission_results

    def reset(self):
        """Clear the record of one call, for a case that makes several."""
        self.sessions = []
        self.queries = []
        self.enqueued = []
        self.service = object.__new__(ScoringService)
        self.service.enqueue = \
            lambda item, timestamp=None: self.enqueued.append((item, timestamp))

    def tearDown(self):
        scoring_module.SessionGen = self._saved_session_gen
        scoring_module.get_submission_results = \
            self._saved_get_submission_results

    def test_the_decorator_marks_the_method_without_wrapping_it(self):
        # rpc_method tags the function instead of wrapping it, so calling the
        # class attribute here is the code the RPC server invokes.
        method = ScoringService.__dict__["invalidate_submission"]
        self.assertTrue(getattr(method, "rpc_callable", False),
                        "rpc_method no longer marks invalidate_submission")
        self.assertFalse(hasattr(method, "__wrapped__"),
                         "the method is now wrapped; drive __wrapped__")
        self.assertIs(METHOD, method)

    def test_no_selector_at_all_is_refused(self):
        with self.assertLogs(scoring_module.logger, "INFO") as caught:
            with self.assertRaises(ValueError) as raised:
                self.service.invalidate_submission()
        message = str(raised.exception)
        self.assertIn("every", message)
        self.assertIn("submission result", message)
        self.assertIn("all_submissions=True", message)
        # The request was logged before the refusal, and the refusal came
        # before any database work: no session, no query, no enqueue.
        self.assertIn("Invalidation request received.",
                      "\n".join(caught.output))
        self.assertEqual(self.sessions, [])
        self.assertEqual(self.queries, [])
        self.assertEqual(self.enqueued, [])

    def test_explicit_false_is_refused_too(self):
        with self.assertRaises(ValueError):
            self.service.invalidate_submission(all_submissions=False)
        self.assertEqual(self.sessions, [])

    def test_all_submissions_true_reaches_the_database(self):
        self.service.invalidate_submission(all_submissions=True)
        self.assertEqual(len(self.sessions), 1)
        self.assertEqual(len(self.queries), 1)
        self.assertEqual(self.queries[0].arguments,
                         {name: None for name in LOCAL_NAMES})
        self.assertEqual(self.sessions[0].commit_count, 1)
        self.assertEqual(self.enqueued, [])

    def test_each_selector_still_reaches_the_database(self):
        for name in LOCAL_NAMES:
            with self.subTest(selector=name):
                self.reset()
                self.service.invalidate_submission(**{name: 7})
                self.assertEqual(len(self.sessions), 1)
                self.assertEqual(len(self.queries), 1)
                self.assertEqual(self.queries[0].arguments[name], 7)

    def test_a_selector_with_an_explicit_false_still_proceeds(self):
        self.service.invalidate_submission(submission_id=7, dataset_id=3,
                                           all_submissions=False)
        self.assertEqual(self.queries[0].arguments["submission_id"], 7)
        self.assertEqual(self.queries[0].arguments["dataset_id"], 3)

    def test_all_submissions_is_keyword_only(self):
        parameter = inspect.signature(METHOD).parameters["all_submissions"]
        self.assertIs(parameter.kind, inspect.Parameter.KEYWORD_ONLY)
        self.assertIs(parameter.default, False)
        # Appending it after a '*' keeps every existing positional call valid
        # while a sixth positional argument cannot silently mean "all".
        with self.assertRaises(TypeError):
            self.service.invalidate_submission(None, None, None, None, None,
                                               True)
        self.assertEqual(self.sessions, [])

    def test_docstring_names_the_guard(self):
        docstring = METHOD.__doc__ or ""
        self.assertIn("all_submissions", docstring)


if __name__ == "__main__":
    unittest.main(verbosity=2)
