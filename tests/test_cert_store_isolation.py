#!/usr/bin/env python3
"""Guard: the internet-facing nginx may read certificates, never write them or
reach the DNS provider credential.

WS-110 is closed by three moves that only hold together: the proxy's certificate
mount becomes read-only, the one-time stand-in certificate moves to a service that
runs before it and exits, and the provider token leaves the tree the proxy can
read. Any one of these silently regressing reopens the finding — a read-write
mount lets the published process rewrite what it serves, and a token back in the
store is DNS control one proxy compromise away.

Parsed structurally rather than with a YAML library because the claim is about
what the file declares; compose interpolation means a parsed form depends on the
host's environment.
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

COMPOSE = Path(__file__).resolve().parents[1] / "docker-compose.domain.yml"
PROXY = "grader-nginx-proxy"
BOOTSTRAP = "cert-bootstrap"
CERTBOT = "certbot"
STORE = "/etc/letsencrypt"
CREDS = "/etc/acme-credentials"

_SERVICE = re.compile(r"^  ([a-zA-Z][a-zA-Z0-9_-]*):\s*$")


def blocks(text: str) -> dict[str, str]:
    """Map service name -> its body, up to the next two-space key."""
    lines = text.splitlines()
    out: dict[str, str] = {}
    starts = [(i, m.group(1)) for i, line in enumerate(lines) if (m := _SERVICE.match(line))]
    for n, (i, name) in enumerate(starts):
        end = starts[n + 1][0] if n + 1 < len(starts) else len(lines)
        out[name] = "\n".join(lines[i:end])
    return out


def volume_entries(body: str) -> list[str]:
    """The host:container entries under `volumes:` in one service block."""
    entries: list[str] = []
    inside = False
    for line in body.splitlines():
        stripped = line.strip()
        if stripped == "volumes:":
            inside = True
            continue
        if inside:
            if stripped.startswith("- "):
                entries.append(stripped[2:].strip())
            elif stripped and not stripped.startswith("#") and (len(line) - len(line.lstrip())) <= 4:
                inside = False
    return entries


def entry_for(entries: list[str], target: str) -> str | None:
    for e in entries:
        parts = e.split(":")
        if len(parts) >= 2 and parts[1] == target:
            return e
    return None


class CertStoreIsolationTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.text = COMPOSE.read_text()
        cls.svc = blocks(cls.text)

    def body(self, name: str) -> str:
        """The service block, or a failure naming what is missing."""
        self.assertIn(name, self.svc, f"service {name} missing from docker-compose.domain.yml")
        return self.svc[name]

    def test_proxy_mounts_the_cert_store_read_only(self) -> None:
        entry = entry_for(volume_entries(self.body(PROXY)), STORE)
        self.assertIsNotNone(entry, "the proxy no longer mounts certificates at all")
        assert entry is not None
        self.assertTrue(
            entry.endswith(":ro"),
            f"the published proxy must read the cert store, not write it: {entry}",
        )

    def test_proxy_does_not_sign_certificates(self) -> None:
        body = self.body(PROXY)
        self.assertNotIn("openssl req", body, "the proxy must not create certificates")
        self.assertNotIn("mkdir -p \"/etc/letsencrypt", body, "the proxy must not write into the store")

    def test_the_bootstrap_runs_first_and_exits(self) -> None:
        bootstrap = self.body(BOOTSTRAP)
        self.assertIn('restart: "no"', bootstrap, "the bootstrap must not restart on a loop")
        self.assertIn("exit 0", bootstrap, "the bootstrap must terminate so the proxy can start")
        entry = entry_for(volume_entries(bootstrap), STORE)
        self.assertIsNotNone(entry)
        assert entry is not None
        self.assertFalse(entry.endswith(":ro"), "the bootstrap is the one writer and needs write access")

    def test_proxy_waits_for_the_bootstrap(self) -> None:
        body = self.body(PROXY)
        self.assertIn("depends_on:", body)
        self.assertIn(BOOTSTRAP, body, "the proxy must depend on the bootstrap")
        self.assertIn(
            "condition: service_completed_successfully", body,
            "a start-order that is not an exit status lets nginx boot with no certificate",
        )

    def test_the_provider_credential_is_outside_the_store(self) -> None:
        certbot = self.body(CERTBOT)
        self.assertIn("ACME_CREDENTIALS_PATH", certbot, "certbot must read credentials from the declared path")
        self.assertNotIn(
            f"{STORE}/$$ACME_DNS_PROVIDER.ini", certbot,
            "the provider ini must not be read from the certificate store the proxy can see",
        )
        entry = entry_for(volume_entries(certbot), CREDS)
        self.assertIsNotNone(entry, "certbot no longer mounts the credentials directory")
        assert entry is not None
        self.assertTrue(entry.endswith(":ro"), f"certbot only needs to read the token: {entry}")

    def test_the_proxy_cannot_reach_the_provider_credential(self) -> None:
        self.assertIsNone(
            entry_for(volume_entries(self.body(PROXY)), CREDS),
            "the published proxy must not mount the DNS provider credentials",
        )


if __name__ == "__main__":
    unittest.main(verbosity=2)
