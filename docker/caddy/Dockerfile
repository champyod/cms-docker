# syntax=docker/dockerfile:1
# Custom Caddy 2.11.7 edge build: CrowdSec LAPI bouncer + inline AppSec + per-IP rate limits.
ARG CADDY_VERSION=2.11.7
ARG CROWDSEC_BOUNCER_VERSION=v0.15.2
ARG RATELIMIT_VERSION=v0.1.0

FROM caddy:2.11.7-builder-alpine@sha256:95a5e7e2692b5eb9545aadc5b90a39f6f509bee59c9508a493f83ee902eaef63 AS builder

ARG CADDY_VERSION
ARG CROWDSEC_BOUNCER_VERSION
ARG RATELIMIT_VERSION

RUN xcaddy build "v${CADDY_VERSION}" \
    --with "github.com/hslatman/caddy-crowdsec-bouncer/http@${CROWDSEC_BOUNCER_VERSION}" \
    --with "github.com/hslatman/caddy-crowdsec-bouncer/appsec@${CROWDSEC_BOUNCER_VERSION}" \
    --with "github.com/mholt/caddy-ratelimit@${RATELIMIT_VERSION}" \
 && caddy version \
 && caddy list-modules | grep -qx 'crowdsec' \
 && caddy list-modules | grep -qx 'http.handlers.crowdsec' \
 && caddy list-modules | grep -qx 'http.handlers.appsec' \
 && caddy list-modules | grep -qx 'http.handlers.rate_limit'

FROM caddy:2.11.7-alpine@sha256:e70b164da81ef698b3ad19af799ea6086ce6d9e48ed4079eb9fe26f6fbf14ee5

COPY --from=builder /usr/bin/caddy /usr/bin/caddy

RUN addgroup -S -g 10001 caddy \
 && adduser -S -D -H -u 10001 -G caddy caddy \
 && mkdir -p /data /config /var/log/caddy /etc/caddy \
 && chown -R 10001:10001 /data /config /var/log/caddy \
 && setcap -r /usr/bin/caddy \
 && test -z "$(getcap /usr/bin/caddy 2>/dev/null)"

EXPOSE 8080 8443
USER 10001:10001

ENTRYPOINT ["caddy"]
CMD ["run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
