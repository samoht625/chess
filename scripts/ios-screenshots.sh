#!/usr/bin/env bash
# Launches a Debug build in iPhone, iPhone Duo and iPad simulators and saves screenshots.
# Usage: APP_PATH=.../TinyChess.app SHOTS_DIR=out scripts/ios-screenshots.sh
# With DUOCTL set to the path of duoctl (github.com/skarol/duoctl), the iPhone Duo is also shot unfolded.
set -uo pipefail

APP_PATH="${APP_PATH:-ios/build/Build/Products/Debug-iphonesimulator/TinyChess.app}"
SHOTS_DIR="${SHOTS_DIR:-ios/build/shots}"
BUNDLE_ID="${IOS_BUNDLE_ID:-$(sed -n 's/^TINYCHESS_BUNDLE_ID[[:space:]]*=[[:space:]]*//p' ios/Config/App.xcconfig)}"
WAIT="${SHOT_WAIT:-60}"
mkdir -p "$SHOTS_DIR"

find_device() {
  xcrun simctl list devices available -j | python3 -c '
import json, re, sys
want = re.compile(sys.argv[1])
found = [(rt, d["name"], d["udid"]) for rt, ds in json.load(sys.stdin)["devices"].items() if "iOS" in rt
         for d in ds if d.get("isAvailable") and want.search(d["name"])]
print(max(found)[2] if found else "")' "$1"
}

# The iPhone Duo has two displays, and simctl may pick the one that is off.
active_display() {
  xcrun devicectl device info displays -d "$1" --json-output - 2>/dev/null | python3 -c '
import json, sys
try:
    displays = json.load(sys.stdin)["result"]["displays"]
except Exception:
    displays = []
print(next((str(d["displayId"]) for d in displays if d.get("active") and d.get("name", "").startswith("LCD")), ""))'
}

capture() { # udid name
  local out id
  if [[ "$2" == duo* ]]; then
    id=$(active_display "$1")
    if [[ -n "$id" ]] && xcrun simctl io "$1" screenshot --display="$id" "$SHOTS_DIR/$2.png" >/dev/null 2>&1; then return 0; fi
  fi
  if out=$(xcrun simctl io "$1" screenshot "$SHOTS_DIR/$2.png" 2>&1); then return 0; fi
  # When simctl asks for a display, the error lists them.
  local ids
  ids=$(echo "$out" | sed -n 's/.*--display=\([A-Za-z0-9-]*\).*/\1/p')
  [[ -n "$ids" ]] || { echo "$out"; return 0; }
  local best=""
  for id in $ids; do
    local file="$SHOTS_DIR/$2-display$id.png"
    xcrun simctl io "$1" screenshot --display="$id" "$file" >/dev/null 2>&1 || { echo "No capture of display $id"; continue; }
    # The display that is off gives a black, and so smaller, picture.
    if [[ -z "$best" ]]; then best="$file"
    elif [[ $(wc -c < "$file") -gt $(wc -c < "$best") ]]; then rm -f "$best"; best="$file"
    else rm -f "$file"; fi
  done
  [[ -z "$best" ]] || mv "$best" "$SHOTS_DIR/$2.png"
}

TURN=""
shoot() { # udid tmp name scene
  xcrun simctl terminate "$1" "$BUNDLE_ID" >/dev/null 2>&1
  local marker="$2/staged"
  mkdir -p "$2"
  rm -f "$marker"
  node scripts/ios-stage.mjs "$4" > "$2/stage.js" || return 0
  xcrun simctl launch "$1" "$BUNDLE_ID" -staged YES ${TURN:+-landscape YES} >/dev/null || return 0
  local waited=0
  while [[ ! -f "$marker" && $waited -lt $WAIT ]]; do sleep 1; waited=$((waited + 1)); done
  echo "$3: $(cat "$marker" 2>/dev/null || echo "not ready after ${WAIT}s")"
  sleep 1
  capture "$1" "$3"
}

device() { # udid label scenes...
  local udid="$1" label="$2" data; shift 2
  [[ -n "$udid" ]] || { echo "No $label simulator"; return 0; }
  xcrun simctl boot "$udid" >/dev/null 2>&1
  xcrun simctl bootstatus "$udid" -b >/dev/null || return 0
  xcrun simctl install "$udid" "$APP_PATH" || return 0
  data=$(xcrun simctl get_app_container "$udid" "$BUNDLE_ID" data) || return 0
  for scene in "$@"; do
    TURN=""
    [[ "$scene" == side:* ]] && TURN=1
    shoot "$udid" "$data/tmp" "$label-${scene/:/-}" "${scene#side:}"
  done
  TURN=""
  if [[ "$label" == duo && -n "${DUOCTL:-}" ]]; then
    if "$DUOCTL" -d "$udid" open >/dev/null; then
      for scene in "$@"; do shoot "$udid" "$data/tmp" "duo-open-$scene" "$scene"; done
      "$DUOCTL" -d "$udid" close >/dev/null
    else
      echo "Could not unfold the iPhone Duo"
    fi
  fi
  xcrun simctl shutdown "$udid" >/dev/null 2>&1
}

device "$(find_device 'iPhone \d+ Pro$')" iphone home game cost settings
device "$(find_device 'iPhone Duo')" duo game result home
device "$(find_device 'iPad Pro')" ipad game result side:home side:game side:cost side:win
device "$(find_device 'iPad mini')" ipad-mini home side:result
