#!/bin/sh
# Downloads the world map once and saves it into data/world.js,
# so the game never needs the internet. Run from the project folder.
set -e
mkdir -p data
curl -fL "https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-50m.json" -o /tmp/countries-50m.json
{ printf 'window.WORLD_TOPO='; cat /tmp/countries-50m.json; printf ';\n'; } > data/world.js
echo "Saved data/world.js ($(wc -c < data/world.js) bytes). Commit it and push."
