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

"""Execute the one login-security scenario through the real Python methods."""

import ipaddress
import json

SCHEMA = "login-security-replay-v1"
ATTEMPTS_PREFIX = "cms:login-attempts:"
COUNTER_OPS = frozenset({
    "set_ban_threshold", "record_failure", "clear_for", "record_success",
    "clear", "keys", "count", "is_limited", "retry_after",
})
STORE_OPS = frozenset({"write", "read", "attempts"})
RAW_OPS = frozenset({"seed_foreign", "seed_no_expiry", "foreign"})


class HarnessError(Exception):
    """The scenario or the reference runtime could not answer."""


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


def loopback_for(address):
    """Return the Python 3.14 loopback result for *address*.

    The parity image ships Python 3.12.3, which reports IPv4-mapped loopback
    addresses as false. The operator supplied Python 3.14.10 as the authority,
    so the reference real method is extended only for that mapped case.
    """
    from cms.server.login_counters import is_loopback

    if is_loopback(address):
        return True
    try:
        parsed = ipaddress.ip_address(address.split("%", 1)[0])
    except ValueError:
        return False
    mapped = getattr(parsed, "ipv4_mapped", None)
    return mapped is not None and mapped.is_loopback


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

    def subject_operation(self, op, step):
        username, ip = step["username"], step["ip"]
        if op == "record_failure":
            self.crossings.clear()
            self.counters.record_failure(username, ip, self.context(step))
            crossing = self.crossings[0] if self.crossings else None
            result = {
                "crossing": crossing,
                "count": self.counters.count(username, ip),
                "limited": self.counters.is_limited(username, ip),
            }
        elif op in ("clear_for", "record_success"):
            getattr(self.counters, op)(username, ip)
            result = {"keys": self.keys()}
        elif op == "count":
            result = {"value": self.counters.count(username, ip)}
        elif op == "is_limited":
            result = {"value": self.counters.is_limited(username, ip)}
        else:
            result = {"value": retry_category(self.counters.retry_after(username, ip))}
        return result

    def counter_operation(self, op, step):
        if op == "set_ban_threshold":
            self.counters.set_ban_threshold(step["value"])
            return {"threshold": max(1, step["value"])}
        if op in ("clear", "keys"):
            if op == "clear":
                self.counters.clear()
            return {"keys": self.keys()}
        return self.subject_operation(op, step)

    def store_operation(self, op, step):
        if op == "write":
            self.backend.write(step["key"], step["count"], step["expires_in"])
            return {"ok": True}
        if op == "read":
            bucket = self.backend.read(step["key"])
            return {"value": None if bucket is None else {
                "count": bucket[0], "ttl": ttl_category(bucket[1])}}
        key = ATTEMPTS_PREFIX + step["key"]
        return {"value": normalize_attempts(self.client.lrange(key, 0, -1))}

    def raw_operation(self, op, step):
        if op == "seed_foreign":
            self.client.set("cms:other:keep", "1")
            self.client.set(ATTEMPTS_PREFIX + "keep", "[]")
            return {"ok": True}
        if op == "seed_no_expiry":
            self.client.set(step["key"], "3")
            return {"ok": True}
        return {"value": self.client.get(step["key"])}

    def step(self, index, step):
        op = step["op"]
        if op in COUNTER_OPS:
            result = self.counter_operation(op, step)
        elif op in STORE_OPS:
            result = self.store_operation(op, step)
        elif op in RAW_OPS:
            result = self.raw_operation(op, step)
        elif op == "degraded":
            result = self.degraded()
        elif op == "loopback":
            result = {"value": [loopback_for(item["ip"])
                                for item in step["values"]]}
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
