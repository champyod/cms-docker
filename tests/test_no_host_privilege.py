#!/usr/bin/env python3
"""Guard: host privilege stays a named exception, not a default.

WS-31's disposition is "closed by removing the flag from the three services
whose only privileged need was a one-time chown". That is only true while the
exception stays singular: a later `privileged: true` pasted onto another
service reopens the finding silently, and deleting the flag from `worker`
without redesigning its cgroup path breaks the sandbox instead.

This test pins both edges. It reads the compose file as text on purpose —
compose interpolation makes a parsed form depend on .env, and the claim here is
about what the file declares, not what one host resolves it to.
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

COMPOSE = Path(__file__).resolve().parents[1] / "docker-compose.yml"

#: The one service allowed to carry host privilege, with the reason recorded in
#: the file itself. Removing it here is a deliberate act: it must arrive with a
#: cgroup redesign, not a one-line deletion.
PRIVILEGED_EXCEPTION = "worker"

#: Services that used to carry the flag for a one-time volume chown. Docker's
#: default capability set already holds CHOWN, FOWNER and DAC_OVERRIDE, so the
#: chown needs no flag at all; `log-service` runs the identical block unprivileged.
CHOWN_ONLY = ("resource-service", "checker-service", "contest-web-server")

_SERVICE = re.compile(r"^  ([a-zA-Z][a-zA-Z0-9_-]*):\s*$")
_PRIVILEGED = re.compile(r"^\s*privileged:\s*(.+?)\s*$")


def privileged_services(text: str) -> list[tuple[str, str]]:
    """Return (service, value) for every `privileged:` line in the file."""
    found: list[tuple[str, str]] = []
    service = "<top-level>"
    for line in text.splitlines():
        match = _SERVICE.match(line)
        if match:
            service = match.group(1)
            continue
        match = _PRIVILEGED.match(line)
        if match:
            found.append((service, match.group(1).strip("'\"")))
    return found


def service_block(text: str, name: str) -> str:
    """The body of one service, up to the next two-space key."""
    lines = text.splitlines()
    start = None
    for i, line in enumerate(lines):
        match = _SERVICE.match(line)
        if match is not None and match.group(1) == name:
            start = i
            break
    if start is None:
        raise AssertionError(f"service {name} not found in the compose file")
    for i in range(start + 1, len(lines)):
        if _SERVICE.match(lines[i]):
            return "\n".join(lines[start:i])
    return "\n".join(lines[start:])


class HostPrivilegeTest(unittest.TestCase):
    def setUp(self) -> None:
        self.text = COMPOSE.read_text()

    def test_only_the_named_exception_is_privileged(self) -> None:
        found = privileged_services(self.text)
        self.assertTrue(found, "no privileged service found; the exception was lost")
        offenders = [s for s, _ in found if s != PRIVILEGED_EXCEPTION]
        self.assertEqual(
            offenders, [],
            f"host privilege granted to services outside the exception: {offenders}",
        )

    def test_the_exception_is_still_present_and_declared_true(self) -> None:
        found = dict(privileged_services(self.text))
        self.assertIn(PRIVILEGED_EXCEPTION, found)
        self.assertEqual(found[PRIVILEGED_EXCEPTION], "true")

    def test_the_exception_states_its_reason_in_the_file(self) -> None:
        block = service_block(self.text, PRIVILEGED_EXCEPTION)
        self.assertIn(
            "privileged", block,
            "the worker block must carry its own privileged line, not inherit one",
        )
        self.assertRegex(
            block, r"#\s*WHY",
            "the exception needs a WHY comment beside it, or the next reader deletes it",
        )

    def test_the_chown_only_services_keep_their_startup_prep(self) -> None:
        """Losing the flag must not become losing the volume preparation."""
        for name in CHOWN_ONLY:
            block = service_block(self.text, name)
            self.assertNotIn("privileged", block, f"{name} must not be privileged")
            self.assertIn("chown", block, f"{name} must still prepare volume ownership")
            self.assertIn("cmsuser", block, f"{name} must still chown to cmsuser")


if __name__ == "__main__":
    unittest.main(verbosity=2)
