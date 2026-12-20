#!/usr/bin/env bash
# Installs the MuonHub agent on macOS (spec 0104 FR6): Node.js 24 for this Mac's processor, refused
# unless its SHA-256 matches nodejs.org's SHASUMS256.txt (and, when gpg is installed, that file's
# signature verifies); the agent bundle; a hidden role account `_muonhub`; the directories under
# /Library/Application Support/MuonHub (configuration 0640, state 0700, owned by `_muonhub`); and a
# launchd daemon that starts at boot and restarts the agent when it stops.
#
#   sudo ./deploy/macos/install.sh --bundle agent-bundle.tar.gz \
#        --serial usb-serial:<number from "muonhub-agent ports">
#        [--node-version 24.x.y] [--bundle-sha256 <hex>] [--skip-gpg] [--dry-run]
#
# --dry-run prints every step and changes nothing (no sudo needed). Not yet run on a Mac: the
# first installation at the laboratory is its check (spec 0104 "Validation in practice").
set -euo pipefail

HERE="$(cd "$(dirname "$0")/.." && pwd)"
PREFIX="/usr/local/muonhub"
DATA="/Library/Application Support/MuonHub"
LABEL="muonhub.agent"
PLIST="/Library/LaunchDaemons/${LABEL}.plist"
LOGS="/Library/Logs/MuonHub"
USER_NAME="_muonhub"
BUNDLE="" BUNDLE_SHA256="" NODE_VERSION="" SERIAL="" SKIP_GPG=0 DRY_RUN=0

die() { echo "install: $*" >&2; exit 1; }
step() {
  if [[ $DRY_RUN -eq 1 ]]; then echo "dry run: $1"; return 0; fi
  echo "install: $1"
  shift
  "$@"
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --bundle) BUNDLE="${2:-}"; shift 2 ;;
    --bundle-sha256) BUNDLE_SHA256="${2:-}"; shift 2 ;;
    --node-version) NODE_VERSION="${2:-}"; shift 2 ;;
    --serial) SERIAL="${2:-}"; shift 2 ;;
    --skip-gpg) SKIP_GPG=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    *) die "unknown option: $1" ;;
  esac
done

[[ $DRY_RUN -eq 1 || $EUID -eq 0 ]] || die "run with sudo (or add --dry-run)"
[[ $DRY_RUN -eq 1 || "$(uname -s)" == "Darwin" ]] || die "this installer is for macOS"
case "$(uname -m)" in
  arm64) ARCH="darwin-arm64" ;;
  x86_64) ARCH="darwin-x64" ;;
  *) die "unsupported processor: $(uname -m)" ;;
esac
if [[ -n "$SERIAL" ]]; then
  [[ "$SERIAL" =~ ^(usb-serial:[A-Za-z0-9._-]{1,64}|/dev/cu\.[A-Za-z0-9._-]+)$ ]] \
    || die "--serial must be usb-serial:<serial number> (see 'muonhub-agent ports') or /dev/cu.<name>; got '$SERIAL'"
fi
if [[ -n "$BUNDLE_SHA256" ]]; then
  [[ "$BUNDLE_SHA256" =~ ^[0-9a-fA-F]{64}$ ]] || die "--bundle-sha256 must be 64 hex digits"
fi
[[ $DRY_RUN -eq 1 || ( -n "$BUNDLE" && -f "$BUNDLE" ) ]] \
  || die "--bundle <agent tarball> is required (see docs/operations/AGENT.md)"
[[ -z "$NODE_VERSION" || "$NODE_VERSION" =~ ^24\.[0-9]+\.[0-9]+$ ]] || die "--node-version must be 24.x.y"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
BASE="https://nodejs.org/dist"

install_node() {
  if [[ -z "$NODE_VERSION" ]]; then
    curl -fsSL "$BASE/latest-v24.x/SHASUMS256.txt" -o "$TMP/latest.txt"
    NODE_VERSION="$(grep -o "node-v24\.[0-9]*\.[0-9]*-${ARCH}\.tar\.gz" "$TMP/latest.txt" | head -n1 \
      | sed "s/node-v//; s/-${ARCH}.tar.gz//")"
    [[ -n "$NODE_VERSION" ]] || die "could not determine the latest Node 24 version"
  fi
  local tarball="node-v${NODE_VERSION}-${ARCH}.tar.gz"
  curl -fsSL "$BASE/v${NODE_VERSION}/${tarball}" -o "$TMP/${tarball}"
  curl -fsSL "$BASE/v${NODE_VERSION}/SHASUMS256.txt" -o "$TMP/SHASUMS256.txt"
  if [[ $SKIP_GPG -eq 0 ]] && command -v gpg >/dev/null; then
    curl -fsSL "$BASE/v${NODE_VERSION}/SHASUMS256.txt.sig" -o "$TMP/SHASUMS256.txt.sig" \
      || die "could not download SHASUMS256.txt.sig (use --skip-gpg to rely on the checksum only)"
    gpg --verify "$TMP/SHASUMS256.txt.sig" "$TMP/SHASUMS256.txt" >/dev/null 2>&1 \
      || die "GPG verification of SHASUMS256.txt failed (import the Node release keys, or pass --skip-gpg)"
  elif [[ $SKIP_GPG -eq 0 ]]; then
    echo "install: note: gpg is not installed; the Node.js download is verified by SHA-256 only" >&2
  fi
  ( cd "$TMP" && grep " ${tarball}\$" SHASUMS256.txt | shasum -a 256 -c - ) \
    || die "SHA-256 of ${tarball} does not match SHASUMS256.txt; refusing to install"
  mkdir -p "$PREFIX"
  tar -xzf "$TMP/${tarball}" -C "$PREFIX"
  chown -R root:wheel "$PREFIX/node-v${NODE_VERSION}-${ARCH}"
  ln -sfn "$PREFIX/node-v${NODE_VERSION}-${ARCH}" "$PREFIX/node"
  "$PREFIX/node/bin/node" --version
}

