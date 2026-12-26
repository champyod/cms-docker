# Use Node.js for deterministic Next.js builds (avoids Bun runtime crashes in buildx)
# WHY the digest: Node 20 went EOL on 2026-03-24 — the 2026-10-21 security release shipped
# fixes for 26.x/24.x/22.x only and EOL lines are affected by every one of them. 24 is the
# active LTS (fixes to 2028-04). The readable tag stays for humans; the digest is what fixes
# the bits, because a floating `node:20-bookworm-slim` can change under a build with no PR.
FROM node:24-bookworm-slim@sha256:55fb5f5a527ea2c5c4a95f963e48ef90aa38c7b346054fdc8ee9957a2b55d205 AS base
WORKDIR /app

# WHY bun + frozen lockfile: the committed bun.lock is the tree `bun audit`
# verifies — a pnpm --no-frozen-lockfile install could silently drift from it.
# Bun's installer needs curl, unzip and certificates.
#
# WHY bun is installed at a pinned version: an unpinned `curl https://bun.com/install | bash`
# installs whatever bun is current at build time, so two builds of the same commit can carry
# different runtimes and a bun advisory is neither reliably fixed nor reliably absent. The
# version argument pins the release; the lockfile it installs from is already committed.
RUN apt-get update \
 && apt-get install -y --no-install-recommends curl ca-certificates unzip \
 && rm -rf /var/lib/apt/lists/* \
 && curl -fsSL https://bun.com/install | bash -s "bun-v1.4.2"
ENV BUN_INSTALL="/root/.bun"
ENV PATH="${BUN_INSTALL}/bin:${PATH}"

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

# Copy source code
COPY . .

# Build the thin React shell
RUN bun run build

# Production image, copy all the files and run next
FROM node:24-bookworm-slim@sha256:55fb5f5a527ea2c5c4a95f963e48ef90aa38c7b346054fdc8ee9957a2b55d205 AS release

# Install Docker CLI, make and python3 to allow managing containers, running make
# commands, and running `make env` (./cms config sync) from inside the container.
# WHY --no-install-recommends would otherwise drop curl's ca-certificates recommend,
# which the docker install below needs for HTTPS, so list it explicitly.
# WHY the upgrade: the Debian slim base lags the point releases that are
# already published, and the image scan reads what ships — libcap2, libgnutls30 and
# libpcre2-8-0 all had fixes available that the base image had not picked up. Taking
# them here means the image carries today's security updates instead of waiting for
# upstream to rebuild, and it runs before the docker install so only base-image
# packages are in scope for it.
#
# WHY pinned package versions instead of `curl https://get.docker.com | sh`: the
# convenience script installs whatever version the channel serves that day, so two
# builds of the same commit can carry different clients — the same reasoning as the
# bun pin above. Measured 2026-11-08: with no commit touching this file since
# 2026-10-25, a rebuild moved the bundled Compose plugin from 5.6.0 (x/net 0.58.0,
# the version the waiver export names) to 5.7.0 (x/net 0.60.0), and the image scan
# went from three waivered findings to a fourth (CVE-2026-78661) nobody had waived.
# The script also cannot pin its own plugins — it installs `docker-compose-plugin`
# unversioned even when `--version` is passed — so the repo is addressed directly.
# The apt key is pinned by digest for the same reason a base image is: a key that can
# change silently is a signature nobody checked.
#
# WHY only the CLI, not the engine: this stage never runs a daemon — the panel drives
# the host's dockerd over a mounted socket. `get.docker.com` brought dockerd (108 MB),
# containerd (43 MB), runc and docker-proxy anyway, plus the buildx/model/rootless
# plugins the previous version of this file deleted afterwards. Installing the CLI
# alone leaves nothing to delete and no daemon to scan.
ARG DOCKER_CLI_VERSION=5:29.10.0-1~debian.12~bookworm
ARG COMPOSE_VERSION=5.8.0-1~debian.12~bookworm
ARG DOCKER_GPG_DIGEST=1500c1f56fa9e26b9b8f42452a553675796ade0807cdce11975eb98170b3a570
RUN apt-get update && \
    apt-get -y dist-upgrade && \
    apt-get install -y --no-install-recommends ca-certificates curl make python3 && \
    install -m 0755 -d /etc/apt/keyrings && \
    curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc && \
    echo "${DOCKER_GPG_DIGEST}  /etc/apt/keyrings/docker.asc" | sha256sum -c - && \
    chmod a+r /etc/apt/keyrings/docker.asc && \
    echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian bookworm stable" \
      > /etc/apt/sources.list.d/docker.list && \
    apt-get update && \
    apt-get install -y --no-install-recommends \
      "docker-ce-cli=${DOCKER_CLI_VERSION}" \
      "docker-compose-plugin=${COMPOSE_VERSION}" && \
    rm -rf /var/lib/apt/lists/*

# WHY: the panel runs `make env` (./cms config sync) inside this container, and
# scripts/__inject_config.sh shells out to python3 via a heredoc. A missing
# interpreter or stdlib module would otherwise only surface as a failed monitor
# restart on a live deployment. Emulate the heredoc (python3 reading its program
# from stdin) and resolve the exact stdlib imports the script uses.
RUN python3 --version \
 && printf 'import os, re, json\nimport urllib.parse\nfrom pathlib import Path\nPath("/tmp/cms-python-guard").write_text("ok")\nassert Path("/tmp/cms-python-guard").read_text() == "ok"\n' | python3 \
 && rm -f /tmp/cms-python-guard

# WHY npm goes: this stage installs its dependencies with bun and starts the server
# with `node server.js`, and nothing in the image invokes npm — not the Makefile, not
# `cms`, not the panel. It is here only because the Node base image carries it, and
# its bundled dependency tree is a large surface whose advisories are not ours to
# patch, so it is removed rather than scanned forever.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

WORKDIR /app

ENV NODE_ENV=production

# Copy built assets
COPY --from=base /app/public ./public
COPY --from=base /app/.next/standalone ./
COPY --from=base /app/.next/static ./.next/static

# Unprivileged runtime: compose grants the host docker group (group_add) so the
# node user can still reach the mounted socket, and the cache dir must be
# writable for Next's lazy cache writes.
# WHY the ranking dir: a fresh `cms-ranking-data` named volume is seeded from this
# image path, so declaring it node:node is what lets the unprivileged panel write
# the uploaded logo there instead of hitting EACCES.
RUN mkdir -p /app/.next/cache /var/local/lib/cms/ranking \
 && chown -R node:node /app/.next /var/local/lib/cms/ranking
USER node

# Expose port (Next.js defaults to 3000)
EXPOSE 3000

ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

CMD ["node", "server.js"]
