#!/usr/bin/env bash
# Builds the local Docker setup and drives the real routes through Caddy over HTTPS.
# Run from the repository root:  bash deploy/live-check.sh
# Needs docker with compose, curl, openssl and tar; ports 4480 and 4443 must be free.
# It uses its own two Compose projects, so it never touches an install or a local trial,
# and removes their containers, volumes and temp files when it ends.
#
# Backup and restore commands
# ---------------------------
# Run from the repository root. The app is stopped so the database is not copied mid-write.
# For the local setup, add "-f deploy/compose.local.yml" after "-f deploy/compose.yml".
# The archive holds the password hashes and the preview key: keep it private.
#
# Backup:
#   docker compose -f deploy/compose.yml stop app
#   docker compose -f deploy/compose.yml run --rm --no-deps -T app tar -C /data -cf - . > portal-backup.tar
#   docker compose -f deploy/compose.yml start app
#
# Restore (replaces everything in the data volume):
#   docker compose -f deploy/compose.yml stop app
#   docker compose -f deploy/compose.yml run --rm --no-deps -T app sh -c 'find /data -mindepth 1 -delete && tar -C /data -xf -' < portal-backup.tar
#   docker compose -f deploy/compose.yml up -d

set -u -o pipefail
cd "$(dirname "$0")/.." || exit 1

PROJECT=microsite-portal-check
# Started with a wrong setting on purpose. Only its app, which publishes no port.
BAD_PROJECT=microsite-portal-check-bad
P=https://portal.localhost:4443
NAME=live-check
S=https://$NAME.localhost:4443
OWNER=owner@example.com
PREPARER=preparer@example.com
VIEWER=viewer@example.com
# The $ checks that a quoted value in the env file arrives unchanged.
OWNER_PW="Own\$HOME-$(openssl rand -hex 8)"
MEMBER_PW="Member-$(openssl rand -hex 8)"

T=$(mktemp -d) || exit 1
CA=$T/root.crt
CA_IN_CADDY=""
SITE_ID=0
passed=0
failed=0
STATUS=""
CURL=0
WHY=""

compose() {
  docker compose -p "$PROJECT" --env-file "$T/env" -f deploy/compose.yml -f deploy/compose.local.yml "$@"
}

bad_compose() {
  docker compose -p "$BAD_PROJECT" --env-file "$T/bad-env" -f deploy/compose.yml -f deploy/compose.local.yml "$@"
}

