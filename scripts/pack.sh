#!/usr/bin/env bash
# 打包成上傳 Chrome 線上應用程式商店用的 zip：只放擴充本體，不含 store/、test/、docs/
set -euo pipefail
cd "$(dirname "$0")/.."
ver=$(node -p "require('./manifest.json').version")
mkdir -p dist
out="dist/delivery-review-radar-$ver.zip"
rm -f "$out"
zip -rq "$out" manifest.json background.js content lib sidepanel options ui icons -x "content/package.json" "*.DS_Store"
echo "$out"
