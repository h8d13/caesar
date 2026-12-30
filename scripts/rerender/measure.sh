#!/usr/bin/env bash
# Measures client re-renders and a few hot paths headless, against the dev
# build of this checkout, in the previews container (podman or docker,
# nothing else needed on the host). Prints a report on stdout.
#
#   scripts/rerender/measure.sh                the scenarios (scenarios.mjs):
#                                              per scenario, what hook.js saw
#   scripts/rerender/measure.sh mobile         the same on a phone: drawers,
#                                              tapped messages, voice cards
#   scripts/rerender/measure.sh bench-switch   time of a channel switch (50
#                                              message groups, two authors)
#   scripts/rerender/measure.sh bench-users    cost of one presence event
#                                              with 50, 500 and 2000 users
#   scripts/rerender/measure.sh bench-page     cost of adding a page of
#                                              history to an open channel
#
# To compare a change, run it in two checkouts (git worktree) and diff the
# reports. Render counts are stable from run to run; the milliseconds are
# those of a dev build on this machine and only compare with each other.
# RR_USERS / RR_HISTORY size the server of the scenarios (default 12 / 40).
set -euo pipefail
cd "$(dirname "$0")/../.."

source scripts/previews/container.sh

# the previews entry boots the dev stack, then runs this instead of the
# recordings
previews_run \
	-e "RR_USERS=${RR_USERS:-}" \
	-e "RR_HISTORY=${RR_HISTORY:-}" \
	-e "PREVIEWS_MAIN=/opt/previews/rerender/${1:-scenarios}.mjs" \
	-v "$PWD/scripts/rerender:/opt/previews/rerender:ro" \
	--
