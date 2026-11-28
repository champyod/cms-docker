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

"""Render the oracle config and seed one cutover contest through CMS models."""

import os
import re
from datetime import datetime
from pathlib import Path

CONTEST_ID = 7002
SOURCE = "/home/cmsuser/src"
SAMPLE = SOURCE + "/config/cms.sample.toml"
SCHEMA = os.environ.get("CMS_SCHEMA", SOURCE + "/dev/fixtures/cms_schema.sql")
RANKING_SQL = SOURCE + "/scripts/parity/proxy_projection.sql"
USERNAME_MIGRATION = (SOURCE + "/admin-panel/prisma/migrations/"
                      "20261010000000_contestant_username_config/migration.sql")
OTHER_CONTEST_ID = 7003
TASK_ID = 801
DATASET_ID = 901
START = datetime(2020, 1, 1, 9, 0, 0)
SCORED_AT = datetime(2020, 1, 1, 9, 31, 0)
TOKEN_AT = datetime(2020, 1, 1, 9, 45, 0)
STOP = datetime(2030, 1, 1, 0, 0, 0)
ANALYSIS = datetime(2030, 1, 2, 0, 0, 0)

SUBMISSIONS = (
    (10, 501, False, True),
    (20, 501, False, False),
    (30, 503, True, False),
    (40, 502, True, True),
    (50, 504, True, True),
    (60, 505, True, True),
    (70, 501, True, True),
)


def write_config(path, database_url, rpc_secret, sample):
    text = Path(sample).read_text(encoding="utf-8")
    text = re.sub(r'(?m)^url = "[^"]*"$', 'url = "%s"' % database_url, text, count=1)
    text = re.sub(r'(?m)^secret_key = "[^"]*"$',
                  'secret_key = "%s"' % rpc_secret, text, count=1)
    text = re.sub(r"(?m)^\[rpc\]$", "[rpc]\nsecret = \"%s\"" % rpc_secret, text, count=1)
    Path(path).write_text(text, encoding="utf-8")


def _identified(instance, **ids):
    for name, value in ids.items():
        setattr(instance, name, value)
    return instance


def _contest(contest_id, name, active):
    from cms.db import Contest

    return _identified(Contest(
        name=name, description="Cutover Contest %d" % contest_id,
        start=START, stop=STOP, analysis_enabled=False,
        analysis_start=ANALYSIS, analysis_stop=ANALYSIS,
        ip_restriction=False, is_active=active, score_precision=2,
    ), id=contest_id)


def _submission(submission_id, participation, task, official, scored, tokened):
    from cms.db import Submission, SubmissionResult, Token

    submission = _identified(Submission(
        opaque_id=submission_id, participation=participation,
        task=task, timestamp=START, language="C++20 / g++", comment="",
        official=official,
    ), id=submission_id)
    if scored:
        submission.results.append(_identified(SubmissionResult(
            compilation_outcome="ok", compilation_text=[],
            compilation_tries=1, evaluation_outcome="ok", evaluation_tries=1,
            score=100.0, score_details={"score": 100.0}, scored_at=SCORED_AT,
            public_score=100.0, public_score_details={"score": 100.0},
            ranking_score_details=["ok"],
        ), dataset_id=DATASET_ID))
    if tokened:
        submission.token = _identified(
            Token(timestamp=TOKEN_AT), id=100 + submission_id)
    return submission


def seed_rows():
    from cms.db import ContestTask, Dataset, SessionGen, Task, Testcase
    with SessionGen() as session:
        contest = _contest(CONTEST_ID, "cutover", True)
        other = _contest(OTHER_CONTEST_ID, "other_cutover", False)
        session.add_all([contest, other])
        task = _identified(Task(
            name="sum_task", title="Sum Task",
            submission_format=["solution.%l"],
            allowed_languages=["C++20 / g++"],
        ), id=TASK_ID)
        session.add(task)
        session.flush()
        dataset = _identified(Dataset(
            task=task, description="Batch dataset",
            task_type="Batch", task_type_parameters=["alone", ["", ""], "diff"],
            score_type="Sum", score_type_parameters=50,
        ), id=DATASET_ID)
        session.add(dataset)
        session.flush()
        task.active_dataset = dataset
        session.add(ContestTask(contest=contest, task=task, num=0))
        session.add_all([
            _identified(Testcase(dataset=dataset, codename="t1", public=True,
                                 input="x", output="x"), id=1),
            _identified(Testcase(dataset=dataset, codename="t2", public=False,
                                 input="x", output="x"), id=2),
        ])
        _people(session, contest, other)
        _submissions(session, task)
        session.commit()


def _people(session, contest, other):
    from cms.db import Participation, Team, User
    from cmscommon.crypto import hash_password

    session.add(_identified(
        Team(code="blue_team", name="Blue Team", registerable=False), id=201))
    users = {
        number: _identified(User(
            username=name, password=hash_password(name),
            first_name=name.title(), last_name="User"), id=number)
        for number, name in ((101, "visible_user"), (102, "hidden_user"),
                             (103, "token_user"), (104, "unofficial_user"),
                             (105, "other_user"))
    }
    session.add_all(users.values())
    session.flush()
    for number in (501, 502, 503, 504):
        session.add(_identified(Participation(
            contest=contest, user=users[number - 400], hidden=number == 502,
        ), id=number, team_id=201 if number == 501 else None))
    session.add(_identified(
        Participation(contest=other, user=users[105], hidden=False), id=505))
    session.flush()


def _submissions(session, task):
    from cms.db import Participation

    for submission_id, participation_id, tokened, scored in SUBMISSIONS:
        session.add(_submission(
            submission_id, Participation.get_from_id(participation_id, session),
            task, official=submission_id != 50, scored=scored, tokened=tokened))
