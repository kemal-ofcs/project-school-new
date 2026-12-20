#!/bin/sh
set -eu

if [ "${KOS_CROWDSEC_ONLINE:-0}" = "1" ]; then
	export DISABLE_ONLINE_API=false
	export NO_HUB_UPGRADE=false
else
	export DISABLE_ONLINE_API=true
	export NO_HUB_UPGRADE=true
fi

exec /docker_start.sh "$@"
