#!/usr/bin/env bash
# Re-copy everything in this repo from the live vault.
# Usage: ./sync-from-vault.sh [vault-path]
# Leaves manifest author fields and repo docs alone; run `git diff` afterwards.
set -euo pipefail

VAULT="${1:-$HOME/notes/obsidian-cpp}"
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
[ -d "$VAULT/.obsidian" ] || { echo "not a vault: $VAULT" >&2; exit 1; }

# repo plugin dir -> vault plugin dir (they differ for interactive-timeline)
declare -A PLUGINS=(
  [corner-hider-trigger]=corner-hider-trigger
  [cpp-inline-auto]=cpp-inline-auto
  [mobile-key-row]=mobile-key-row
  [vim-display-line-fix]=vim-display-line-fix
  [interactive-timeline]=achievement-timeline
)

for repo_dir in "${!PLUGINS[@]}"; do
  src="$VAULT/.obsidian/plugins/${PLUGINS[$repo_dir]}"
  for f in main.js styles.css; do
    [ -f "$src/$f" ] && cp "$src/$f" "$REPO/plugins/$repo_dir/$f"
  done
  # manifest.json is intentionally not synced: the repo copies carry the
  # published author/authorUrl. Bump the version by hand when it changes.
done

for p in vimium-navigation leader-hotkeys-obsidian; do
  cp "$VAULT/.obsidian/plugins/$p/apply-local-patches.py" "$REPO/patches/$p/"
done

for s in "$REPO"/snippets/*.css; do
  cp "$VAULT/.obsidian/snippets/$(basename "$s")" "$s"
done

cp "$VAULT/.obsidian.vimrc" "$REPO/vim/.obsidian.vimrc"
cp "$VAULT/Templater-templates/Timestamp.md" "$REPO/templates/Timestamp.md"

# The vault copy of cpp-inline-auto ships my own folder scope as its DEFAULTS.
"$REPO/tools/neutralise-defaults.py"

echo "synced from $VAULT"
git -C "$REPO" status --short
