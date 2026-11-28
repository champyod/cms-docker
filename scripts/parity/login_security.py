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

URL_ENV = "CMS_REDIS_TEST_URL"
PRECONDITION = (
    "CMS_REDIS_TEST_URL must name a redis URL on a loopback host with a "
    "nonzero database; DATABASE_URL and REDIS_URL are never fallbacks"
)
SCHEMA = "login-security-replay-v1"
ATTEMPTS_PREFIX = "cms:login-attempts:"


class HarnessError(Exception):
    pass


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


def ttl_category(seconds):
    if seconds == 0:
        return "zero"
    if 0 < seconds <= 900:
        return "positive-within-window"
    return "absent"


def retry_category(seconds):
    if seconds <= 0:
        return "absent"
    if seconds <= 900:
        return "positive-within-window"
    return "out-of-window"


def refusal_value(refusal):
    if refusal is None:
        return None
    return {
        "reason": refusal.reason,
        "message": refusal.message,
        "status": refusal.status,
        "body": refusal.body(),
    }


def normalize_attempts(entries):
    normalized = []
    for entry in entries:
        value = json.loads(entry)
        value["at"] = "<epoch-ms>"
        normalized.append(value)
    return normalized


class Replay:
    def __init__(self, scenario, client, modules):
        self.scenario = scenario
        self.client = client
        self.modules = modules
        self.crossings = []
        backend = modules["backend"].RedisBackend(client)
        self.counters = modules["counters"].LoginFailureCounters(
            backend, False,
            lambda user, ip, span: self.crossings.append({
                "username": user, "ip": ip, "window_seconds": span,
                "crossed_threshold": True,
            }))
        self.backend = backend

    def context(self, step):
        raw = step.get("context")
        if raw is None:
            return None
        from cms.server.login_counters import LoginAttemptContext
        return LoginAttemptContext(
            surface_key=raw["surface_key"], path=raw["path"], ua=raw["ua"])

    def outcome(self, step):
        captcha = self.modules["captcha"].CaptchaOutcome
        return {
            "allowed": captcha.ALLOWED,
            "challenge": captcha.CHALLENGE_FAILED,
            "unreachable": captcha.PROVIDER_UNREACHABLE,
        }[step["outcome"]]

    def refusal(self, step):
        refusal = self.modules["refusal"]
        kind = step["kind"]
        if kind == "locked":
            return refusal.locked_refusal(step["retry_after"])
        if kind == "constant":
            return {
                "credentials": refusal.CREDENTIALS,
                "challenge": refusal.CHALLENGE_FAILED,
                "unavailable": refusal.UNAVAILABLE,
            }[step["constant"]]
        if kind == "login":
            return refusal.refusal_for_outcome(self.outcome(step))
        return refusal.registration_refusal(self.outcome(step))

    def degraded(self):
        from types import SimpleNamespace
        counters = self.modules["counters"]
        build = self.modules["build_backend"]
        local, local_degraded = build(SimpleNamespace(redis_enabled=False), 900)
        unreachable, configured_degraded = build(SimpleNamespace(
            redis_enabled=True, redis_host="127.0.0.1", redis_port=1), 900)
        first = counters.LoginFailureCounters(local, local_degraded)
        second = counters.LoginFailureCounters(unreachable, configured_degraded)
        first.record_failure("local", "ip")
        second.record_failure("degraded", "ip")
        return {
            "local_degraded": local_degraded,
            "configured_degraded": configured_degraded,
            "local_has_attempts": hasattr(local, "record_attempt"),
            "degraded_has_attempts": hasattr(unreachable, "record_attempt"),
            "local_count": first.count("local", "ip"),
            "degraded_count": second.count("degraded", "ip"),
        }

    def keys(self):
        return sorted(self.backend.keys())

    def step(self, index, step):
        op = step["op"]
        if op == "set_ban_threshold":
            self.counters.set_ban_threshold(step["value"])
            result = {"threshold": max(1, step["value"])}
        elif op == "record_failure":
            self.crossings.clear()
            self.counters.record_failure(step["username"], step["ip"], self.context(step))
            crossing = self.crossings[0] if self.crossings else None
            username, ip = step["username"], step["ip"]
            result = {
                "crossing": crossing,
                "count": self.counters.count(username, ip),
                "limited": self.counters.is_limited(username, ip),
            }
        elif op in ("clear_for", "record_success"):
            getattr(self.counters, op)(step["username"], step["ip"])
            result = {"keys": self.keys()}
        elif op == "clear":
            self.counters.clear()
            result = {"keys": self.keys()}
        elif op == "keys":
            result = {"keys": self.keys()}
        elif op == "count":
            result = {"value": self.counters.count(step["username"], step["ip"])}
        elif op == "is_limited":
            result = {"value": self.counters.is_limited(step["username"], step["ip"])}
        elif op == "retry_after":
            span = self.counters.retry_after(step["username"], step["ip"])
            result = {"value": retry_category(span)}
        elif op == "write":
            self.backend.write(step["key"], step["count"], step["expires_in"])
            result = {"ok": True}
        elif op == "read":
            bucket = self.backend.read(step["key"])
            result = {"value": None if bucket is None else {
                "count": bucket[0], "ttl": ttl_category(bucket[1])}}
        elif op == "attempts":
            key = ATTEMPTS_PREFIX + step["key"]
            result = {"value": normalize_attempts(self.client.lrange(key, 0, -1))}
        elif op == "seed_foreign":
            self.client.set("cms:other:keep", "1")
            self.client.set(ATTEMPTS_PREFIX + "keep", "[]")
            result = {"ok": True}
        elif op == "seed_no_expiry":
            self.client.set(step["key"], "3")
            result = {"ok": True}
        elif op == "seed_ttl_zero":
            self.client.psetex(step["key"], 100, "7")
            result = {"ok": True}
        elif op == "foreign":
            result = {"value": self.client.get(step["key"])}
        elif op == "degraded":
            result = self.degraded()
        elif op == "refusal":
            result = refusal_value(self.refusal(step))
        else:
            raise HarnessError("unknown scenario operation")
        return {"step": index + 1, "op": op, "result": result}

    def run(self):
        return {"schema": SCHEMA, "steps": [
            self.step(index, step)
            for index, step in enumerate(self.scenario["steps"])
        ]}


