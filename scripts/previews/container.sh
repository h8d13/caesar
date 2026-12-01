# Sourced by record.sh and ../rerender/measure.sh, from the repository root.
# Builds the previews image (Dockerfile.previews) and defines previews_run,
# which runs it on this checkout (podman or docker, nothing else needed on
# the host):
#
#   previews_run [options of the engine's run...] -- [arguments of the entry]

# The server's data dir is a tmpfs, so every run starts from an empty
# server. podman fills a new tmpfs with what the mount point holds (the
# bind-mounted checkout's dev data, if any) unless told not to. docker
# does not copy, and rejects the option.
data_tmpfs=/app/apps/server/data

if command -v podman >/dev/null 2>&1; then
	engine=(podman)
	data_tmpfs+=:notmpcopyup
elif command -v docker >/dev/null 2>&1; then
	engine=(docker)
else
	echo "$(basename "$0") needs podman or docker" >&2
	exit 1
fi

previews_run() {
	local options=()

	while [ "$#" -gt 0 ] && [ "$1" != -- ]; do
		options+=("$1")
		shift
	done
	[ "$#" -eq 0 ] || shift

	# stderr: what a run prints on stdout is its own
	"${engine[@]}" build -f Dockerfile.previews -t caesar-previews . >&2

	# node_modules volumes as in compose.dev.yaml, under their own names so
	# a running dev container is left alone. Nothing is published on the
	# host.
	exec "${engine[@]}" run --rm --init --ipc=host \
		-v "$PWD:/app" \
		-v "$PWD/scripts/previews:/opt/previews/src:ro" \
		-v caesar-previews_node_modules:/app/node_modules \
		-v caesar-previews_client_node_modules:/app/apps/client/node_modules \
		-v caesar-previews_server_node_modules:/app/apps/server/node_modules \
		-v caesar-previews_shared_node_modules:/app/packages/shared/node_modules \
		-v caesar-previews_ui_node_modules:/app/packages/ui/node_modules \
		-v caesar-previews_pnpm:/pnpm \
		--tmpfs "$data_tmpfs" \
		${options[@]+"${options[@]}"} \
		caesar-previews previews-entry "$@"
}
