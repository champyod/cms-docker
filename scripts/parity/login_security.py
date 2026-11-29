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

"""Replay one login-security scenario through Python and Rust, then diff."""

import argparse
import collections
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import urllib.parse

from login_security_diff import canonical, first_difference, leaf_count
from login_security_replay import HarnessError, Replay, SCHEMA

URL_ENV = "CMS_REDIS_TEST_URL"
PRECONDITION = (
    "CMS_REDIS_TEST_URL must name a redis URL on a loopback host with a "
    "nonzero database; DATABASE_URL and REDIS_URL are never fallbacks"
)


def read_url():
    raw = os.environ.get(URL_ENV)
    if not raw:
        raise HarnessError(PRECONDITION)
    parts = urllib.parse.urlsplit(raw)
    if parts.scheme != "redis" or parts.hostname not in (
            "localhost", "127.0.0.1", "::1"):
        raise HarnessError(PRECONDITION + ": scheme or host refused")
    if parts.username or parts.password or parts.query or parts.fragment:
        raise HarnessError(PRECONDITION + ": credentials or query refused")
    database = parts.path.lstrip("/")
    if not database.isdigit() or int(database) == 0:
        raise HarnessError(PRECONDITION + ": database refused")
    return raw, parts, int(database)


def write_config(directory):
    path = os.path.join(directory, "cms.toml")
    with open(path, "w", encoding="utf-8") as handle:
        handle.write('[database]\nurl = "postgresql://unused@localhost/unused"\n\n')
        handle.write('[web_server]\nsecret_key = "parity-only-not-a-production-secret"\n\n')
        handle.write("[services]\n")
    os.environ["CMS_CONFIG"] = path


def load_modules():
    import logging
    logging.disable(logging.CRITICAL)
    from cms.server import captcha, login_counter_backend, login_counters, login_refusal
    import redis
    return {
        "captcha": captcha,
        "backend": login_counter_backend,
        "counters": login_counters,
        "refusal": login_refusal,
        "build_backend": login_counter_backend.build_backend,
        "redis": redis,
    }


def invoke_binary(binary, scenario, raw_url):
    environment = {"PATH": os.environ.get("PATH", ""), URL_ENV: raw_url}
    completed = subprocess.run(
        [binary, scenario], env=environment, capture_output=True,
        text=True, check=False)
    if completed.returncode != 0:
        raise HarnessError("replay binary exited %d: %s" % (
            completed.returncode, completed.stderr.strip()))
    return json.loads(completed.stdout)


def report(python_document, rust_document):
    py_text, rs_text = canonical(python_document), canonical(rust_document)
    py_hash = hashlib.sha256(py_text.encode("utf-8")).hexdigest()
    rs_hash = hashlib.sha256(rs_text.encode("utf-8")).hexdigest()
    sections = collections.Counter(step["op"] for step in python_document["steps"])
    print("python sha256 %s" % py_hash)
    print("rust   sha256 %s" % rs_hash)
    print("sections %d steps, %d leaves" % (
        len(python_document["steps"]), leaf_count(python_document)))
    for name, count in sorted(sections.items()):
        print("section %-16s %d" % (name, count))
    if py_text != rs_text:
        difference = first_difference(python_document, rust_document)
        print("MISMATCH at %s: python=%r rust=%r" % difference, file=sys.stderr)
        return 1
    print("parity %d/%d steps matched" % (
        len(rust_document["steps"]), len(python_document["steps"])))
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scenario", required=True)
    parser.add_argument("--binary", required=True)
    args = parser.parse_args()
    raw_url, parts, database = read_url()
    with open(args.scenario, encoding="utf-8") as handle:
        scenario = json.load(handle)
    if scenario.get("schema") != SCHEMA:
        raise HarnessError("unknown scenario schema")
    with tempfile.TemporaryDirectory(prefix="s9e0-parity-") as directory:
        write_config(directory)
        modules = load_modules()
        redis = modules["redis"]
        client = redis.Redis(
            host=parts.hostname, port=parts.port or 6379, db=database,
            socket_connect_timeout=1.0, socket_timeout=1.0, decode_responses=True)
        client.ping()
        client.flushdb()
        python_document = Replay(scenario, client, modules).run()
        rust_document = invoke_binary(args.binary, args.scenario, raw_url)
    return report(python_document, rust_document)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (HarnessError, OSError, ValueError, KeyError) as error:
        print("login_security parity: %s" % error, file=sys.stderr)
        sys.exit(2)
