#!/usr/bin/env bash
# R.5: capture the three group score types (GroupMin, GroupMul, GroupThreshold) as a corpus.
# The corpus carries inputs and the full Python output, including per-subtask fractions, because
# the public-score rule can only be read off real answers, not guessed.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../.."
readonly OUT="$HERE/score-group-corpus.json"
readonly CORE_IMAGE="${CMS_CORE_IMAGE:-ghcr.io/champyod/cms-docker-core:major-admin-panel}"

cfg=""
cleanup() {
  rm -f "$cfg"
}
trap cleanup EXIT

fail() {
  echo "score-group-corpus: $1" >&2
  exit 2
}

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
from cms.grading.scoretypes.GroupMin import GroupMin
from cms.grading.scoretypes.GroupMul import GroupMul
from cms.grading.scoretypes.GroupThreshold import GroupThreshold

def run(cls, params, public, evals):
    st = cls(params, dict(public))
    res = SimpleNamespace(
        evaluated=lambda: True,
        evaluations=[SimpleNamespace(codename=c, outcome=o, text=[], execution_time=None,
                                     execution_memory=None,
                                     dataset=SimpleNamespace(time_limit=None))
                     for c, o in evals],
        submission=SimpleNamespace(task=SimpleNamespace(score_precision=1)),
    )
    score, subtasks, public_score, public_subtasks, ranking = st.compute_score(res)
    return {
        "parameters": params,
        "input_public": public,
        "input_evaluations": evals,
        "score_precision": 1,
        "score": score,
        "public_score": public_score,
        "fractions": [task.get("score_fraction") for task in subtasks],
        "max_scores": [task.get("max_score") for task in subtasks],
        "subtask_scores": [task.get("score") for task in subtasks],
        "ranking": ranking,
        "public_subtask_idx": [task.get("idx") for task in public_subtasks],
    }

fixtures = [
    ([["1", True], ["2", False], ["3", False]], [["1", 1.0], ["2", 0.5], ["3", 1.0]]),
    ([["1", True], ["2", True], ["3", True]], [["1", 1.0], ["2", 1.0], ["3", 1.0]]),
    ([["1", True], ["2", False]], [["1", 0.5], ["2", 0.25]]),
]
groups = {
    "GroupMin": (GroupMin, [[[2.0, 2], [3.0, 1]], [[1.0, 3]], [[2.0, 2]]]),
    "GroupMul": (GroupMul, [[[2.0, 2], [3.0, 1]], [[1.0, 3]], [[2.0, 2]]]),
    "GroupThreshold": (GroupThreshold, [[[2.0, 2, 0.5], [3.0, 1, 1.0]], [[1.0, 3, 1.0]], [[2.0, 2, 0.5]]]),
}
out = {}
for name, (cls, params) in groups.items():
    out[name] = [run(cls, p, f[0], f[1]) for p, f in zip(params, fixtures)]
print(json.dumps(out, indent=2, default=str))
'
}

main() {
  make_config
  collect > "$OUT" || fail "collecting the corpus failed"
  if [[ "$(grep -c '"score"' "$OUT")" -lt 9 ]]; then
    fail "the corpus lost a case"
  fi
  printf 'score-group-corpus: %s (%s cases)\n' "$OUT" "$(grep -c '"score"' "$OUT")"
}

main "$@"
