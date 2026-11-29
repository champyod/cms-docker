#!/usr/bin/env python3

# Contest Management System - http://cms-dev.github.io/
# Copyright © 2026 Champ <noreply@example.invalid>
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

"""The login refusal is a constant, so no request text can reach a response.

WHY this test exists: WS-09 alleged that attacker-controlled text was reflected back
through the login error. The claim was refuted because every refusal message is a
module-level constant and the only variable field is a number. A refutation is true only
until someone edits the sink, so this test pins the invariant that made it true: the
message objects are the constants themselves, no placeholder can appear in the text, and
no factory grows a parameter that would let a caller supply text.

Usage: python3 tests/test_login_refusal_constant.py
"""

import ast
import importlib.util
import inspect
import os
import sys
import types
import unittest


REPO_ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SRC_ROOT = os.path.join(REPO_ROOT, "src")


def _stub_packages() -> None:
    """Give the loader the package names the module imports through.

    WHY only these two are stubbed: the refusal module needs one enum member and one
    numeric window from its neighbours, and loading the whole package would drag in the
    gevent-based log stack that this test does not exercise.
    """
    cms = types.ModuleType("cms")
    cms.__path__ = [os.path.join(SRC_ROOT, "cms")]
    sys.modules["cms"] = cms
    server = types.ModuleType("cms.server")
    server.__path__ = [os.path.join(SRC_ROOT, "cms", "server")]
    sys.modules["cms.server"] = server

    counters = types.ModuleType("cms.server.login_counters")
    counters.FAILURE_WINDOW = 900  # type: ignore[attr-defined]
    sys.modules["cms.server.login_counters"] = counters

    captcha = types.ModuleType("cms.server.captcha")

    class CaptchaOutcome:
        ALLOWED = "allowed"
        CHALLENGE_FAILED = "challenge_failed"
        PROVIDER_UNREACHABLE = "provider_unreachable"

    captcha.CaptchaOutcome = CaptchaOutcome  # type: ignore[attr-defined]
    sys.modules["cms.server.captcha"] = captcha


def _load(name: str, relative: str):
    path = os.path.join(SRC_ROOT, relative)
    spec = importlib.util.spec_from_file_location(name, path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)  # type: ignore[union-attr]
    return module


_stub_packages()
refusal = _load("cms.server.login_refusal", "cms/server/login_refusal.py")

MESSAGES = {
    "credentials": refusal.CREDENTIALS_MESSAGE,
    "locked": refusal.LOCKED_MESSAGE,
    "challenge": refusal.CHALLENGE_MESSAGE,
    "unavailable": refusal.UNAVAILABLE_MESSAGE,
}


class MessageIsAConstantTest(unittest.TestCase):
    """A message built per call could carry request text; one identity cannot."""

    def test_each_refusal_carries_the_module_constant_itself(self):
        self.assertIs(refusal.CREDENTIALS.message, refusal.CREDENTIALS_MESSAGE)
        self.assertIs(refusal.CHALLENGE_FAILED.message, refusal.CHALLENGE_MESSAGE)
        self.assertIs(refusal.UNAVAILABLE.message, refusal.UNAVAILABLE_MESSAGE)
        self.assertIs(refusal.locked_refusal(30).message, refusal.LOCKED_MESSAGE)

    def test_the_message_does_not_depend_on_the_wait(self):
        messages = {refusal.locked_refusal(wait).message
                    for wait in (0, 1, 30, 999, 10 ** 6)}
        self.assertEqual(len(messages), 1, messages)

    def test_the_body_varies_only_in_the_numeric_field(self):
        short = refusal.locked_refusal(1).body()
        long = refusal.locked_refusal(600).body()
        self.assertEqual(short["error"], long["error"])
        self.assertEqual(short["reason"], long["reason"])
        self.assertNotEqual(short["retry_after_seconds"],
                            long["retry_after_seconds"])
        self.assertEqual(set(short), {"error", "reason", "retry_after_seconds"})


class MessageArgumentIsABareConstantTest(unittest.TestCase):
    """The construction site, not just the result, must pass a bare constant.

    WHY this exists on top of the identity check: in CPython a transformation that
    changes nothing returns the same object, so "is the constant" can hold even when the
    text was built per call. Reading the syntax tree makes the construction itself the
    thing under test — a JoinedStr, a `.format`/`.replace` call, or a concatenation in the
    message position fails, which is exactly the shape a personalised message takes.
    """

    MODULE_PATH = os.path.join(SRC_ROOT, "cms", "server", "login_refusal.py")

    def _message_arguments(self):
        """Every second positional argument of a LoginRefusal(...) construction."""
        tree = ast.parse(_read_source(self.MODULE_PATH))
        for node in ast.walk(tree):
            if not isinstance(node, ast.Call):
                continue
            function = node.func
            name = getattr(function, "id", None) or getattr(function, "attr", None)
            if name != "LoginRefusal" or len(node.args) < 2:
                continue
            yield node.args[1]

    def test_every_message_argument_is_a_module_constant(self):
        for argument in self._message_arguments():
            self.assertIsInstance(
                argument, ast.Name,
                f"message built at the call site: {ast.dump(argument)[:120]}")

    def test_every_message_constant_is_a_static_string(self):
        tree = ast.parse(_read_source(self.MODULE_PATH))
        assigned = {}
        for node in tree.body:
            if isinstance(node, ast.Assign):
                for target in node.targets:
                    if isinstance(target, ast.Name):
                        assigned[target.id] = node.value
        for name in ("CREDENTIALS_MESSAGE", "LOCKED_MESSAGE",
                     "CHALLENGE_MESSAGE", "UNAVAILABLE_MESSAGE"):
            value = assigned.get(name)
            self.assertIsNotNone(value, f"{name} is no longer a module constant")
            # A parenthesised implicit concatenation of literals parses as one Constant;
            # anything that interpolates parses as JoinedStr, and a concatenation as BinOp.
            self.assertIsInstance(
                value, ast.Constant,
                f"{name} is built from parts rather than being one literal")


def _read_source(path: str) -> str:
    with open(path, encoding="utf-8") as handle:
        return handle.read()


class NoPlaceholderTest(unittest.TestCase):
    """A placeholder is how request text would enter a constant."""

    def test_no_message_carries_a_format_marker(self):
        for name, message in MESSAGES.items():
            for marker in ("{", "}", "%s", "%(", "$"):
                self.assertNotIn(marker, message,
                                 f"{name} message contains {marker!r}: {message!r}")


class NoTextParameterTest(unittest.TestCase):
    """A factory that accepts text is the seam a personalised message would use."""

    FORBIDDEN = {"username", "user", "ip", "address", "login", "email",
                 "message", "text", "reason_detail"}

    def test_no_public_factory_accepts_request_text(self):
        for name in ("locked_refusal", "refusal_for_outcome",
                     "registration_refusal"):
            function = getattr(refusal, name)
            parameters = {
                parameter
                for parameter in inspect.signature(function).parameters
                if parameter not in {"outcome", "retry_after"}
            }
            leaked = parameters & self.FORBIDDEN
            self.assertFalse(
                leaked,
                f"{name} accepts request text parameters: {sorted(leaked)}")


if __name__ == "__main__":
    unittest.main(verbosity=2)
