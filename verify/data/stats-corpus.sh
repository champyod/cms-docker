#!/usr/bin/env bash
# R.5.3: capture the Python stats step's answers. The sanitising of captured output and the merge
# rule decide what a submission's stored time, memory and verdict text are, so the Rust port must
# reproduce them exactly; the corpus is the check that can fail.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../.."
readonly OUT="$HERE/stats-corpus.json"
readonly CORE_IMAGE="${CMS_CORE_IMAGE:-ghcr.io/champyod/cms-docker-core:major-admin-panel}"

fail() {
  echo "stats-corpus: $1" >&2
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
import base64, json
from cms.grading.steps.stats import execution_stats, merge_execution_stats


class FakeSandbox:
    def __init__(self, time, wall, memory, status, signal=None,
                 stdout=b"", stderr=b""):
        self._time = time
        self._wall = wall
        self._memory = memory
        self._status = status
        self._signal = signal
        self._files = {"stdout.txt": stdout, "stderr.txt": stderr}
        self.stdout_file = "stdout.txt"
        self.stderr_file = "stderr.txt"

    def get_execution_time(self):
        return self._time

    def get_execution_wall_clock_time(self):
        return self._wall

    def get_memory_used(self):
        return self._memory

    def get_exit_status(self):
        return self._status

    def get_killing_signal(self):
        return self._signal

    def get_file_to_string(self, filename):
        return self._files[filename]


def b64(value):
    return base64.b64encode(value).decode()


def sandbox_in(box):
    return {"time": box["time"], "wall": box["wall"], "memory": box["memory"],
            "status": box["status"], "signal": box["signal"],
            "stdout": b64(box["stdout"]), "stderr": b64(box["stderr"])}


stat_cases = [
    {"name": "ok-plain", "collect": True,
     "sandbox": {"time": 0.25, "wall": 0.4, "memory": 1024, "status": "ok",
                 "signal": None, "stdout": b"hello\n", "stderr": b""}},
    {"name": "no-numbers", "collect": False,
     "sandbox": {"time": None, "wall": None, "memory": None, "status": "ok",
                 "signal": None, "stdout": b"", "stderr": b""}},
    {"name": "signal", "collect": True,
     "sandbox": {"time": 0.1, "wall": 0.2, "memory": 2048, "status": "signal",
                 "signal": 11, "stdout": b"", "stderr": b""}},
    {"name": "control-chars", "collect": True,
     "sandbox": {"time": 1.0, "wall": 1.0, "memory": 0, "status": "ok",
                 "signal": None, "stdout": b"\x01\x07a\x7fb\xc0\xc1 end  \n",
                 "stderr": b"\x0b\x0c\n"}},
    {"name": "invalid-utf8", "collect": True,
     "sandbox": {"time": 0.5, "wall": 0.5, "memory": 512, "status": "ok",
                 "signal": None, "stdout": b"caf\xff\xfe\n", "stderr": b"\xff"}},
    {"name": "unicode-kept", "collect": True,
     "sandbox": {"time": 0.5, "wall": 0.5, "memory": 512, "status": "ok",
                 "signal": None, "stdout": "héllo\n".encode(), "stderr": b"  \t\n"}},
]

out = {"stats": [], "merge": []}
for case in stat_cases:
    box = case["sandbox"]
    sandbox = FakeSandbox(box["time"], box["wall"], box["memory"], box["status"],
                          box["signal"], box["stdout"], box["stderr"])
    stats = execution_stats(sandbox, collect_output=case["collect"])
    out["stats"].append({"name": case["name"], "collect": case["collect"],
                         "sandbox": sandbox_in(box),
                         "result": {k: stats.get(k) for k in
                                    ("execution_time", "execution_wall_clock_time",
                                     "execution_memory", "exit_status", "signal",
                                     "stdout", "stderr")}})
    out["stats"][-1]["result"] = {k: v for k, v in out["stats"][-1]["result"].items()
                                  if v is not None}

base = {"execution_time": 0.5, "execution_wall_clock_time": 0.6,
        "execution_memory": 1000, "exit_status": "ok"}
merge_cases = [
    {"name": "both-ok-concurrent", "first": base, "concurrent": True,
     "second": {"execution_time": 0.25, "execution_wall_clock_time": 0.7,
                "execution_memory": 500, "exit_status": "ok"}},
    {"name": "both-ok-sequential", "first": base, "concurrent": False,
     "second": {"execution_time": 0.25, "execution_wall_clock_time": 0.7,
                "execution_memory": 500, "exit_status": "ok"}},
    {"name": "null-times", "first": {"execution_time": None,
                                     "execution_wall_clock_time": None,
                                     "execution_memory": None, "exit_status": "ok"},
     "concurrent": True,
     "second": {"execution_time": 0.1, "execution_wall_clock_time": 0.2,
                "execution_memory": 300, "exit_status": "ok"}},
    {"name": "second-signal", "first": base, "concurrent": True,
     "second": {"execution_time": 0.1, "execution_wall_clock_time": 0.2,
                "execution_memory": 0, "exit_status": "signal", "signal": 9}},
    {"name": "first-timeout", "first": {"execution_time": 2.0,
                                        "execution_wall_clock_time": 2.0,
                                        "execution_memory": 10,
                                        "exit_status": "timeout"},
     "concurrent": True,
     "second": {"execution_time": 0.1, "execution_wall_clock_time": 0.2,
                "execution_memory": 0, "exit_status": "ok"}},
    {"name": "outputs-joined", "first": dict(base, stdout="first out"),
     "concurrent": True,
     "second": {"execution_time": 0.1, "execution_wall_clock_time": 0.2,
                "execution_memory": 0, "exit_status": "ok", "stderr": "second err"}},
]

for case in merge_cases:
    merged = merge_execution_stats(case["first"], case["second"], case["concurrent"])
    out["merge"].append({"name": case["name"], "first": case["first"],
                         "second": case["second"], "concurrent": case["concurrent"],
                         "merged": merged})

out["merge"].append({"name": "first-none", "first": None,
                     "concurrent": True,
                     "second": {"execution_time": 0.1,
                                "execution_wall_clock_time": 0.2,
                                "execution_memory": 300, "exit_status": "ok",
                                "stdout": "copied"},
                     "merged": merge_execution_stats(
                         None, {"execution_time": 0.1,
                                "execution_wall_clock_time": 0.2,
                                "execution_memory": 300, "exit_status": "ok",
                                "stdout": "copied"})})

print(json.dumps(out, indent=2, sort_keys=True))
PY

make_config
tmp="$(mktemp)"
docker run --rm -v "$ROOT:/work:ro" -v "$cfg:/home/cmsuser/cms/etc/cms.toml" \
  --entrypoint python3 "$CORE_IMAGE" -c "$DRIVE" > "$tmp" || fail "capture failed"
mv "$tmp" "$OUT"
tmp=""
printf 'stats-corpus: %s stats cases, %s merge cases in %s\n' \
  "$(grep -c '"collect"' "$OUT")" "$(grep -c '"concurrent"' "$OUT")" "$OUT"
