#!/usr/bin/env bash
set -euo pipefail

# Validates every skill. See validate-skills.js.
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
exec node "$SCRIPT_DIR/validate-skills.js"
