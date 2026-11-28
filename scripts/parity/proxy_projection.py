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

"""Compare the real Python proxy oracle with the real cms-proxy binary."""

import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.parse
import uuid

import psycopg2
from psycopg2 import sql

from proxy_rpc import Daemon
from proxy_seed import (CONTEST_ID, RANKING_SQL, SAMPLE, SCHEMA,
                        USERNAME_MIGRATION, seed_rows, write_config)

URL_ENV = "CMS_DB_TEST_URL"
PRECONDITION = ('CMS_DB_TEST_URL must name a scratch database with "test" in its '
                'name; DATABASE_URL is never a fallback')
SECRET = "cutover-parity-rpc-secret"
WAIT_SECONDS = 8.0


class HarnessError(Exception):
    pass


def scratch_url(base_url, database):
    parts = urllib.parse.urlsplit(base_url)
    return urllib.parse.urlunsplit(parts._replace(path="/" + database))


def read_base_url():
    raw = os.environ.get(URL_ENV)
    if not raw:
        raise HarnessError(PRECONDITION)
    parts = urllib.parse.urlsplit(raw)
    name = parts.path.lstrip("/")
    if parts.scheme not in ("postgres", "postgresql") or not parts.hostname:
        raise HarnessError(PRECONDITION + ": malformed URL")
    if "test" not in name.lower():
        raise HarnessError(PRECONDITION + ": database %r is not scratch" % name)
    return raw, parts


def connect(url):
    connection = psycopg2.connect(url)
    connection.autocommit = True
    return connection


def scratch_database(base_url, database, drop=False):
    connection = connect(base_url)
    try:
        action = sql.SQL("DROP DATABASE IF EXISTS") if drop \
            else sql.SQL("CREATE DATABASE")
        force = sql.SQL(" WITH (FORCE)") if drop else sql.SQL("")
        statement = sql.SQL("{} {}{}").format(
            action, sql.Identifier(database), force)
        with connection.cursor() as cursor:
            cursor.execute(statement)
    finally:
        connection.close()


def psql(url, script, work):
    parts = urllib.parse.urlsplit(url)
    endpoint = "%s:%s" % (parts.hostname, parts.port or 5432)
    clean = urllib.parse.urlunsplit((parts.scheme, endpoint, parts.path, "", ""))
    password = urllib.parse.unquote(parts.password or "")
    environment = dict(os.environ, PGPASSWORD=password)
    result = subprocess.run(
        ["psql", "-v", "ON_ERROR_STOP=1", "-q", "-f", script, "-d", clean],
        cwd=work, env=environment, capture_output=True, text=True, check=False)
    if result.returncode != 0:
        raise HarnessError("psql refused %s: %s" % (os.path.basename(script),
                                                    result.stderr.strip()))


def frozen_schema(work):
    lines = []
    with open(SCHEMA, encoding="utf-8") as source:
        for line in source:
            if not line.startswith(("\\restrict", "\\unrestrict")):
                lines.append(line)
    path = os.path.join(work, "schema.sql")
    with open(path, "w", encoding="utf-8") as target:
        target.writelines(lines)
    return path


def username_schema(work):
    lines = []
    with open(USERNAME_MIGRATION, encoding="utf-8") as source:
        for line in source:
            if not line.startswith("CREATE TYPE "):
                lines.append(line)
    path = os.path.join(work, "username.sql")
    with open(path, "w", encoding="utf-8") as target:
        target.writelines(lines)
    return path


def projection_schema(work):
    lines = []
    with open(RANKING_SQL, encoding="utf-8") as manifest:
        paths = [line[2:].strip() for line in manifest if line.startswith("\\i ")]
    for path in paths:
        skipping = False
        with open(path, encoding="utf-8") as source:
            for line in source:
                if line.startswith(("CREATE TYPE ", "CREATE TRIGGER ")):
                    skipping = True
                if not skipping:
                    lines.append(line)
                elif ";" in line:
                    skipping = False
    result = os.path.join(work, "projection.sql")
    with open(result, "w", encoding="utf-8") as target:
        target.writelines(lines)
    return result


def oracle():
    from unittest.mock import patch
    from sqlalchemy import not_
    from cms.db import (Participation, SessionGen, Submission, get_submissions)
    from cms.service.ProxyService import (ProxyExecutor, ProxyService,
                                          write_projection)

    captured = []

    def keep(_service, operation):
        captured.append(operation)

    with patch.object(ProxyService, "enqueue", keep), \
            patch.object(ProxyService, "start_sweeper", lambda *_args: None):
        service = ProxyService(0, contest_id=CONTEST_ID)
        with SessionGen() as session:
            for submission in get_submissions(session, contest_id=CONTEST_ID) \
                    .filter(not_(Participation.hidden)) \
                    .filter(Submission.official).all():
                result = submission.get_result()
                if result is not None and result.scored():
                    for operation in service.operations_for_score(submission):
                        keep(service, operation)
                if submission.tokened():
                    for operation in service.operations_for_token(submission):
                        keep(service, operation)

    data = [dict() for _ in range(ProxyExecutor.TYPE_COUNT)]
    scopes = {}
    for operation in captured:
        data[operation.type_].update(operation.data)
        if operation.scope is not None:
            scopes[ProxyExecutor.RESOURCE_PATHS[operation.type_]] = operation.scope
    batches = [(name, data[index]) for index, name in
               enumerate(ProxyExecutor.RESOURCE_PATHS)
               if data[index] or name in scopes]
    write_projection(batches, "oracle replay", scopes)
    return len(captured)


