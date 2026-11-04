#!/usr/bin/env bash
# 產生 Live Demo 靜態網站到 dist/demo/：用真正的側邊欄程式碼 + demo/shim.js 模擬 chrome.* 與示範資料
set -euo pipefail
cd "$(dirname "$0")/.."
out=dist/demo
rm -rf "$out" && mkdir -p "$out/store/src"
cp -r sidepanel lib ui icons "$out/"
cp store/src/demo.mjs "$out/store/src/"
cp demo/index.html demo/shim.js "$out/"
sed -e 's#href="\.\./ui/#href="ui/#; s#src="\.\./icons/#src="icons/#' \
    -e 's#href="sidepanel.css"#href="sidepanel/sidepanel.css"#' \
    -e 's#<script type="module" src="sidepanel.js"></script>#<script src="shim.js"></script>\n  <script type="module" src="sidepanel/sidepanel.js"></script>#' \
    sidepanel/sidepanel.html > "$out/panel.html"
grep -q 'shim.js' "$out/panel.html"
echo "$out"