install_bundle() {
  if [[ -n "$BUNDLE_SHA256" ]]; then
    echo "${BUNDLE_SHA256}  ${BUNDLE}" | shasum -a 256 -c - >/dev/null \
      || die "SHA-256 of the agent bundle does not match --bundle-sha256; refusing to install"
  fi
  rm -rf "$PREFIX/agent.new" && mkdir -p "$PREFIX/agent.new"
  tar -xzf "$BUNDLE" -C "$PREFIX/agent.new" --strip-components=1
  [[ -f "$PREFIX/agent.new/dist/cli.js" ]] || die "the bundle has no dist/cli.js"
  rm -rf "$PREFIX/agent.old"
  [[ -d "$PREFIX/agent" ]] && mv "$PREFIX/agent" "$PREFIX/agent.old"
  mv "$PREFIX/agent.new" "$PREFIX/agent"
  chown -R root:wheel "$PREFIX/agent"
}

create_account() {
  dscl . -read "/Users/${USER_NAME}" >/dev/null 2>&1 && return 0
  # The first free id below 500 (hidden role accounts live there).
  local id=300
  while dscl . -list /Users UniqueID | awk '{print $2}' | grep -qx "$id" \
    || dscl . -list /Groups PrimaryGroupID | awk '{print $2}' | grep -qx "$id"; do
    id=$((id + 1))
    [[ $id -lt 500 ]] || die "no free id below 500 for ${USER_NAME}"
  done
  dscl . -create "/Groups/${USER_NAME}" PrimaryGroupID "$id"
  dscl . -create "/Users/${USER_NAME}" UniqueID "$id"
  dscl . -create "/Users/${USER_NAME}" PrimaryGroupID "$id"
  dscl . -create "/Users/${USER_NAME}" UserShell /usr/bin/false
  dscl . -create "/Users/${USER_NAME}" NFSHomeDirectory "$DATA/state"
  dscl . -create "/Users/${USER_NAME}" IsHidden 1
}

create_dirs() {
  install -d -o root -g "$USER_NAME" -m 0750 "$DATA"
  install -d -o "$USER_NAME" -g "$USER_NAME" -m 0700 "$DATA/state"
  install -d -o "$USER_NAME" -g "$USER_NAME" -m 0750 "$DATA/run"
  install -d -o "$USER_NAME" -g "$USER_NAME" -m 0750 "$LOGS"
}

write_config() {
  [[ -f "$DATA/agent.json" ]] && return 0
  local device="${SERIAL:-usb-serial:REPLACE-WITH-YOUR-DEVICE}"
  sed "s#/dev/serial/by-id/REPLACE-WITH-YOUR-DEVICE#${device}#" "$HERE/agent.example.json" >"$TMP/agent.json"
  install -o root -g "$USER_NAME" -m 0640 "$TMP/agent.json" "$DATA/agent.json"
  echo "install: wrote $DATA/agent.json - edit the device and the Firebase settings"
}

write_command() {
  mkdir -p /usr/local/bin
  cat >/usr/local/bin/muonhub-agent <<WRAP
#!/bin/sh
exec "$PREFIX/node/bin/node" "$PREFIX/agent/dist/cli.js" "\$@"
WRAP
  chmod 0755 /usr/local/bin/muonhub-agent
}

write_daemon() {
  cat >"$TMP/${LABEL}.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${PREFIX}/node/bin/node</string>
    <string>${PREFIX}/agent/dist/cli.js</string>
    <string>run</string>
    <string>--config</string>
    <string>${DATA}/agent.json</string>
  </array>
  <key>UserName</key><string>${USER_NAME}</string>
  <key>GroupName</key><string>${USER_NAME}</string>
  <key>WorkingDirectory</key><string>${DATA}/state</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>StandardOutPath</key><string>${LOGS}/agent.log</string>
  <key>StandardErrorPath</key><string>${LOGS}/agent.log</string>
</dict>
</plist>
PLIST
  plutil -lint "$TMP/${LABEL}.plist" >/dev/null || die "the launchd file is not valid"
  install -o root -g wheel -m 0644 "$TMP/${LABEL}.plist" "$PLIST"
}

start_daemon() {
  launchctl bootout system "$PLIST" >/dev/null 2>&1 || true
  if grep -q REPLACE "$DATA/agent.json"; then
    echo "install: the configuration still has REPLACE placeholders; the daemon is installed but NOT started."
    echo "         edit $DATA/agent.json, then: sudo launchctl bootstrap system $PLIST"
  else
    launchctl bootstrap system "$PLIST"
    echo "install: started. Check: sudo muonhub-agent status; tail -f $LOGS/agent.log"
  fi
}

step "download Node.js 24 (${ARCH}) and verify it against nodejs.org's SHASUMS256.txt" install_node
step "install the agent bundle into $PREFIX/agent" install_bundle
step "create the hidden role account ${USER_NAME}" create_account
step "create $DATA (configuration 0640, state 0700) and $LOGS" create_dirs
step "write $DATA/agent.json from the example (only if it does not exist)" write_config
step "write the muonhub-agent command into /usr/local/bin" write_command
step "install the launchd daemon $PLIST (at boot, as ${USER_NAME}, restarted when it stops)" write_daemon
step "start the daemon unless the configuration still has REPLACE placeholders" start_daemon
echo "install: panel address (run on this Mac): sudo muonhub-agent panel-url"
