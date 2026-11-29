#!/usr/bin/env python3
"""Guard: the monitor executes code from its image, never from the host tree the
panel can write.

WS-118's chain: the admin panel mounts the whole repository read-write, and the
monitor shadow-mounted ./scripts/__monitor.sh, ./scripts/__backup.sh and
./scripts/__lib over the copies its image already bakes — so a panel write
primitive decided what a container with `pid: host` and docker-socket group access
executed on its next tick. The binds are gone; this test keeps them gone and keeps
the baked copies in place, because either half alone reopens the chain.
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
COMPOSE = ROOT / "docker-compose.yml"
MONITOR_DOCKERFILE = ROOT / "docker" / "monitor" / "Dockerfile"
MONITOR_SCRIPT = ROOT / "scripts" / "__monitor.sh"

MONITOR = "monitor"
#: Runtime paths the image must supply itself, and the file each must come from.
BAKED = {
    "/usr/local/bin/monitor.sh": "scripts/__monitor.sh",
    "/usr/local/bin/cms-backup.sh": "scripts/__backup.sh",
    "/usr/local/bin/__lib": "scripts/__lib",
}

_SERVICE = re.compile(r"^  ([a-zA-Z][a-zA-Z0-9_-]*):\s*$")


def service_block(text: str, name: str) -> str:
    lines = text.splitlines()
    starts = [(i, m.group(1)) for i, line in enumerate(lines) if (m := _SERVICE.match(line))]
    for n, (start, svc) in enumerate(starts):
        if svc == name:
            end = starts[n + 1][0] if n + 1 < len(starts) else len(lines)
            return "\n".join(lines[start:end])
    raise AssertionError(f"service {name} not found")


def volume_entries(body: str) -> list[str]:
    entries: list[str] = []
    inside = False
    for line in body.splitlines():
        stripped = line.strip()
        if stripped == "volumes:":
            inside = True
            continue
        if inside:
            if stripped.startswith("- "):
                # An entry may carry an inline comment; only the path is the claim.
                entry = stripped[2:].split(" #", 1)[0].strip()
                entries.append(entry)
            elif stripped and not stripped.startswith("#") and (len(line) - len(line.lstrip())) <= 4:
                inside = False
    return entries


class MonitorCodeSourceTest(unittest.TestCase):
    def setUp(self) -> None:
        self.compose = COMPOSE.read_text()
        self.monitor = service_block(self.compose, MONITOR)
        self.dockerfile = MONITOR_DOCKERFILE.read_text()

    def test_the_monitor_mounts_no_host_script_tree(self) -> None:
        offenders = [
            e for e in volume_entries(self.monitor)
            if "./scripts" in e or "/repo-root/scripts" in e
        ]
        self.assertEqual(
            offenders, [],
            "a host script tree is mounted again; the panel writes that tree, so it "
            f"decides what the monitor executes: {offenders}",
        )

    def test_the_image_bakes_every_script_the_container_runs(self) -> None:
        for target, source in BAKED.items():
            self.assertIn(f"COPY {source} {target}", self.dockerfile,
                          f"the image must supply {target} itself")

    def test_the_image_command_runs_the_baked_path(self) -> None:
        self.assertIn('/usr/local/bin/monitor.sh', self.dockerfile,
                      "the container must start the baked monitor script")
        self.assertRegex(self.dockerfile, r'CMD.*\/usr\/local\/bin\/monitor\.sh')

    def test_the_monitor_and_its_backup_script_agree_on_the_path(self) -> None:
        """The two halves must name the same file, or the backup cycle runs a different code."""
        script = MONITOR_SCRIPT.read_text()
        self.assertIn('CMS_BACKUP_SCRIPT="/usr/local/bin/cms-backup.sh"', script,
                      "monitor.sh must exec the baked backup script, not a host path")

    def test_the_data_mount_stays_and_is_read_only(self) -> None:
        """The accepted residual: config is data the panel writes and the monitor reads."""
        entries = volume_entries(self.monitor)
        config = [e for e in entries if e.endswith(":/repo-root/config:ro")]
        self.assertEqual(len(config), 1, f"the read-only config mount changed: {entries}")


if __name__ == "__main__":
    unittest.main(verbosity=2)
