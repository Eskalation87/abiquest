#!/usr/bin/env bash
# Richtet den Erinnerungs-Server (server/push-worker.js) bei Cloudflare ein bzw. aktualisiert ihn.
# Läuft in GitHub Actions, sobald die Repository-Secrets CLOUDFLARE_API_TOKEN und CLOUDFLARE_ACCOUNT_ID
# gesetzt sind (Anleitung: docs/PUSH.md). Gibt die Server-Adresse als „url" aus.
set -euo pipefail
cd "$(dirname "$0")"
out="${GITHUB_OUTPUT:-/dev/stdout}"
if [ -z "${CLOUDFLARE_API_TOKEN:-}" ] || [ -z "${CLOUDFLARE_ACCOUNT_ID:-}" ]; then
  echo "ℹ️ Kein Cloudflare-Zugang hinterlegt – Erinnerungs-Server wird übersprungen."
  echo "url=" >> "$out"; exit 0
fi
API="https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID"
cf() { curl -fsS -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" -H "Content-Type: application/json" "$@"; }

# 1. workers.dev-Subdomain (bei neuen Konten einmalig anlegen)
sub=$(cf "$API/workers/subdomain" 2>/dev/null | jq -r '.result.subdomain // empty' || true)
if [ -z "$sub" ]; then
  base="abiquest-$(echo "$CLOUDFLARE_ACCOUNT_ID" | cut -c1-6)"
  sub=$(cf -X PUT "$API/workers/subdomain" -d "{\"subdomain\":\"$base\"}" | jq -r '.result.subdomain')
  echo "workers.dev-Subdomain angelegt: $sub"
fi

# 2. Speicher (KV) für die angemeldeten Geräte
title="abiquest-push-subs"
kv=$(cf "$API/storage/kv/namespaces?per_page=100" | jq -r --arg t "$title" '.result[] | select(.title==$t) | .id' | head -1)
if [ -z "$kv" ]; then
  kv=$(cf -X POST "$API/storage/kv/namespaces" -d "{\"title\":\"$title\"}" | jq -r '.result.id')
  echo "KV-Speicher angelegt: $kv"
fi

# 3. Worker mit Cron-Trigger veröffentlichen
cat > push.wrangler.toml <<TOML
name = "abiquest-push"
main = "push-worker.js"
compatibility_date = "2026-01-01"
workers_dev = true

[vars]
ALLOWED_ORIGINS = "https://eskalation87.github.io"

[[kv_namespaces]]
binding = "SUBS"
id = "$kv"

[triggers]
crons = ["*/15 * * * *"]
TOML
npx --yes wrangler@4 deploy -c push.wrangler.toml
rm -f push.wrangler.toml

url="https://abiquest-push.$sub.workers.dev"
echo "✅ Erinnerungs-Server: $url"
echo "url=$url" >> "$out"
