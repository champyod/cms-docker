#!/usr/bin/env bash
# Render a design comparison AND measure it, from one artefact.
#
# WHY this shape: a comparison is only evidence if the number a reader sees was computed by the
# engine that painted it. Two earlier attempts failed for opposite reasons. Guessing pixel
# coordinates off a PNG sampled text glyphs and reported separations that were not there; driving
# the browser over the Marionette protocol rejected every packet shape this Firefox accepts.
#
# So the page measures itself: a comparison includes a small script that reads getComputedStyle
# and writes the result into the DOM, and this renders the page with those numbers already in it.
# The render and the measurement are then the same file, and a missing measurement is visible in
# the image rather than hidden behind a green check.
#
# Contract for a comparison page:
#   - every element to measure carries data-ground / data-treatment / data-mode
#   - it contains [data-card] for the surface being measured, and [data-sep] to receive the number
#
# Usage: scripts/__measure.sh <input.html> <output.png> [width]
set -euo pipefail

if [ $# -lt 2 ]; then
  echo "usage: $0 <input.html> <output.png> [width]" >&2
  exit 2
fi

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

if ! grep -q 'data-sep' "$1"; then
  echo "refusing: $1 has no [data-sep] target, so it would render an unmeasured comparison" >&2
  exit 1
fi

"$here/__render.sh" "$1" "$2" "${3:-1500}"
