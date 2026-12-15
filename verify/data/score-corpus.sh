#!/usr/bin/env bash
# R.4.1: capture the Python Sum score type's answers as a corpus.
# The Rust implementation must reproduce this byte for byte; the corpus is the check that can fail.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../.."
readonly OUT="$HERE/score-corpus.json"
readonly CORE_IMAGE="${CMS_CORE_IMAGE:-ghcr.io/champyod/cms-docker-core:major-admin-panel}"

fail() {
  echo "score-corpus: $1" >&2
  exit 2
}

cfg=""
cleanup() {
  rm -f "$cfg"
}
trap cleanup EXIT

make_config() {
  cfg="$(mktemp)"
  chmod 0644 "$cfg"
  awk '/^\[global\]/{print; print "log_dir = \"/tmp/cms-log\""; next} {print}' "$ROOT/config/cms.sample.toml" |
    sed -e "s|secret_key = \"8e045a51e4b102ea803c06f92841a1fb\"|secret_key = \"$(openssl rand -hex 16)\"|" > "$cfg"
}

collect() {
  docker run --rm -v "$ROOT:/work:ro" -v "$cfg:/home/cmsuser/cms/etc/cms.toml" --entrypoint python3 "$CORE_IMAGE" -c '
import json
from types import SimpleNamespace
from cms.grading.scoretypes.Sum import Sum

def run(parameters, public, evaluations, evaluated=True):
    score_type = Sum(parameters, dict(public))
    result = SimpleNamespace(
        evaluated=lambda: evaluated,
        evaluations=[SimpleNamespace(codename=c, outcome=o, text=t,
                                     execution_time=None, execution_memory=None)
                     for c, o, t in evaluations],
    )
    score, testcases, public_score, public_only, _ = score_type.compute_score(result)
    return {
        "parameters": parameters,
        "input_public": public,
        "input_evaluations": evaluations,
        "input_evaluated": evaluated,
        "score": score,
        "public_score": public_score,
        "outcomes": [tc["outcome"] for tc in testcases],
        "public_shapes": sorted(",".join(sorted(tc.keys())) for tc in public_only),
        "testcase_count": len(testcases),
    }

cases = [
    run(1.0, [("t1", True), ("t2", True)], [("t1", 1.0, "ok"), ("t2", 1.0, "ok")]),
    run(2.0, [("t1", True), ("t2", False)], [("t1", 1.0, "ok"), ("t2", 0.0, "fail")]),
    run(1.5, [("t1", False)], [("t1", 0.4, "partial")]),
    run(1.0, [], []),
    run(1.0, [("t1", True)], [("t1", 1.0, "ok")], evaluated=False),
]
print(json.dumps(cases, indent=2, sort_keys=True))
'
}

main() {
  make_config
  mkdir -p "$(dirname "$OUT")"
  collect > "$OUT" || fail "collecting the corpus failed"
  if [[ "$(grep -c '"score"' "$OUT")" -lt 5 ]]; then
    fail "the corpus lost a case"
  fi
  printf 'score-corpus: %s (%s cases)\n' "$OUT" "$(grep -c '"score"' "$OUT")"
}

main "$@"
