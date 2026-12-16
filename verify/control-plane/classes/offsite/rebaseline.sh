#!/usr/bin/env bash
# One-time re-baseline of the `offsite` class's shell captures, taken from scripts/__offsite-sync.sh
# before its deletion: only the approved differences are rewritten — the two lines that named the
# script (`Usage:` and the OFFSITE_ALLOW_PLAINTEXT example) now name `./cms backup offsite`, and the
# per-run `mktemp -d` stage directory in `order` folds to `<stage>`. Every other byte is the shell's.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
CAP="$HERE/offsite-class"
sed -i -e 's#^Usage: __offsite-sync.sh <mode>$#Usage: ./cms backup offsite <mode>#' "$CAP/offsite-usage/stdout"
sed -i -e 's#OFFSITE_ALLOW_PLAINTEXT=1 bash scripts/__offsite-sync.sh --apply#OFFSITE_ALLOW_PLAINTEXT=1 ./cms backup offsite --apply#' \
  "$CAP/offsite-refuse-no-key/stderr"
for f in "$CAP"/*/order; do
  sed -i -E -e 's#/tmp/cms-offsite\.[A-Za-z0-9]{6}#<stage>#g' "$f"
done