cleanup() {
  bad_compose down --volumes --remove-orphans --rmi local --timeout 10 >/dev/null 2>&1 || echo "cleanup: docker compose down failed for project $BAD_PROJECT" >&2
  compose down --volumes --remove-orphans --timeout 10 >/dev/null 2>&1 || echo "cleanup: docker compose down failed for project $PROJECT" >&2
  rm -rf "${T:?}"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

printf "BASE_DOMAIN=localhost\nOWNER_EMAIL=%s\nOWNER_PASSWORD='%s'\n" "$OWNER" "$OWNER_PW" >"$T/env"
printf "BASE_DOMAIN=localhost\nOWNER_EMAIL=%s\nOWNER_PASSWORD='short'\n" "$OWNER" >"$T/bad-env"

step() {
  local label=$1
  shift
  WHY=""
  if "$@"; then
    echo "PASS $label"
    passed=$((passed + 1))
  else
    echo "FAIL $label -- $WHY"
    failed=$((failed + 1))
  fi
}

finish() {
  if [ "$failed" -gt 0 ]; then
    echo "--- last log lines ---"
    compose logs --no-color --tail 15 app caddy 2>&1 | cut -c1-300
  fi
  echo "RESULT: $passed passed, $failed failed"
  [ "$failed" -eq 0 ]
  exit
}

# req URL [curl options]: sets STATUS and CURL, leaves $T/body and $T/headers.
req() {
  local url=$1 host
  shift
  host=${url#*://}
  host=${host%%[:/]*}
  : >"$T/body"
  : >"$T/headers"
  STATUS=$(curl -sS --max-time 120 --cacert "$CA" \
    --resolve "$host:4443:127.0.0.1" --resolve "$host:4480:127.0.0.1" \
    -D "$T/headers" -o "$T/body" -w '%{http_code}' "$@" "$url" 2>"$T/curl-error")
  CURL=$?
}

# as PERSON PATH [curl options]: a request to the portal with that person's cookies.
as() {
  local jar=$T/$1.jar path=$2
  shift 2
  req "$P$path" -b "$jar" -c "$jar" "$@"
}
# post PERSON PATH [curl options]: the same, as the portal's own form would send it.
post() {
  local who=$1 path=$2
  shift 2
  [ $# -gt 0 ] || set -- --data ''
  as "$who" "$path" -H "Origin: $P" "$@"
}

expect() { # STATUS WHAT
  [ "$CURL" -eq 0 ] && [ "$STATUS" = "$1" ] && return 0
  WHY="$2: expected $1, got $STATUS (curl exit $CURL: $(tr '\n' ' ' <"$T/curl-error")) body: $(tr '\n' ' ' <"$T/body" | head -c 200)"
  return 1
}
says() {
  grep -qF -- "$1" "$T/body" && return 0
  WHY="status $STATUS, but the page does not say: $1"
  return 1
}
serves() { # FILE WHAT
  req "$S/"
  expect 200 "$2" || return 1
  cmp -s "$T/body" "$1" || {
    WHY="$2: the site serves something other than $(basename "$1"): $(head -c 120 "$T/body")"
    return 1
  }
}
gone() { # WHAT
  req "$S/"
  expect 404 "$1" && says "There is no site at this address."
}

sign_in() { # PERSON EMAIL PASSWORD
  rm -f "${T:?}/${1:?}.jar"
  post "$1" /login --data-urlencode "email=$2" --data-urlencode "password=$3"
  expect 303 "sign in as $2" || return 1
  grep -q '__Host-portal_session' "$T/$1.jar" || {
    WHY="sign in as $2 set no session cookie"
    return 1
  }
}
upload() { # PERSON FILE
  post "$1" "/sites/$SITE_ID/versions" -F "file=@$2;type=text/html"
}
version_id() { # NUMBER: read from the site page, as the owner
  as owner "/sites/$SITE_ID"
  tr -d '\n' <"$T/body" | sed 's/<li /\n/g' | grep -E "^class=\"version\"[^>]*><div class=\"version-n\">v$1<" | grep -o 'versions/[0-9]*/' | head -1 | tr -dc '0-9'
}
publish() { # PERSON NUMBER
  local vid
  vid=$(version_id "$2")
  post "$1" "/sites/$SITE_ID/versions/${vid:-0}/publish"
}
create_site() {
  post owner /sites -F "title=Live check" -F "name=$NAME" -F "file=@$T/v1.html;type=text/html"
  expect 303 "create the site" || return 1
  SITE_ID=$(sed -n 's|^[Ll]ocation: /sites/\([0-9]*\).*|\1|p' "$T/headers")
  [ -n "$SITE_ID" ] || {
    WHY="no site id in the Location header"
    return 1
  }
}

# Waits for a healthy app and for Caddy to answer over HTTPS. Extra arguments go to "compose up".
wait_ready() {
  compose up -d --wait --wait-timeout 180 "$@" >"$T/up.log" 2>&1 || {
    WHY="compose up: $(tail -20 "$T/up.log" | tr '\n' ' ')"
    return 1
  }
  local i
  for i in $(seq 1 30); do
    # Caddy's local root certificate. It appears a moment after Caddy starts.
    if [ ! -s "$CA" ]; then
      CA_IN_CADDY=$(compose exec -T caddy find /data -name root.crt -path '*authorities/local*' 2>/dev/null | head -1)
      [ -z "$CA_IN_CADDY" ] || compose cp "caddy:$CA_IN_CADDY" "$CA" >/dev/null 2>&1
    fi
    req "$P/login"
    [ "$STATUS" = 200 ] && return 0
    sleep 1
  done
  expect 200 "waiting for $P/login"
}

step "build and start the local setup" wait_ready --build
[ "$failed" -eq 0 ] || finish
echo "     local root certificate in the caddy container: $CA_IN_CADDY"

for n in 1 2; do
  printf '<!doctype html>\n<html><body><h1>VERSION-%s</h1></body></html>\n' "$n" >"$T/v$n.html"
done

s_signin_page() {
  req "$P/login"
  expect 200 "sign-in page with certificate check" && says 'name="password"'
}
step "1 sign-in page loads over HTTPS, certificate verifies against the local root" s_signin_page

# PATH TYPE: one file of the pages, as the browser asks for it.
asset() {
  req "$P$1"
  expect 200 "$1" || return 1
  grep -qi "^content-type: $2" "$T/headers" || {
    WHY="$1 has the wrong type: $(grep -i '^content-type' "$T/headers")"
    return 1
  }
}
s_assets() {
  asset /assets/app.css text/css && asset /assets/app.js text/javascript && asset /assets/archivo-latin.woff2 font/woff2
}
step "1b the sign-in page's stylesheet, script and a font load over HTTPS with the right types" s_assets

s_create() {
  sign_in owner "$OWNER" "$OWNER_PW" && create_site && gone "site address before publishing"
}
step "2 owner signs in and creates a site; the address answers 404 before publishing" s_create

s_preview() {
  local vid link last other
  vid=$(version_id 1)
  post owner "/sites/$SITE_ID/versions/${vid:-0}/preview-link"
  expect 200 "create preview link" || return 1
  link=$(grep -o 'https://[^"]*/__preview/[^"]*' "$T/body" | head -1)
  [ -n "$link" ] || {
    WHY="no preview link on the page"
    return 1
  }
  req "$link"
  expect 200 "open the preview link" && says VERSION-1 || return 1
  last=${link: -1}
  other=A
  [ "$last" = A ] && other=B
  req "${link%?}$other"
  expect 404 "open a tampered link" && says "This preview link is not valid or has expired." || return 1
  gone "site address after a preview"
}
step "3 preview link opens the draft; a tampered link gets the 404 preview page" s_preview

s_publish() {
  publish owner 1
  expect 303 "publish v1" && serves "$T/v1.html" "after publishing v1" || return 1
  upload owner "$T/v2.html"
  expect 303 "upload v2" && serves "$T/v1.html" "after uploading v2 as a draft" || return 1
  publish owner 2
  expect 303 "publish v2" && serves "$T/v2.html" "after publishing v2" || return 1
  publish owner 1
  expect 303 "restore v1" && serves "$T/v1.html" "after restoring v1"
}
step "4 publish v1, publish v2, restore v1: each is served" s_publish

add_member() { # EMAIL [can_prepare=1]
  local email=$1
  shift
  local args=(--data-urlencode "email=$email" --data-urlencode "password=$MEMBER_PW")
  [ $# -eq 0 ] || args+=(--data "$1")
  post owner /team "${args[@]}"
  expect 303 "add member $email"
}
s_refused() {
  add_member "$PREPARER" can_prepare=1 && add_member "$VIEWER" || return 1
  sign_in preparer "$PREPARER" "$MEMBER_PW" && sign_in viewer "$VIEWER" "$MEMBER_PW" || return 1
  upload preparer "$T/v2.html"
  expect 303 "preparer uploads" || return 1
  publish preparer 2
  expect 403 "preparer publishes" && says "You need the publish permission" || return 1
  post preparer "/sites/$SITE_ID/offline"
  expect 403 "preparer takes the site offline" && says "Only the portal owner can do this." || return 1
  post preparer "/sites/$SITE_ID/delete"
  expect 403 "preparer deletes the site" && says "Only the portal owner can do this." || return 1
  upload viewer "$T/v2.html"
  expect 403 "member without permission uploads" && says "You need the prepare permission" || return 1
  serves "$T/v1.html" "after the refused requests" || return 1
  [ -n "$(version_id 3)" ] || {
    WHY="the preparer's upload is not listed as v3"
    return 1
  }
  [ -z "$(version_id 4)" ] || {
    WHY="the refused upload added a version"
    return 1
  }
}
step "5 prepare-only member uploads but gets 403 on publish, offline, delete; no permission gets 403 on upload" s_refused

s_origin() {
  local path
  for path in offline delete; do
    as owner "/sites/$SITE_ID/$path" -H "Origin: $S" --data ''
    expect 403 "POST /$path with the site's Origin" && says "This request did not come from the portal." || return 1
  done
  serves "$T/v1.html" "after the forged requests"
}
step "6 owner's cookie with the site's Origin gets 403 and changes nothing" s_origin

s_offline_delete() {
  post owner "/sites/$SITE_ID/offline"
  expect 303 "take offline" && gone "offline site" || return 1
  post owner "/sites/$SITE_ID/online"
  expect 303 "put online" && serves "$T/v1.html" "back online" || return 1
  post owner "/sites/$SITE_ID/delete"
  expect 303 "delete" && gone "deleted site" || return 1
  create_site && gone "new site with the old name, before publishing" || return 1
  publish owner 1
  expect 303 "publish the new site" && serves "$T/v1.html" "new site with the old name"
}
step "7 offline 404, online 200, delete 404, the name can be used again" s_offline_delete

s_big_upload() {
  head -c $((60 * 1024 * 1024)) /dev/zero | tr '\0' 'a' >"$T/big.html"
  upload owner "$T/big.html"
  expect 422 "60 MB upload" && says "This file is larger than the limit of 5 MB."
}
step "8a a 60 MB upload gets the page with the size-limit message" s_big_upload

s_cookies() {
  local session filler i
  session=$(awk '$6 == "__Host-portal_session" { print $7 }' "$T/owner.jar")
  filler=$(head -c 4000 /dev/zero | tr '\0' 'c')
  # A config file: the header is too long for a command-line argument or for "-H @file".
  {
    printf 'header = "Cookie: __Host-portal_session=%s' "$session"
    for i in $(seq 1 52); do printf '; flood%s=%s' "$i" "$filler"; done
    printf '"\n'
  } >"$T/cookies"
  [ "$(wc -c <"$T/cookies")" -gt $((200 * 1024)) ] || {
    WHY="cookie header is too small"
    return 1
  }
  # HTTP/1.1: curl's HTTP/2 library will not send one header field this long.
  req "$P/" --http1.1 -K "$T/cookies" -w '%{http_code} %{size_request}'
  [ "${STATUS#* }" -gt $((200 * 1024)) ] 2>/dev/null || {
    WHY="curl sent only ${STATUS#* } bytes of request (exit $CURL: $(tr '\n' ' ' <"$T/curl-error"))"
    return 1
  }
  STATUS=${STATUS%% *}
  expect 200 "request with 200 KB of cookies" && says "Live check"
}
step "8b a request with 200 KB of cookies gets the signed-in page" s_cookies

s_internal() {
  local ask="/internal/tls-allow?domain=portal.localhost"
  # Inside, without the proxy, the same question gets 200: outside, the proxy's header turns it away.
  compose exec -T app bun -e "const r = await fetch('http://127.0.0.1:4400$ask'); process.exit(r.status === 200 ? 0 : 1)" >/dev/null 2>&1 || {
    WHY="the app does not answer 200 to its own certificate question"
    return 1
  }
  req "$P$ask"
  expect 404 "tls-allow on the admin host" || return 1
  req "$P$ask" -H "Host: app:4400"
  expect 404 "tls-allow with Host: app:4400" && says "Not found" || return 1
  req "$P/healthz" -H "Host: app:4400"
  expect 404 "healthz with Host: app:4400"
}
step "8c /internal/tls-allow answers 404 from outside, also with Host: app:4400" s_internal

s_no_cert() {
  req "https://no-such-site.localhost:4443/"
  # 35 is a failed TLS handshake; anything else (refused, timed out, a 404 page) is not this.
  [ "$CURL" -eq 35 ] && return 0
  WHY="expected a failed handshake (curl exit 35), got exit $CURL, status $STATUS"
  return 1
}
step "8d a name with no site gets no certificate" s_no_cert

s_redirect() {
  req "http://portal.localhost:4480/login"
  expect 308 "plain HTTP" || return 1
  grep -qi '^location: https://portal.localhost/login' "$T/headers" || {
    WHY="redirects to: $(grep -i '^location' "$T/headers")"
    return 1
  }
}
step "8e plain HTTP on 4480 redirects to HTTPS" s_redirect

# Last of step 8: it blocks this address until the app restarts in step 9.
s_sign_in_block() {
  local i
  for i in $(seq 1 10); do
    post guess /login -H "X-Forwarded-For: 203.0.113.$i" --data-urlencode "email=$OWNER" --data "password=wrong-password"
    expect 401 "wrong password number $i" || return 1
  done
  post guess /login -H "X-Forwarded-For: 203.0.113.99" --data-urlencode "email=$OWNER" --data-urlencode "password=$OWNER_PW"
  expect 429 "right password with a new made-up address" && says "Too many failed sign-ins."
}
step "8f a made-up X-Forwarded-For does not reset the sign-in block" s_sign_in_block

s_restart() {
  compose restart app caddy >/dev/null 2>&1 || {
    WHY="compose restart failed"
    return 1
  }
  wait_ready && serves "$T/v1.html" "after the restart"
}
step "9 after restarting app and caddy the published site is still served" s_restart

stop_app() {
  local code
  compose stop app >/dev/null 2>&1 || {
    WHY="compose stop failed"
    return 1
  }
  code=$(docker inspect -f '{{.State.ExitCode}}' "$(compose ps -aq app)")
  [ "$code" = 0 ] || {
    WHY="the app did not stop cleanly: exit code $code"
    return 1
  }
}
s_backup() {
  stop_app || return 1
  compose run --rm --no-deps -T app tar -C /data -cf - . >"$T/portal-backup.tar" 2>"$T/backup.log" || {
    WHY="backup failed: $(tail -3 "$T/backup.log")"
    return 1
  }
  tar -tf "$T/portal-backup.tar" >"$T/backup.list" && grep -qx './portal.db' "$T/backup.list" && grep -q '^\./sites/.*\.html$' "$T/backup.list" || {
    WHY="the archive holds no database or no version file"
    return 1
  }
  compose start app >/dev/null 2>&1 || {
    WHY="compose start failed"
    return 1
  }
  # "start" does not wait, and "up" would hide a "start" that does nothing: only ask until the app answers.
  local i
  for i in $(seq 1 30); do
    serves "$T/v1.html" "after the backup" && return 0
    sleep 1
  done
  return 1
}
step "10a stop the app cleanly, copy the data volume out, start it again: the site is served" s_backup

s_wipe() {
  # Never wipe without a copy to restore.
  [ -s "$T/portal-backup.tar" ] || {
    WHY="no backup"
    return 1
  }
  compose rm -sf app >/dev/null 2>&1 && docker volume rm "${PROJECT}_portal_data" >/dev/null || {
    WHY="could not remove the data volume"
    return 1
  }
  wait_ready && gone "after the wipe"
}
step "10b remove the data volume and start fresh: the site is gone" s_wipe

s_restore() {
  stop_app || return 1
  compose run --rm --no-deps -T app sh -c 'find /data -mindepth 1 -delete && tar -C /data -xf -' <"$T/portal-backup.tar" >"$T/restore.log" 2>&1 || {
    WHY="restore failed: $(tail -3 "$T/restore.log")"
    return 1
  }
  wait_ready && serves "$T/v1.html" "after the restore" || return 1
  sign_in owner "$OWNER" "$OWNER_PW" || return 1
  # A write after the restore shows the files belong to the app's user.
  upload owner "$T/v2.html"
  expect 303 "upload after the restore"
}
step "10c restore the copy: the site is served, the owner signs in and can upload" s_restore

s_wrong_setting() {
  # "up" fails here by design: the app exits and never turns healthy.
  if bad_compose up -d --build --wait --wait-timeout 60 app >"$T/bad-up.log" 2>&1; then
    WHY="the app became healthy with a password that is too short"
    return 1
  fi
  bad_compose logs app >"$T/bad.log" 2>&1
  grep -qF "OWNER_PASSWORD: Use a password of 10 to 200 characters." "$T/bad.log" || {
    WHY="the log does not say what is wrong: $(tail -3 "$T/bad.log" | tr '\n' ' ') up: $(tail -3 "$T/bad-up.log" | tr '\n' ' ')"
    return 1
  }
  ! grep -qF "is listening" "$T/bad.log" || {
    WHY="the app is listening although a setting is wrong"
    return 1
  }
}
step "11a a wrong setting is named in the log and the app does not serve" s_wrong_setting

s_forgotten_password() {
  local old=$OWNER_PW new
  new="Reset-$(openssl rand -hex 8)"
  compose exec -e NEW_PASSWORD="$new" app bun src/cli.ts set-password "$OWNER" >"$T/cli.log" 2>&1 </dev/null || {
    WHY="set-password failed: $(tail -3 "$T/cli.log" | tr '\n' ' ')"
    return 1
  }
  post guess /login --data-urlencode "email=$OWNER" --data-urlencode "password=$old"
  expect 401 "sign in with the old password" || return 1
  sign_in owner "$OWNER" "$new" || return 1
  OWNER_PW=$new
}
step "11b the forgotten-password command: the new password works, the old one does not" s_forgotten_password

s_update() {
  local before after
  before=$(compose ps -q app)
  # Forced, so the containers are replaced as they are when the code has changed.
  wait_ready --build --force-recreate || return 1
  after=$(compose ps -q app)
  [ -n "$after" ] && [ "$after" != "$before" ] || {
    WHY="the app container was not replaced"
    return 1
  }
  serves "$T/v1.html" "after the update" && sign_in owner "$OWNER" "$OWNER_PW"
}
step "11c after up -d --build the site is still served and the owner signs in" s_update

finish
