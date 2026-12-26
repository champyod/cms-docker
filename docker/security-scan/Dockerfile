# security-scan — one image for every findings producer of the CMS security feed.
#
# WHY an image of our own instead of three `docker run` invocations: the feed contract
# (docs/SECURITY-FEED.md) accepts exactly one payload shape, and three call sites is three
# places for that shape to drift. trivy and osv-scanner are static Go binaries, so they are
# copied out of their pinned upstream images rather than curled from release tarballs whose
# URLs rot. Renovate's docker manager bumps the three tags below — and, since the pinned-digest
# pass, the three @sha256 digests with them (docs/decisions/image-digest-pinning.md).
#
# Not in this image on purpose: the Diun container itself. It stays upstream
# (crazymax/diun) and posts to the translator this image serves in `diun-bridge` mode.

FROM ghcr.io/aquasecurity/trivy:0.77.0@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36 AS trivy
FROM ghcr.io/google/osv-scanner:v2.8.1@sha256:d643fe87a1690564aad3675d994a2b602b03ac8284f54ee832b2222d0c0c2612 AS osv

FROM alpine:3.22@sha256:49340b346798875b5592e5d420241f2f9cfba5f47e62ebb1446a1b34734e898f

COPY --from=trivy /usr/local/bin/trivy /usr/local/bin/trivy
COPY --from=osv /osv-scanner /usr/local/bin/osv-scanner

# curl + jq ARE the POST path (lib/feed.sh builds the envelope with jq and sends it with
# curl). busybox-extras supplies httpd, which serves the Diun translator as a CGI; the base
# busybox applet set does not include it. ca-certificates is what lets trivy reach ghcr.io
# for the vulnerability database and osv-scanner reach api.osv.dev.
# WHY every package names =<version>: the repository is a live index, so an unpinned add resolves to
# whatever it serves that day and the same commit builds different bytes (F-9001). Base packages
# whose published fixes the image has not picked up (busybox and openssl here) are named too, at
# their fixed versions. Each pin is the version Alpine v3.22 serves for x86_64 and aarch64; one the
# repository no longer serves fails the add.
RUN apk add --no-cache \
      busybox=1.37.0-r24 \
      busybox-binsh=1.37.0-r24 \
      busybox-extras=1.37.0-r24 \
      ca-certificates=20261020-r0 \
      curl=8.14.1-r4 \
      jq=1.8.2-r0 \
      libcrypto3=3.5.10-r0 \
      libssl3=3.5.10-r0 \
      ssl_client=1.37.0-r24 \
      tzdata=2026f-r0

COPY scan.sh /usr/local/bin/security-scan
COPY lib/feed.sh lib/scan-status.sh lib/dpkg-state.sh lib/host-modules.sh lib/dast-report.sh lib/osv.jq lib/trivy.jq lib/diun.jq lib/zap.jq /usr/local/lib/security-feed/
# The CGI has to live under <httpd root>/cgi-bin to be executable by busybox httpd, so it
# is a copy rather than a symlink: httpd resolves the path itself.
COPY lib/diun-cgi.sh /usr/local/lib/security-feed/www/cgi-bin/diun
RUN chmod 0755 /usr/local/bin/security-scan /usr/local/lib/security-feed/www/cgi-bin/diun \
    && printf 'ok\n' > /usr/local/lib/security-feed/www/healthz

ENV SECURITY_SCAN_LIB=/usr/local/lib/security-feed \
    TRIVY_CACHE_DIR=/var/cache/security-scan/trivy

ENTRYPOINT ["/usr/local/bin/security-scan"]
CMD ["help"]
