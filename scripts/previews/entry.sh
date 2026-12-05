#!/bin/sh
# Entrypoint of the previews container (Dockerfile.previews, started through
# container.sh). Boots the dev stack against a throwaway data dir, then
# hands over to the script that drives the browser: run.mjs, which writes
# the GIFs, unless PREVIEWS_MAIN names another (../rerender/measure.sh).
set -e
cd /app

# stderr: stdout is the driving script's
pnpm install --frozen-lockfile --config.confirmModulesPurge=false >&2

# data/ is a tmpfs here (record.sh): every run starts from an empty server.
# The scenarios sign several users in and click through the app faster than
# the default limits allow: raise the ones they hit, for this run only.
for limiter in login handshake joinServer addInvite joinVoiceChannel \
	sendAndEditMessage changeAvatar openDirectMessage; do
	printf '[rateLimiters.%s]\nmaxRequests=1000\n\n' "$limiter"
done >apps/server/data/config.ini

(cd apps/client && exec ./node_modules/.bin/vp dev --host 127.0.0.1) \
	>/tmp/client.log 2>&1 &
CLIENT_PID=$!
(cd apps/server && exec ./node_modules/.bin/tsx ./src/index.ts) \
	>/tmp/server.log 2>&1 &
SERVER_PID=$!

cleanup() {
	trap - INT TERM EXIT
	kill -TERM "$CLIENT_PID" "$SERVER_PID" 2>/dev/null || true
	wait "$CLIENT_PID" "$SERVER_PID" 2>/dev/null || true
}
trap cleanup INT TERM EXIT

status=0
node "${PREVIEWS_MAIN:-/opt/previews/src/run.mjs}" "$@" || status=$?

if [ "$status" -ne 0 ]; then
	echo "--- server log (tail) ---"
	tail -n 40 /tmp/server.log
	echo "--- client log (tail) ---"
	tail -n 20 /tmp/client.log
fi

exit "$status"
