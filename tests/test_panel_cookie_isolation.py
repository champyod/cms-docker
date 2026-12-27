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

"""The panel cannot accept a classic admin session cookie, and that must stay true.

WHY this test exists: WS-183 alleged that a classic `awslogin` cookie could be replayed
into the Next.js panel, crossing two authorization models. It was refuted on three
independent grounds — a different cookie name, a different token format, and a different
signing key — and none of them is host scoping: the classic admin is served on the same
host as the panel, so host-only and origin separation protect nothing here.

Those grounds are code, so they can silently disappear. The day someone "unifies the two
logins", renames the classic cookie to `session`, or loosens the verifier to accept any
token, the finding becomes true again and nobody re-reads a row closed months earlier.
This test pins the load-bearing facts and nothing decorative.

Usage: python3 tests/test_panel_cookie_isolation.py
"""

import os
import re
import unittest

REPO_ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
PANEL_SRC = os.path.join(REPO_ROOT, "admin-panel", "src")
SESSION_TOKEN = os.path.join(PANEL_SRC, "lib", "session-token.ts")
CLASSIC_AUTH = os.path.join(REPO_ROOT, "src", "cms", "server", "admin",
                            "authentication.py")

CLASSIC_COOKIE_NAME = "awslogin"


def _read(path: str) -> str:
    with open(path, encoding="utf-8") as handle:
        return handle.read()


def _panel_sources():
    """Every TypeScript source under the panel, so a new file cannot smuggle it in."""
    for root, _dirs, files in os.walk(PANEL_SRC):
        for name in files:
            if name.endswith((".ts", ".tsx")):
                yield os.path.join(root, name)


class ClassicNameStaysDifferentTest(unittest.TestCase):
    def test_the_classic_cookie_is_still_named_awslogin(self):
        source = _read(CLASSIC_AUTH)
        match = re.search(r'\bCOOKIE\s*=\s*"([^"]+)"', source)
        self.assertIsNotNone(match, "classic COOKIE constant not found")
        assert match is not None
        self.assertEqual(match.group(1), CLASSIC_COOKIE_NAME)

    def test_the_panel_default_name_differs_from_it(self):
        source = _read(SESSION_TOKEN)
        match = re.search(r'SESSION_COOKIE_NAME\S*\s*=\s*'
                          r'process\.env\.SESSION_COOKIE_NAME\?\.trim\(\)\s*'
                          r"\|\|\s*['\"]([^'\"]+)['\"]", source)
        self.assertIsNotNone(match, "panel cookie default not found")
        assert match is not None
        panel_default = match.group(1)
        self.assertNotEqual(panel_default, CLASSIC_COOKIE_NAME,
                            "the two logins now share a cookie name")


class PanelNeverReadsTheClassicCookieTest(unittest.TestCase):
    def test_no_panel_source_mentions_the_classic_cookie(self):
        offenders = [path for path in _panel_sources()
                     if CLASSIC_COOKIE_NAME in _read(path)]
        self.assertEqual(offenders, [],
                         "the panel now references the classic cookie")


class PanelShellCarriesNoJwtCodeTest(unittest.TestCase):
    """The panel shell clears the cookie only; the backend API issues and verifies sessions.

    The old HS256 verifier was dead code after the thin-shell cutover, so removing it is what
    keeps a second token format from becoming accepted here by drift.
    """

    def test_the_session_module_keeps_only_the_cookie_constants(self):
        source = _read(SESSION_TOKEN)
        for symbol in ("jwtVerify", "SignJWT", "jose", "crypto"):
            self.assertNotIn(symbol, source,
                             f"the panel shell grew {symbol} back into session-token.ts")
        self.assertRegex(source, r"SESSION_COOKIE_NAME\S*\s*=\s*"
                         r"process\.env\.SESSION_COOKIE_NAME\?\.trim\(\)\s*"
                         r"\|\|\s*['\"]([^'\"]+)['\"]",
                         "the panel cookie default is gone")
        self.assertRegex(source, r"SESSION_COOKIE_PATH\s*=\s*['\"]/['\"]",
                         "the panel cookie path is gone")

    def test_the_two_formats_cannot_be_confused(self):
        # The classic value is pipe-delimited; a JWT is dot-delimited. Stated as a fact
        # about the classic side so a future format change is noticed here too.
        source = _read(CLASSIC_AUTH)
        self.assertIn("decode_signed_value", source,
                      "the classic cookie is no longer a signed value")


if __name__ == "__main__":
    unittest.main(verbosity=2)
