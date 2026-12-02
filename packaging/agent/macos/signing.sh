#!/usr/bin/env bash
# Apple code signing for the macOS release, run by the release workflow on a macOS runner. It never installs
# or runs project dependencies. Passwords come from environment variables named on the command line.
#
#   signing.sh self-signed --out <file.p12> --password-env NAME
#       A throwaway code signing certificate and key in a PKCS#12 file, for test runs without an Apple
#       account. codesign accepts an untrusted identity.
#   signing.sh keychain --keychain <file> --password-env NAME --p12 <file.p12> --p12-password-env NAME
#       A new keychain holding only that identity, unlocked and added to the user's keychain search list
#       (codesign finds identities only there); prints the identity's SHA-1.
#   signing.sh delete-keychain --keychain <file>
#       Takes the keychain off the search list and deletes it. Safe to run when it was never created.
#   signing.sh codesign --keychain <file> --identity <sha1> --entitlements <plist> [--timestamp] <dir>...
#       Signs every Mach-O file under each <dir> with the hardened runtime. A file named `node` at the top
#       of a <dir> also gets the entitlements (Node's JIT needs them). Then checks each signature.
#
# Release runs pass --timestamp (a secure timestamp from Apple); test runs with a
# self-signed certificate leave it out. Signing changes the files, so a version tree must be signed before
# its manifest is hashed and signed, never after.
set -euo pipefail

die() {
  echo "signing: $*" >&2
  exit 1
}

usage() {
  sed -n '2,15p' "${BASH_SOURCE[0]}" >&2
  exit 2
}

# LibreSSL ships with macOS and writes PKCS#12 files that `security import` reads.
readonly OPENSSL=/usr/bin/openssl

secret() {
  local name="$1"
  [[ "$name" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || die "bad environment variable name '$name'"
  [ -n "${!name:-}" ] || die "environment variable $name is empty"
  printf '%s' "${!name}"
}

cmd_self_signed() {
  local out='' password_env=''
  while [ $# -gt 0 ]; do
    [ $# -ge 2 ] || usage
    case "$1" in
      --out) out="$2" ;;
      --password-env) password_env="$2" ;;
      *) usage ;;
    esac
    shift 2
  done
  [ -n "$out" ] && [ -n "$password_env" ] || usage
  [ ! -e "$out" ] || die "$out exists"
  secret "$password_env" >/dev/null
  local work
  work="$(mktemp -d)"
  # shellcheck disable=SC2064 # expand now: the variable is local
  trap "rm -rf '$work'" RETURN
  cat >"$work/req.cnf" <<EOF
[req]
distinguished_name = dn
x509_extensions = ext
prompt = no
[dn]
CN = Gomfeed Agent Test Signing
[ext]
basicConstraints = critical,CA:false
keyUsage = critical,digitalSignature
extendedKeyUsage = critical,codeSigning
EOF
  "$OPENSSL" req -x509 -newkey rsa:2048 -nodes -days 2 -config "$work/req.cnf" \
    -keyout "$work/key.pem" -out "$work/cert.pem" 2>/dev/null || die "could not create the certificate"
  (umask 077 && "$OPENSSL" pkcs12 -export -inkey "$work/key.pem" -in "$work/cert.pem" \
    -name "Gomfeed Agent Test Signing" -out "$out" -passout "env:$password_env") \
    || die "could not write $out"
  echo "self-signed certificate written to $out" >&2
}

cmd_keychain() {
  local keychain='' password_env='' p12='' p12_password_env=''
  while [ $# -gt 0 ]; do
    [ $# -ge 2 ] || usage
    case "$1" in
      --keychain) keychain="$2" ;;
      --password-env) password_env="$2" ;;
      --p12) p12="$2" ;;
      --p12-password-env) p12_password_env="$2" ;;
      *) usage ;;
    esac
    shift 2
  done
  [ -n "$keychain" ] && [ -n "$password_env" ] && [ -n "$p12" ] && [ -n "$p12_password_env" ] || usage
  [ -f "$p12" ] || die "$p12 is missing"
  [ ! -e "$keychain" ] || die "$keychain exists"
  local password p12_password fingerprint
  password="$(secret "$password_env")"
  p12_password="$(secret "$p12_password_env")"
  fingerprint="$("$OPENSSL" pkcs12 -in "$p12" -nokeys -clcerts -passin "env:$p12_password_env" 2>/dev/null \
    | "$OPENSSL" x509 -noout -fingerprint -sha1 2>/dev/null)" || die "cannot read the certificate in $p12"
  fingerprint="${fingerprint#*=}"
  fingerprint="${fingerprint//:/}"
  [[ "$fingerprint" =~ ^[0-9A-F]{40}$ ]] || die "cannot read the certificate fingerprint of $p12"

  security create-keychain -p "$password" "$keychain"
  # Locks again after six hours or on sleep; a run never takes that long.
  security set-keychain-settings -lut 21600 "$keychain"
  security unlock-keychain -p "$password" "$keychain"
  security import "$p12" -k "$keychain" -f pkcs12 -P "$p12_password" -T /usr/bin/codesign >/dev/null
  # Lets codesign use the key without a dialog.
  security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$password" "$keychain" >/dev/null
  local current=() line
  while IFS= read -r line; do
    line="${line#"${line%%[![:space:]]*}"}"
    line="${line#\"}"
    line="${line%\"}"
    [ -n "$line" ] && current+=("$line")
  done < <(security list-keychains -d user)
  security list-keychains -d user -s "$keychain" "${current[@]+"${current[@]}"}"
  echo "$fingerprint"
}

