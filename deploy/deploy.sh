#!/usr/bin/env bash
# Build locally, ship to the server, install deps, restart. Usage: deploy/deploy.sh [root@host]
set -euo pipefail
HOST="${1:-root@203.194.113.116}"
cd "$(dirname "$0")/.."
npm run build
tar czf /tmp/cadenca-release.tgz dist web package.json package-lock.json README.md LICENSE deploy
scp -q /tmp/cadenca-release.tgz "$HOST:/tmp/cadenca-release.tgz"
ssh "$HOST" 'set -e
  mkdir -p /opt/cadenca.next && tar xzf /tmp/cadenca-release.tgz -C /opt/cadenca.next
  cd /opt/cadenca.next && npm ci --omit=dev --no-audit --no-fund --ignore-scripts >/dev/null
  if [ -d /opt/cadenca ]; then mv /opt/cadenca /opt/cadenca.prev; fi
  mv /opt/cadenca.next /opt/cadenca
  cp /opt/cadenca/deploy/cadenca.service /etc/systemd/system/cadenca.service
  systemctl daemon-reload && systemctl restart cadenca
  sleep 2 && systemctl is-active cadenca && curl -fsS -H "Host: localhost" http://127.0.0.1:8820/api/v1/meta/info
  if [ -d /opt/cadenca.prev ]; then mv /opt/cadenca.prev /opt/cadenca.prev-$(date +%s) && ls -dt /opt/cadenca.prev-* | tail -n +3 | xargs -r -n1 echo "old release kept:"; fi
  rm -f /tmp/cadenca-release.tgz'
echo "deployed to $HOST"
