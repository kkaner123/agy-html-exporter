#!/usr/bin/env bash
set -euo pipefail

TARGET_DIR="${HOME}/.gemini/config/plugins/agy-html-exporter"

if [[ -d "${TARGET_DIR}" ]]; then
  rm -rf "${TARGET_DIR}"
  echo "Removed ${TARGET_DIR}"
  echo "Restart Antigravity (or refresh Plugins) to unload the plugin completely."
else
  echo "Plugin directory not found: ${TARGET_DIR}"
fi
