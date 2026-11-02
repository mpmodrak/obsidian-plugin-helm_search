#!/bin/sh
# Concatenate src/*.js into the single plugin/main.js that Obsidian loads,
# and keep the root manifest.json (read by BRAT and the community directory) in step with plugin/manifest.json.
cd "$(dirname "$0")"
cat src/00-core.js src/10-engine.js src/20-launcher.js src/30-settings.js src/40-plugin.js > plugin/main.js
cp plugin/manifest.json manifest.json
node --check plugin/main.js && echo "built plugin/main.js ($(wc -c < plugin/main.js) bytes), syntax ok"
