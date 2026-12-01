#!/usr/bin/env bash
# Regenerates the readme previews in .github/previews/ by driving the real
# app in a container (podman or docker, nothing else needed on the host).
#
#   scripts/previews/record.sh              all scenarios
#   scripts/previews/record.sh signup       only scenarios/signup.mjs
#   PREVIEWS_DEBUG=1 scripts/previews/record.sh settings
#                                           also keep the raw videos and a
#                                           screenshot of any failure in
#                                           .github/previews/debug/
#
# A scenario that no longer matches the UI fails with the step it stopped
# on: fix the selector in scripts/previews/scenarios/ and run it again.
set -euo pipefail
cd "$(dirname "$0")/../.."

source scripts/previews/container.sh

mkdir -p .github/previews

previews_run -e "PREVIEWS_DEBUG=${PREVIEWS_DEBUG:-}" -- "$@"
