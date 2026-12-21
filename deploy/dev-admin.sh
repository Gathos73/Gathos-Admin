#!/usr/bin/env bash
# Run as root from the dev server admin checkout; Caddy/backend are unchanged.
set -euo pipefail
export PATH="/opt/gathos-dev/node-runtime/node_modules/node/bin:$PATH"
node -e 'if (Number(process.versions.node.split(".")[0]) !== 24) throw new Error("The isolated Node 24 runtime is required")'
ref=${1:-origin/dev}
repo=$(git rev-parse --show-toplevel)
revision=$(git rev-parse "$ref^{commit}")
stamp=$(date -u +%Y%m%dT%H%M%SZ)
release="/root/gathos-dev/admin-releases/$stamp-${revision:0:12}"
current=/root/gathos-dev/admin-current
env_file=/root/gathos-dev/dev-admin/.env.local
backup="/root/gathos-dev/backups/admin-release-$stamp"
if [[ -L "$current" ]]; then
  previous=$(readlink -f "$current")
else
  previous=/root/gathos-dev/dev-admin
fi
test -r "$env_file"
mkdir -p "$release"
mkdir -m 700 "$backup"
systemctl cat gathos-dev-admin.service > "$backup/service-before.txt"
printf '%s\n' "$previous" > "$backup/previous-release"
git archive "$revision" | tar -x -C "$release"
cd "$release"
npm ci
node --test tests/*.test.mjs
set -a
source "$env_file"
set +a
unset VERCEL
export NEXT_TELEMETRY_DISABLED=1
export NODE_OPTIONS="--max-old-space-size=2048 --dns-result-order=ipv4first --no-network-family-autoselection"
npm run build -- --webpack
cp -a .next/static .next/standalone/.next/static
if [[ -d public ]]; then cp -a public .next/standalone/public; fi
mkdir -p .next/standalone/.next/cache
printf '%s\n' "$revision" > REVISION
chmod -R a+rX "$release"
mkdir -p /etc/systemd/system/gathos-dev-admin.service.d
# Preserve the base unit's unprivileged user, environment and sandbox/cache settings.
cat > "$backup/release.conf" <<'UNIT'
[Service]
BindReadOnlyPaths=
BindReadOnlyPaths=/root/gathos-dev/admin-current:/opt/gathos-dev/admin
ExecStart=
ExecStart=/opt/gathos-dev/node-runtime/node_modules/node/bin/node /opt/gathos-dev/admin/.next/standalone/server.js
UNIT
if [[ -f /etc/systemd/system/gathos-dev-admin.service.d/20-release.conf ]]; then
  cp -p /etc/systemd/system/gathos-dev-admin.service.d/20-release.conf "$backup/previous-release.conf"
fi
install -m 0644 "$backup/release.conf" /etc/systemd/system/gathos-dev-admin.service.d/20-release.conf
rollback() {
  ln -s "$previous" "$current.rollback"
  mv -Tf "$current.rollback" "$current"
  systemctl daemon-reload
  systemctl restart gathos-dev-admin.service
  printf 'Restored previous admin release: %s\n' "$previous" >&2
}
trap rollback ERR
ln -s "$release" "$current.next"
mv -Tf "$current.next" "$current"
systemctl daemon-reload
systemctl restart gathos-dev-admin.service
for attempt in {1..30}; do
  if curl --fail --silent -o /dev/null -H 'Host: dev-admin.gathos.com' http://127.0.0.1:3101/login; then
    trap - ERR
    printf 'Deployed %s; rollback target recorded in %s/previous-release\n' "$revision" "$backup"
    exit 0
  fi
  sleep 1
done
false
