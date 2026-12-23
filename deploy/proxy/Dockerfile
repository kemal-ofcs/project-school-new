# ==============================================================================
# Manajemen Sekolah — Proxy HTTPS Custom (Caddy + Coraza WAF + OWASP CRS +
# CrowdSec Bouncer opsional).
#
# Seluruh komponen 100% open source dan versi dikunci. OWASP CRS v4.31.0 sudah
# tertanam di dalam biner via `coraza-coreruleset` (`load_owasp_crs`), sehingga
# WAF berjalan 100% offline tanpa mengunduh aturan saat kontainer menyala.
# ==============================================================================

FROM caddy:2.11.9-builder-alpine AS builder

# `crowdsec@v1.8.1` secara tidak langsung menaikkan `kaptinlin/jsonschema` ke v0.7.7
# yang menghapus `GetUnresolvedReferenceURIs` milik `coraza/v3@v3.8.2`.
RUN xcaddy build v2.11.9 \
  --with github.com/corazawaf/coraza-caddy/v2@v2.7.1 \
  --with github.com/hslatman/caddy-crowdsec-bouncer/crowdsec@v0.15.2 \
  --with github.com/hslatman/caddy-crowdsec-bouncer/http@v0.15.2 \
  --replace github.com/kaptinlin/jsonschema=github.com/kaptinlin/jsonschema@v0.4.6

FROM caddy:2.11.9-alpine

COPY --from=builder /usr/bin/caddy /usr/bin/caddy
COPY coraza/ /etc/caddy/coraza/
COPY snippets/ /etc/caddy/snippets/
COPY entrypoint.sh /usr/local/bin/kos-caddy-entrypoint.sh

RUN chmod +x /usr/local/bin/kos-caddy-entrypoint.sh \
  && mkdir -p /var/log/caddy /tmp/caddy-enabled

ENTRYPOINT ["/usr/local/bin/kos-caddy-entrypoint.sh"]
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
