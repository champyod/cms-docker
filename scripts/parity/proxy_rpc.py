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

"""Launch the real cms-proxy binary and call its gated RPC table."""

import json
import select
import socket
import subprocess
import time
import uuid

READY = "cms-proxy listening on "
TIMEOUT = 20


class Daemon:
    def __init__(self, binary, database_url, secret, log_path):
        self.binary = binary
        self.log_path = log_path
        self.handle = None
        self.log = None
        self.port = 0
        self.environment = {
            "PATH": "/home/cmsuser/cms/bin:/usr/local/bin:/usr/bin:/bin",
            "DATABASE_URL": database_url,
            "RPC_SECRET": secret,
            "PROXY_SERVICE_PORT": "0",
            "PROXY_SERVICE_SHARD": "0",
        }

    def start(self):
        self.log = open(self.log_path, "wb")
        self.handle = subprocess.Popen(
            [self.binary], env=self.environment, stdout=subprocess.PIPE,
            stderr=self.log, cwd="/home/cmsuser/src")
        line = self._ready_line()
        address = line.split(READY, 1)[1].strip().rsplit(":", 1)[-1]
        self.port = int(address)
        if not 0 < self.port < 65536:
            raise RuntimeError("cms-proxy reported an invalid port")

    def _ready_line(self):
        handle = self.handle
        if handle is None or handle.stdout is None:
            raise RuntimeError("cms-proxy was not started")
        stdout = handle.stdout
        deadline = time.monotonic() + TIMEOUT
        while time.monotonic() < deadline:
            ready, _, _ = select.select([stdout], [], [], 1.0)
            if not ready:
                if handle.poll() is not None:
                    break
                continue
            line = stdout.readline().decode("utf-8", "replace")
            if READY in line:
                return line
            if not line:
                break
        raise RuntimeError("cms-proxy did not reach post-initialization readiness")

    def call(self, method, **data):
        request = {"__id": uuid.uuid4().hex, "__method": method, "__data": data,
                   "__secret": self.environment["RPC_SECRET"]}
        with socket.create_connection(("127.0.0.1", self.port), timeout=TIMEOUT) as sock:
            stream = sock.makefile("rwb")
            stream.write((json.dumps(request) + "\r\n").encode("utf-8"))
            stream.flush()
            answer = json.loads(stream.readline().decode("utf-8"))
        if answer.get("__error") is not None:
            raise RuntimeError("cms-proxy refused %s: %s" % (method, answer["__error"]))
        return answer.get("__data")

    def stop(self):
        if self.handle is None:
            return
        if self.handle.poll() is None and self.port:
            try:
                self.call("quit", reason="parity harness finished")
            except (OSError, RuntimeError) as error:
                print("parity: quit failed, stopping the process directly: %s" % error)
        try:
            self.handle.wait(timeout=TIMEOUT)
        except subprocess.TimeoutExpired:
            self.handle.kill()
            self.handle.wait(timeout=TIMEOUT)
        if self.handle.stdout is not None:
            self.handle.stdout.close()
        if self.log is not None:
            self.log.close()

    def sweep(self):
        self.call("search_operations_not_done")
