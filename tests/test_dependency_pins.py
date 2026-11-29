#!/usr/bin/env python3
"""The pinned Python runtime set may not fall back below an advisory-free release.

WHY these floors: every package below was pinned to a version that OSV reports advisories
against, and the versions named here are the first ones carrying none of them. A pin that
drops under a floor does not fail a build — the image still installs — so the regression
would surface as a CVE in the running container, which is what this suite prevents.

Usage: python3 tests/test_dependency_pins.py
"""
import re
import unittest
from pathlib import Path

ROOT: Path = Path(__file__).resolve().parent.parent
ROOT_CONSTRAINTS: Path = ROOT / "constraints.txt"
SRC_CONSTRAINTS: Path = ROOT / "src" / "constraints.txt"
PYPROJECT: Path = ROOT / "src" / "pyproject.toml"

FLOORS: dict[str, str] = {
    "tornado": "6.6.1",
    "soupsieve": "4.0",
    "urllib3": "2.8.0",
    "anyio": "4.14.2",
    "certifi": "2026.10.18",
    "requests": "2.33.0",
    "werkzeug": "3.1.9",
    "idna": "3.15",
    "pygments": "2.20.0",
    "pytest": "9.0.3",
}


def release(version: str) -> tuple[int, ...]:
    """The leading numeric release segments of a PEP 440 version."""
    segments = re.findall(r"\d+", version)
    return tuple(int(segment) for segment in segments) if segments else (0,)


def at_least(version: str, floor: str) -> bool:
    """True when version sorts at or above floor on the release segments."""
    width = max(len(release(version)), len(release(floor)))
    return release(version) + (0,) * (width - len(release(version))) >= \
        release(floor) + (0,) * (width - len(release(floor)))


def declared(path: Path, pattern: str) -> dict[str, str]:
    """name -> version for every pin matching pattern in a constraints or toml file."""
    found: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        match = re.search(pattern, line)
        if match:
            found.setdefault(match.group(1).lower(), match.group(2))
    return found


def merged_constraints() -> dict[str, str]:
    """The set pip installs: the root file wins, as the image build merges it."""
    pin = r"^\s*([A-Za-z0-9_.\-]+)==([^\s#]+)"
    merged = declared(SRC_CONSTRAINTS, pin)
    merged.update(declared(ROOT_CONSTRAINTS, pin))
    return merged


def pyproject_pins() -> dict[str, str]:
    return declared(PYPROJECT, r'"([A-Za-z0-9_.\-]+)==([^"]+)"')


class TestPinnedRuntimeSet(unittest.TestCase):
    def test_every_floored_package_is_installed_at_or_above_its_floor(self) -> None:
        installed = merged_constraints()
        for package, floor in FLOORS.items():
            with self.subTest(package=package):
                self.assertIn(package.lower(), installed,
                              f"{package} is no longer pinned at all")
                version = installed[package.lower()]
                self.assertTrue(at_least(version, floor),
                                f"{package}=={version} is below the advisory-free floor {floor}")

    def test_the_project_requirements_pin_the_same_versions(self) -> None:
        requirements = pyproject_pins()
        for package in ("tornado", "requests", "werkzeug"):
            with self.subTest(package=package):
                self.assertIn(package, requirements,
                              f"{package} left pyproject.toml's dependencies")
                self.assertEqual(requirements[package], FLOORS[package])

    def test_tornado_is_no_longer_the_end_of_life_4_line(self) -> None:
        version = merged_constraints()["tornado"]
        self.assertGreaterEqual(release(version)[0], 6,
                                f"tornado=={version} is the 4.x line the finding names")

    def test_the_shim_that_existed_for_tornado_4_is_gone(self) -> None:
        constraints = merged_constraints()
        self.assertNotIn("backports.ssl-match-hostname", constraints,
                         "the ssl-match-hostname backport is only needed by tornado<5.0")
        self.assertNotIn("backports.ssl-match-hostname", pyproject_pins(),
                         "the ssl-match-hostname backport is only needed by tornado<5.0")

    def test_the_root_file_still_overrides_the_generated_one(self) -> None:
        self.assertIn("httpx", merged_constraints())
        self.assertEqual(merged_constraints()["httpx"], "0.27.0",
                         "python-telegram-bot 21.11.x needs httpx ~= 0.27.0")


if __name__ == "__main__":
    unittest.main(verbosity=2)