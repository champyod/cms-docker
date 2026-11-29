#!/usr/bin/env python3

# Contest Management System - http://cms-dev.github.io/
# Copyright © 2011-2016 Luca Wehrstedt <luca.wehrstedt@gmail.com>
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

from dataclasses import dataclass, field
import logging
import os
import sys

from cmscommon import conf_parser
from cmsranking.Logger import add_file_handler


logger = logging.getLogger(__name__)


# Try to find CMS installation root from the venv in which we run
if sys.prefix == "/usr":
    logger.critical("CMS must be run within a Python virtual environment")
    sys.exit(1)

def default_path(name):
    return os.path.join(sys.prefix, name)


@dataclass
class PublicConfig:
    show_id_column: bool = False
    # WHY a shipped default rather than a bare config key: section 13 of the
    # AGPL requires the offer to name the running deployment's own source, and
    # the scoreboard is public and unauthenticated, so an operator who sets
    # nothing must still get a working offer. A fork overrides it under
    # [public] in cms_ranking.toml, so no URL is baked into the page.
    # WHY the same value as project.url in credits.json: two spellings of the
    # fork's own repository would drift, and a credits page advertising a
    # different repository than the source offer would be self-contradictory.
    source_url: str = "https://github.com/champyod/cms-docker"


@dataclass
class Config:
    # Connection.
    bind_address: str = "127.0.0.1"
    http_port: int | None = 8890
    https_port: int | None = None
    https_certfile: str | None = None
    https_keyfile: str | None = None

    # Authentication.
    #
    # WHY no default value here: every literal this pair ever shipped with was a working login in
    # a public repository (F-102/F-309), and an *empty* value would be worse than a wrong one —
    # authorized() in RankingWebServer.py compares by equality, so an empty password authorizes an
    # empty password. The pair comes from the deployment: cms_ranking.toml, or CMS_RANKING_USERNAME
    # and CMS_RANKING_PASSWORD in the environment. Either way it is checked in __post_init__, which
    # refuses to start rather than serving a scoreboard whose login is blank.
    realm_name: str = "Scoreboard"
    username: str = os.environ.get("CMS_RANKING_USERNAME", "")
    password: str = os.environ.get("CMS_RANKING_PASSWORD", "")

    # UI.
    public: PublicConfig = field(default_factory=PublicConfig)

    # Buffers
    buffer_size: int = 100

    log_dir: str = default_path("log/ranking")
    lib_dir: str = default_path("lib/ranking")

    # Optional explicit logo file inside container. When set and the file
    # exists, RankingWebServer serves it for /logo; otherwise it falls back
    # to lib_dir/logo.* + static/img/logo.png. Host-side ./cms config sync
    # copies RANKING_LOGO_PATH into the ranking volume instead, so this field
    # can remain None in most deployments.
    logo_path: str | None = None

    def __post_init__(self):
        # Before anything is created or logged: a server that cannot authenticate must not start,
        # and it must say which key or variable it is missing instead of serving an empty login.
        if not self.username or not self.password:
            raise SystemExit(
                "cms_ranking: the ranking credential is not configured. Set 'username' and "
                "'password' in cms_ranking.toml, or CMS_RANKING_USERNAME and "
                "CMS_RANKING_PASSWORD in the environment; refusing to start a scoreboard whose "
                "write login is blank.")
        os.makedirs(self.lib_dir, exist_ok=True)
        os.makedirs(self.log_dir, exist_ok=True)
        add_file_handler(self.log_dir)


def load_config(config_override: str | None = None) -> Config:
    default_config_file = default_path("etc/cms_ranking.toml")
    config_file = os.environ.get("CMS_RANKING_CONFIG", default_config_file)
    if config_override is not None:
        config_file = config_override
    hint = " (maybe you need to convert it from cms.ranking.conf to cms_ranking.toml?)"
    return conf_parser.parse_config(config_file, Config, hint)
