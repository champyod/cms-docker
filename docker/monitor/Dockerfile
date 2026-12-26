FROM alpine:3.22@sha256:49340b346798875b5592e5d420241f2f9cfba5f47e62ebb1446a1b34734e898f

# Install dependencies:
# bash: for the script.
# curl: for discord webhook.
# docker-cli: to check docker status.
# procps: for free, uptime, etc.
# postgresql-client: for CSV exports.
# bc: for calculations in backup script.
# jq: for JSON parsing of container config.
# python3: manifest.json entries, where kind and the table list are written.
# docker-cli is pinned: __monitor.sh runs only inside this container and shells out
# to this bundled CLI, so an unpinned package would let the CLI version (and the
# behaviour of the --format verbs the script uses) change silently on rebuild.
# Pinned version verified against the Alpine v3.22 community index for both x86_64
# and aarch64 (docker-cli 28.3.3-r5, built from docker 28.3.3). To re-resolve after
# a base-image bump: curl -s https://dl-cdn.alpinelinux.org/alpine/v3.22/community/x86_64/APKINDEX.tar.gz | tar -xzO APKINDEX | awk -v RS='' '/\nP:docker-cli\n/'
# WHY every package names =<version>: the repository is a live index, so an unpinned add resolves to
# whatever it serves that day and the same commit builds different bytes (F-9001). Base packages
# whose published fixes the image has not picked up (busybox and openssl here) are named too, at
# their fixed versions, so those upgrades are as pinned as the rest. `procps` and
# `postgresql-client` are virtual names that cannot carry a pin, so the providers apk resolves are
# named instead: procps-ng (its only provider) and the newest client in main (postgresql17-client).
RUN apk add --no-cache \
      bash=5.2.37-r0 \
      busybox=1.37.0-r24 \
      busybox-binsh=1.37.0-r24 \
      curl=8.14.1-r4 \
      docker-cli=28.3.3-r5 \
      libcrypto3=3.5.10-r0 \
      libssl3=3.5.10-r0 \
      procps-ng=4.0.4-r3 \
      postgresql17-client=17.12-r0 \
      bc=1.08.2-r0 \
      jq=1.8.2-r0 \
      python3=3.12.16-r0 \
      ssl_client=1.37.0-r24

# We copy the script from the context (repo root)
COPY scripts/__monitor.sh /usr/local/bin/monitor.sh
COPY scripts/__backup.sh /usr/local/bin/cms-backup.sh
# WHY: cms-backup.sh sources ${SCRIPT_DIR}/__lib/common.sh and SCRIPT_DIR is
# /usr/local/bin here, so the lib has to land beside the scripts or the source
# fails and every backup cycle aborts.
COPY scripts/__lib /usr/local/bin/__lib

# a+rX grants the runtime user read access, and X only to directories, so
# the lib is traversable without depending on the build context's file modes.
RUN chmod +x /usr/local/bin/monitor.sh /usr/local/bin/cms-backup.sh \
    && chmod -R a+rX /usr/local/bin/__lib

# Non-root runtime. Read-only mounts stay readable (/host:ro is world-readable),
# but backups are written through the bind mount at /app/backups, so the uid has
# to equal the owner of the host backup tree or every write is denied. The Docker
# socket is owned by the host "docker" group, so the compose file (owned
# elsewhere) must grant that GID to this container:
#   group_add:
#     - "999"  # host docker GID: stat -c %g /var/run/docker.sock
# DOCKER_UID is a build arg so a box whose backups belong to another uid needs no
# source change; the default keeps hosts that already own uid 1000 unchanged.
ARG DOCKER_UID=1000
RUN addgroup -g ${DOCKER_UID} monitor \
    && adduser -D -u ${DOCKER_UID} -G monitor monitor

WORKDIR /app

RUN chown -R monitor:monitor /app

USER monitor

# Run in daemon mode
CMD ["/usr/local/bin/monitor.sh", "-d"]
