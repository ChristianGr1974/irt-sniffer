#!/bin/sh
# Baut die IRT-ESP-Firmware für den Wemos D1 mini. "./build.sh upload" flasht zusätzlich per USB.
set -e
cd "$(dirname "$0")"
git submodule update --init IRT-ESP
# Eigene Änderungen an IRT-ESP (Weboberfläche, Rücklauf) liegen als Patch hier, das Submodul bleibt beim Original.
if ! git -C IRT-ESP apply --reverse --check ../patches/irt-esp.patch 2>/dev/null; then
  git -C IRT-ESP apply ../patches/irt-esp.patch 2>/dev/null || {
    echo "IRT-ESP enthält Änderungen, die nicht im Patch stehen. Erst übernehmen: git -C IRT-ESP diff > patches/irt-esp.patch" >&2
    exit 1
  }
fi
[ -d webui/node_modules ] || (cd webui && npm ci --no-audit --no-fund --loglevel=error)
node webui/build.js
if [ "$1" = upload ]; then pio run -t upload; else pio run; fi
