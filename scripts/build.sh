#!/usr/bin/env bash
set -euo pipefail

project_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
dist_root="$project_root/dist"
cd "$project_root"
mkdir -p worker
node scripts/assemble.mjs

rm -rf "$dist_root"
mkdir -p "$dist_root/server" "$dist_root/.openai"
cp "$project_root/worker/index.js" "$dist_root/server/index.js"
# Keep the deployment-specific project identifier out of the public tree.
if [[ -f .openai/hosting.json ]]; then
  cp .openai/hosting.json "$dist_root/.openai/hosting.json"
else
  printf '%s\n' '{"d1":null,"r2":"BUCKET"}' > "$dist_root/.openai/hosting.json"
fi

echo "Built $dist_root"
