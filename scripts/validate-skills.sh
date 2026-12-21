#!/usr/bin/env bash
set -euo pipefail

# Validates every skill: Agent Skills frontmatter, referenced files, the scan
# inventory, and the no-remote-rules policy. See validate-skills.js.
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
exec node "$SCRIPT_DIR/validate-skills.js"