cmd_delete_keychain() {
  local keychain=''
  [ $# -eq 2 ] && [ "$1" = '--keychain' ] || usage
  keychain="$2"
  local keep=() line resolved
  resolved="$(cd "$(dirname "$keychain")" 2>/dev/null && pwd -P)/$(basename "$keychain")" || resolved="$keychain"
  while IFS= read -r line; do
    line="${line#"${line%%[![:space:]]*}"}"
    line="${line#\"}"
    line="${line%\"}"
    [ -n "$line" ] || continue
    [ "$line" = "$keychain" ] || [ "$line" = "$resolved" ] || keep+=("$line")
  done < <(security list-keychains -d user)
  security list-keychains -d user -s "${keep[@]+"${keep[@]}"}"
  if [ -e "$keychain" ]; then security delete-keychain "$keychain"; fi
}

is_macho() {
  file -b "$1" | grep -q '^Mach-O'
}

cmd_codesign() {
  local keychain='' identity='' entitlements='' timestamp='--timestamp=none'
  while [ $# -gt 0 ]; do
    case "$1" in
      --keychain) [ $# -ge 2 ] || usage; keychain="$2"; shift 2 ;;
      --identity) [ $# -ge 2 ] || usage; identity="$2"; shift 2 ;;
      --entitlements) [ $# -ge 2 ] || usage; entitlements="$2"; shift 2 ;;
      --timestamp) timestamp='--timestamp'; shift ;;
      --*) usage ;;
      *) break ;;
    esac
  done
  [ -n "$keychain" ] && [ -n "$identity" ] && [ -n "$entitlements" ] && [ $# -gt 0 ] || usage
  [[ "$identity" =~ ^[0-9A-F]{40}$ ]] || die "the identity must be a certificate SHA-1"
  [ -f "$entitlements" ] || die "$entitlements is missing"
  plutil -lint "$entitlements" >/dev/null || die "$entitlements is not a valid property list"

  local dir file count=0
  for dir in "$@"; do
    [ -d "$dir" ] || die "$dir is not a folder"
    while IFS= read -r -d '' file; do
      is_macho "$file" || continue
      local extra=()
      if [ "$file" = "${dir%/}/node" ]; then extra=(--entitlements "$entitlements"); fi
      codesign --force --sign "$identity" --keychain "$keychain" --options runtime "$timestamp" \
        "${extra[@]+"${extra[@]}"}" "$file"
      codesign --verify --strict --verbose=1 "$file"
      count=$((count + 1))
    done < <(find "$dir" -type f -print0)
  done
  [ "$count" -gt 0 ] || die "no Mach-O file found to sign"
  echo "signed $count Mach-O files" >&2
}

[ $# -ge 1 ] || usage
command="$1"
shift
case "$command" in
  self-signed) cmd_self_signed "$@" ;;
  keychain) cmd_keychain "$@" ;;
  delete-keychain) cmd_delete_keychain "$@" ;;
  codesign) cmd_codesign "$@" ;;
  *) usage ;;
esac
