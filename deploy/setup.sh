#!/usr/bin/env bash
# First-time setup on a fresh Ubuntu 24.04 server. Safe to run again: it keeps existing settings.
# Usage: sudo deploy/setup.sh <domain> <privacy-contact> <counsellor,counsellor,...>
set -euo pipefail
cd "$(dirname "$0")"

[ "$(id -u)" = 0 ] || { echo "Run this with sudo."; exit 1; }
if [ $# -ne 3 ]; then
  echo "Usage: sudo deploy/setup.sh <domain> <privacy-contact> <counsellor,counsellor,...>"
  echo "Example: sudo deploy/setup.sh apply.example.com privacy@example.com Asha,Ravi"
  exit 1
fi
domain=$1 contact=$2 names=$3
[[ $domain =~ ^[A-Za-z0-9.-]+$ ]] || { echo "Give the domain only, without https:// or a path."; exit 1; }
[[ $names =~ ^[A-Za-z0-9_.\ -]+(,[A-Za-z0-9_.\ -]+)*$ ]] || { echo "Counsellor names: letters, numbers and spaces, separated by commas."; exit 1; }

if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1; then
  apt-get update -q
  DEBIAN_FRONTEND=noninteractive apt-get install -yq docker.io docker-compose-v2
fi

umask 077
echo "DOMAIN=$domain" > .env
if [ -e app.env ]; then
  echo "Keeping the existing deploy/app.env."
else
  staff=""
  logins=""
  IFS=, read -ra list <<< "$names"
  for name in "${list[@]}"; do
    password=$(openssl rand -hex 12)
    staff+="${staff:+,}$name:$password"
    logins+="  $name  $password"$'\n'
  done
  cat > app.env.new <<EOF
STAFF_USERS=$staff
PRIVACY_CONTACT=$contact
SLA_MINUTES=15
STAFF_HOURS=10:00-19:00
STAFF_DAYS=1,2,3,4,5,6
ALERT_WEBHOOK_URL=
CMMID_URL=
CMMID_PUBLISHABLE_KEY=
CMMID_EMAIL=
CMMID_PASSWORD=
EOF
  mv app.env.new app.env
  printf 'Lead board logins. Give each counsellor their own:\n%s' "$logins"
fi

docker compose up -d --build --wait
echo "Running. Form: https://$domain/   Board: https://$domain/board"
echo "To connect CMMID, fill in the CMMID_ lines in deploy/app.env, then run: sudo docker compose -f deploy/compose.yaml up -d"
