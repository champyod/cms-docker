#!/usr/bin/env python3

# Contest Management System - http://cms-dev.github.io/
# Copyright © 2026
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

"""Compare the panel oracle and Rust replay of one ledger scenario."""

import argparse
import collections
import hashlib
import json
import os
import subprocess
import sys
import urllib.parse

from login_security_diff import canonical, first_difference, leaf_count

ORACLE_URL_ENV = "CMS_LEDGER_PARITY_URL"
RUST_URL_ENV = "CMS_DB_TEST_URL"


class HarnessError(Exception):
    """A precondition or replay failure that must not print a URL."""


def read_url(name):
    """Require an explicit loopback PostgreSQL URL with a scratch database."""
    raw = os.environ.get(name)
    if not raw:
        raise HarnessError("%s is required" % name)
    parts = urllib.parse.urlsplit(raw)
    if parts.scheme not in ("postgres", "postgresql"):
        raise HarnessError("%s must name PostgreSQL" % name)
    if parts.query or parts.fragment:
        raise HarnessError("%s must not carry a query or fragment" % name)
    if parts.hostname not in ("localhost", "127.0.0.1", "::1"):
        raise HarnessError("%s must use a loopback host" % name)
    segments = [segment for segment in parts.path.split("/") if segment]
    if len(segments) != 1 or "test" not in segments[0]:
        raise HarnessError("%s must name one database containing test" % name)
    return raw


def sanitize(text, url):
    """Replace the scratch URL and its password before any stderr is shown."""
    password = urllib.parse.urlsplit(url).password or ""
    for secret in sorted({url, password}, key=len, reverse=True):
        if secret:
            text = text.replace(secret, "[REDACTED]")
    return text


def invoke(command, url_name, url, cwd=None):
    """Run one replayer with only its own URL, never DATABASE_URL."""
    environment = {
        "PATH": os.environ.get("PATH", ""),
        "HOME": os.environ.get("HOME", ""),
        url_name: url,
    }
    completed = subprocess.run(command, cwd=cwd, env=environment, capture_output=True,
                               text=True, check=False)
    if completed.returncode != 0:
        detail = sanitize(completed.stderr.strip().replace("\n", " | "), url)[:800]
        suffix = ": %s" % detail if detail else ""
        raise HarnessError("%s exited %d%s" % (
            command[0], completed.returncode, suffix))
    try:
        return json.loads(completed.stdout)
    except ValueError as error:
        raise HarnessError("%s wrote no JSON document" % command[0]) from error


def report(oracle, rust):
    """Print hashes, section counts and the first differing leaf."""
    oracle_text, rust_text = canonical(oracle), canonical(rust)
    oracle_hash = hashlib.sha256(oracle_text.encode("utf-8")).hexdigest()
    rust_hash = hashlib.sha256(rust_text.encode("utf-8")).hexdigest()
    oracle_steps = oracle.get("steps", [])
    print("oracle sha256 %s" % oracle_hash)
    print("rust   sha256 %s" % rust_hash)
    print("sections %d steps, %d leaves" % (len(oracle_steps), leaf_count(oracle)))
    sections = collections.Counter(step["op"] for step in oracle_steps)
    for name, count in sorted(sections.items()):
        print("section %-16s %d" % (name, count))
    if oracle_text == rust_text:
        print("parity %d/%d steps matched" % (len(rust.get("steps", [])), len(oracle_steps)))
        return 0
    difference = first_difference(oracle, rust)
    print("MISMATCH at %s: oracle=%r rust=%r" % difference, file=sys.stderr)
    return 1


def main():
    """Replay the shared scenario on two disposable databases and diff."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scenario", required=True)
    parser.add_argument("--oracle", required=True)
    parser.add_argument("--binary", required=True)
    parser.add_argument("--panel", required=True)
    args = parser.parse_args()
    oracle_url = read_url(ORACLE_URL_ENV)
    rust_url = read_url(RUST_URL_ENV)
    with open(args.scenario, encoding="utf-8") as handle:
        scenario = json.load(handle)
    if scenario.get("schema") != 1:
        raise HarnessError("unknown scenario schema")
    oracle = invoke(["bun", args.oracle, args.scenario], ORACLE_URL_ENV, oracle_url, args.panel)
    rust = invoke([args.binary, args.scenario], RUST_URL_ENV, rust_url)
    if len(oracle.get("steps", [])) != len(scenario["steps"]):
        raise HarnessError("the oracle skipped a scenario step")
    if len(rust.get("steps", [])) != len(scenario["steps"]):
        raise HarnessError("the replay skipped a scenario step")
    return report(oracle, rust)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (HarnessError, OSError, ValueError, KeyError) as error:
        print("login_ledger parity: %s" % error, file=sys.stderr)
        sys.exit(2)
