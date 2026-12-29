#!/usr/bin/env bash
# Builds dist/ on the NUC, where Caddy serves it as https://chess.tido.site.
set -euo pipefail
cd "$(dirname "$0")/.."

npm ci
npm run build

# vite build rewrites dist/index.html, so the analytics tag has to go back in every time.
umami="$HOME/www/scripts/umami-add-site.sh"
if [[ -f "$umami" ]]; then
  bash "$umami" chess chess.tido.site "$PWD/dist/index.html"
else
  echo "Skipped analytics: $umami not found"
fi

echo "Built $PWD/dist"
