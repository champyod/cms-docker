#!/usr/bin/env bash
# Render a design comparison to a PNG at its real height, with nothing clipped.
#
# WHY this exists: every design topic in DESIGN.md is decided from a rendered comparison, never
# from prose, and this host has no Chromium. Firefox renders headless here but screenshots only the
# viewport it was given, and a guessed height silently drops the last candidates: that already
# turned one comparison into a decision made on three of five options.
#
# The fix is to render into a deliberately over-tall window and trim the empty ground afterwards,
# so extra height is harmless and a missing candidate is impossible.
#
# Usage: scripts/__render.sh <input.html> <output.png> [width]
set -euo pipefail

if [ $# -lt 2 ]; then
  echo "usage: $0 <input.html> <output.png> [width]" >&2
  exit 2
fi

input=$(realpath "$1")
output=$(realpath -m "$2")
width=${3:-1400}
tall=12000
profile=$(mktemp -d)
trap 'rm -rf "$profile"' EXIT

[ -f "$input" ] || { echo "no such file: $input" >&2; exit 1; }
command -v firefox >/dev/null || { echo "firefox is not installed" >&2; exit 1; }
command -v magick >/dev/null || { echo "imagemagick is not installed" >&2; exit 1; }

raw=$(mktemp --suffix=.png)
trap 'rm -rf "$profile" "$raw"' EXIT

firefox --headless --no-remote --profile "$profile" \
  --window-size="${width},${tall}" --screenshot "$raw" "file://${input}" >/dev/null 2>&1

[ -s "$raw" ] || { echo "firefox produced no image" >&2; exit 1; }

# Trim the uniform ground the over-tall window added, keeping a small margin.
magick "$raw" -bordercolor "$(magick "$raw" -format '%[pixel:p{0,0}]' info:)" \
  -border 1 -trim +repage -border 12 "$output"

if [ ! -s "$output" ]; then
  echo "trim produced no image" >&2
  exit 1
fi
magick identify -format '%wx%h %b\n' "$output"