def dump(url, tables, columns):
    result = {}
    with connect(url) as connection:
        with connection.cursor() as cursor:
            for resource, table in sorted(tables.items()):
                names = [name for name in columns[resource] if name != "updated_at"]
                statement = sql.SQL("SELECT {} FROM {} ORDER BY key").format(
                    sql.SQL(", ").join(map(sql.Identifier, names)),
                    sql.Identifier(table))
                cursor.execute(statement)
                result[table] = [dict(zip(names, row)) for row in cursor.fetchall()]
    return result


def clear(url, tables):
    with connect(url) as connection:
        with connection.cursor() as cursor:
            cursor.execute(sql.SQL("TRUNCATE TABLE {}").format(
                sql.SQL(", ").join(sql.Identifier(table)
                                   for table in sorted(tables.values()))))


def canonical(document):
    text = json.dumps(document, sort_keys=True, separators=(",", ":"), default=str)
    return text, hashlib.sha256(text.encode("utf-8")).hexdigest()


def wait_for_rows(url, expected, tables, columns):
    deadline = time.monotonic() + WAIT_SECONDS
    while time.monotonic() < deadline:
        actual = dump(url, tables, columns)
        if {table: len(rows) for table, rows in actual.items()} == expected:
            return actual
        time.sleep(0.2)
    raise HarnessError("cms-proxy did not reach the oracle row counts")


def report(before, after, operations):
    for table in sorted(before):
        _, hash_left = canonical(before[table])
        _, hash_right = canonical(after[table])
        print("parity: %s python_rows=%d rust_rows=%d python_sha256=%s rust_sha256=%s"
              % (table, len(before[table]), len(after[table]),
                 hash_left, hash_right))
    text_left, document_hash = canonical(before)
    text_right, _ = canonical(after)
    if text_left == text_right:
        print("parity: PASS tables=%d operations=%d sha256=%s"
              % (len(before), operations, document_hash))
        return 0
    for table in sorted(before):
        if before[table] != after[table]:
            print("parity: MISMATCH %s python=%s rust=%s"
                  % (table, before[table], after[table]), file=sys.stderr)
    print("parity: FAIL operations=%d" % operations, file=sys.stderr)
    return 1


def replay(scratch, base_url, database, work):
    config = os.path.join(work, "cms.toml")
    python_url = scratch_url(base_url.replace("postgresql://",
                                              "postgresql+psycopg2://", 1), database)
    write_config(config, python_url, SECRET, SAMPLE)
    os.environ["CMS_CONFIG"] = config
    from cms.service.ranking_projection import COLUMNS, TABLES
    scratch_database(base_url, database)
    psql(scratch, frozen_schema(work), work)
    psql(scratch, username_schema(work), work)
    psql(scratch, projection_schema(work), work)
    seed_rows()
    operations = oracle()
    before = dump(scratch, TABLES, COLUMNS)
    clear(scratch, TABLES)
    return before, TABLES, COLUMNS, operations


def main():
    work = tempfile.mkdtemp(prefix="cms-proxy-parity-")
    daemon = None
    database = ""
    try:
        base_url, _ = read_base_url()
        database = "cms_proxy_test_" + uuid.uuid4().hex[:8]
        before, tables, columns, operations = replay(
            scratch_url(base_url, database), base_url, database, work)
        binary = os.environ.get("CMS_PROXY_BIN", "/home/cmsuser/cms/bin/cms-proxy")
        daemon = Daemon(binary, scratch_url(base_url, database), SECRET,
                        os.path.join(work, "proxy.log"))
        daemon.start()
        daemon.sweep()
        expected = {table: len(rows) for table, rows in before.items()}
        after = wait_for_rows(scratch_url(base_url, database), expected,
                              tables, columns)
        daemon.stop()
        daemon = None
        return report(before, after, operations)
    except Exception as error:
        print("parity: FAIL %s: %s" % (type(error).__name__, error), file=sys.stderr)
        return 2
    finally:
        if daemon is not None:
            daemon.stop()
        if database:
            try:
                scratch_database(os.environ[URL_ENV], database, drop=True)
            except Exception as error:
                print("parity: cleanup failed: %s" % error, file=sys.stderr)
        shutil.rmtree(work, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
