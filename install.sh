#!/usr/bin/env bash
set -euo pipefail

SOURCE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TARGET_DIR="${HOME}/.gemini/config/plugins/agy-html-exporter"

echo "Installing agy-html-exporter..."
echo "  From: ${SOURCE_DIR}"
echo "  To:   ${TARGET_DIR}"

rm -rf "${TARGET_DIR}"
mkdir -p "${TARGET_DIR}"

for item in plugin.json README.md assets skills scripts sidecars; do
  if [[ -e "${SOURCE_DIR}/${item}" ]]; then
    cp -R "${SOURCE_DIR}/${item}" "${TARGET_DIR}/"
  fi
done

echo ""
echo "Installed successfully!"
echo "Next steps:"
echo "  1. Open Antigravity -> Customizations / Plugins"
echo "  2. Enable or refresh 'HTML Conversation Exporter' (restart if the panel does not appear yet)"
echo "  3. Open 'HTML Export' in the right side pane, or run /export-html in chat."