def canonical(document):
    return json.dumps(document, sort_keys=True, separators=(",", ":"),
                      ensure_ascii=False)


def first_difference(left, right, path="$"):
    if type(left) is not type(right):
        return path, left, right
    if isinstance(left, dict):
        for key in sorted(set(left) | set(right)):
            if key not in left or key not in right:
                return path + "." + key, left.get(key), right.get(key)
            found = first_difference(left[key], right[key], path + "." + key)
            if found:
                return found
    elif isinstance(left, list):
        if len(left) != len(right):
            return path + ".length", len(left), len(right)
        for index, (one, two) in enumerate(zip(left, right)):
            found = first_difference(one, two, "%s[%d]" % (path, index))
            if found:
                return found
    elif left != right:
        return path, left, right
    return None


def leaf_count(value):
    if isinstance(value, dict):
        return sum(leaf_count(one) for one in value.values())
    if isinstance(value, list):
        return sum(leaf_count(one) for one in value)
    return 1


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
        import logging
        logging.disable(logging.CRITICAL)
        from cms.server import captcha, login_counter_backend, login_counters, login_refusal
        import redis
        client = redis.Redis(
            host=parts.hostname, port=parts.port or 6379, db=database,
            socket_connect_timeout=1.0, socket_timeout=1.0, decode_responses=True)
        client.ping()
        client.flushdb()
        modules = {
            "captcha": captcha,
            "backend": login_counter_backend,
            "counters": login_counters,
            "refusal": login_refusal,
            "build_backend": login_counter_backend.build_backend,
        }
        python_document = Replay(scenario, client, modules).run()
        environment = {
            "PATH": os.environ.get("PATH", ""),
            URL_ENV: raw_url,
        }
        completed = subprocess.run(
            [args.binary, args.scenario], env=environment, capture_output=True,
            text=True, check=False)
        if completed.returncode != 0:
            raise HarnessError("replay binary exited %d: %s" % (
                completed.returncode, completed.stderr.strip()))
        rust_document = json.loads(completed.stdout)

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


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (HarnessError, OSError, ValueError, KeyError) as error:
        print("login_security parity: %s" % error, file=sys.stderr)
        sys.exit(2)
