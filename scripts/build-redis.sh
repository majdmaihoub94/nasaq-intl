#!/usr/bin/env bash
# Builds redis-server into .local/bin for machines without Redis or Docker.
# Development and tests only. Production uses Railway's Redis.
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION=7.4.2
SHA256=4ddebbf09061cbb589011786febdb34f29767dd7f89dbe712d2b68e808af6a1f
WORK=.local/redis-src
mkdir -p .local/bin "$WORK"
curl -fsSL "https://download.redis.io/releases/redis-$VERSION.tar.gz" -o "$WORK/redis.tar.gz"
echo "$SHA256  $WORK/redis.tar.gz" | shasum -a 256 -c -
tar xzf "$WORK/redis.tar.gz" -C "$WORK"
# Command Line Tools can default to an SDK newer than their own linker supports.
if [[ "$(uname)" == Darwin && -z "${SDKROOT:-}" ]]; then
  SDK="/Library/Developer/CommandLineTools/SDKs/MacOSX$(sw_vers -productVersion | cut -d. -f1).sdk"
  [[ -d "$SDK" ]] && export SDKROOT="$SDK"
fi
make -C "$WORK/redis-$VERSION" MALLOC=libc BUILD_TLS=no >"$WORK/build.log" 2>&1 || { tail -20 "$WORK/build.log"; exit 1; }
cp "$WORK/redis-$VERSION/src/redis-server" .local/bin/
rm -rf "$WORK"
.local/bin/redis-server --version
