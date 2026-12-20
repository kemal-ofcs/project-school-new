#!/bin/sh
set -eu

mkdir -p /tmp/caddy-enabled /var/log/caddy
rm -f /tmp/caddy-enabled/global-*.caddy /tmp/caddy-enabled/site-*.caddy

if [ "${KOS_CROWDSEC_ENABLED:-0}" = "1" ]; then
	if [ -n "${KOS_CROWDSEC_API_KEY:-}" ]; then
		cat > /tmp/caddy-enabled/global-crowdsec.caddy <<'EOF'
order crowdsec before coraza_waf
crowdsec {
	api_url {$KOS_CROWDSEC_API_URL:http://crowdsec:8080}
	api_key {$KOS_CROWDSEC_API_KEY}
	ticker_interval {$KOS_CROWDSEC_TICKER:10s}
}
EOF
		cat > /tmp/caddy-enabled/site-crowdsec.caddy <<'EOF'
crowdsec
EOF
	else
		echo "PERINGATAN: KOS_CROWDSEC_ENABLED=1 tetapi KOS_CROWDSEC_API_KEY kosong. Bouncer CrowdSec dilewati; Coraza WAF tetap aktif." >&2
	fi
fi

exec "$@"
