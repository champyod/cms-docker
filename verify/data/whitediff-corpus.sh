#!/usr/bin/env bash
# R.4.2: capture the Python white diff's answers, and the OutputOnly branches that need no
# sandbox. The Rust port must reproduce the outcome, the contestant text and the admin text for
# every case; the corpus is the check that can fail.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../.."
readonly OUT="$HERE/whitediff-corpus.json"
readonly CORE_IMAGE="${CMS_CORE_IMAGE:-ghcr.io/champyod/cms-docker-core:major-admin-panel}"

fail() {
  echo "whitediff-corpus: $1" >&2
  exit 2
}

cfg=""
tmp=""
cleanup() {
  rm -f "$cfg" "$tmp"
}
trap cleanup EXIT

make_config() {
  cfg="$(mktemp)"
  chmod 0644 "$cfg"
  awk '/^\[global\]/{print; print "log_dir = \"/tmp/cms-log\""; next} {print}' "$ROOT/config/cms.sample.toml" |
    sed -e "s|secret_key = \"8e045a51e4b102ea803c06f92841a1fb\"|secret_key = \"$(openssl rand -hex 16)\"|" > "$cfg"
}

read -r -d '' DRIVE <<'PY' || true
import base64, io, json
from types import SimpleNamespace
from cms.grading.steps.whitediff import white_diff_fobj_step
from cms.grading.tasktypes.OutputOnly import OutputOnly

def b64(value):
    return base64.b64encode(value).decode()

cases = [
    ("identical", b"hello\n", b"hello\n"),
    ("whitespace-run", b"a   b\n", b"a\tb\n"),
    ("trailing-blank-lines", b"x\n\n \n", b"x\n"),
    ("crlf", b"a\r\nb\r\n", b"a\nb\n"),
    ("tab-vt-ff", b"a\x0bb\x0cc\n", b"a b c\n"),
    ("empty-both", b"", b""),
    ("too-long", b"x\ny\n", b"x\n"),
    ("too-short", b"x\n", b"x\ny\n"),
    ("wrong-number", b"1 2\n", b"1 3\n"),
    ("long-line", b"aaaa" + b"b" * 120 + b"\n", b"aaaa" + b"c" * 120 + b"\n"),
    ("long-line-both-shapes", b"z" * 130 + b"\n" + b"tail\n", b"z" * 130 + b"\n" + b"other\n"),
    ("nul-byte", b"a\x00b\n", b"a\x00c\n"),
    ("invalid-utf8", b"caf\xff\n", b"caf\xfe\n"),
    ("utf8-text", "h\u00e9llo\n".encode(), b"hallo\n"),
    ("only-blank", b"  \n\t\n", b"\n"),
    ("first-line-differs", b"1 1\n2 2\n", b"1 1\n2 3\n"),
    ("no-trailing-newline", b"7", b"7"),
    ("missing-trailing-newline-wrong", b"7", b"8"),
]

out = {"diff": [], "outputonly": []}
for name, user, correct in cases:
    outcome, text, admin_text = white_diff_fobj_step(
        io.BytesIO(user), io.BytesIO(correct))
    out["diff"].append({
        "name": name,
        "user": b64(user),
        "correct": b64(correct),
        "outcome": outcome,
        "text": text,
        "admin_text": admin_text,
    })

for name, files in [("no-file", {}),
                    ("other-testcase-only", {"output_001.txt": None})]:
    job = SimpleNamespace(
        files=files, operation=SimpleNamespace(testcase_codename="023"))
    OutputOnly(["diff"]).evaluate(job, None)
    out["outputonly"].append({
        "name": name,
        "testcase": "023",
        "files": sorted(files),
        "success": job.success,
        "outcome": job.outcome,
        "text": job.text,
        "plus": job.plus,
    })

print(json.dumps(out, indent=2, sort_keys=True))
PY

make_config
tmp="$(mktemp)"
docker run --rm -v "$ROOT:/work:ro" -v "$cfg:/home/cmsuser/cms/etc/cms.toml" \
  --entrypoint python3 "$CORE_IMAGE" -c "$DRIVE" > "$tmp" || fail "capture failed"
mv "$tmp" "$OUT"
tmp=""
printf 'whitediff-corpus: %s diff cases, %s outputonly cases in %s\n' \
  "$(grep -c '"correct"' "$OUT")" "$(grep -c '"plus"' "$OUT")" "$OUT"
