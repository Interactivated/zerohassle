#!/bin/bash

# Promote canary widget to stable
# This copies the tested canary build to the stable production folder and
# syncs WIDGET_VERSION_LIVE so future stable builds + the loader stay in lockstep.

CANARY_DIR="public/canary"
STABLE_DIR="public/live"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

read_version_file() {
  local f="$1"
  [ -f "$f" ] && cat "$f" | tr -d '[:space:]' || true
}

DEFAULT_ASSET_VERSION="$(read_version_file "$SCRIPT_DIR/WIDGET_VERSION_CANARY")"
[ -z "$DEFAULT_ASSET_VERSION" ] && DEFAULT_ASSET_VERSION="$(read_version_file "$SCRIPT_DIR/WIDGET_VERSION")"

WIDGET_ASSET_VERSION="${WIDGET_ASSET_VERSION:-$DEFAULT_ASSET_VERSION}"
if [ -z "$WIDGET_ASSET_VERSION" ]; then
  echo "❌ WIDGET_VERSION_CANARY missing or empty at $SCRIPT_DIR/WIDGET_VERSION_CANARY"
  exit 1
fi

WIDGET_JS="zerohassle-chat-widget.${WIDGET_ASSET_VERSION}.js"
WIDGET_CSS="zerohassle-chat-widget.${WIDGET_ASSET_VERSION}.css"

echo "Promoting widget from canary to stable (asset version: ${WIDGET_ASSET_VERSION})..."

# Check if canary files exist
if [ ! -f "$CANARY_DIR/$WIDGET_JS" ]; then
  echo "❌ Error: Canary widget not found at $CANARY_DIR/$WIDGET_JS"
  echo "   Run ./build-widget.sh first to build the canary version"
  exit 1
fi

# Copy widget files
cp "$CANARY_DIR/$WIDGET_JS" "$STABLE_DIR/$WIDGET_JS"
echo "✓ Copied $WIDGET_JS"

if [ -f "$CANARY_DIR/$WIDGET_CSS" ]; then
  cp "$CANARY_DIR/$WIDGET_CSS" "$STABLE_DIR/$WIDGET_CSS"
  echo "✓ Copied $WIDGET_CSS"
fi

# Copy loader if it exists in canary
if [ -f "$CANARY_DIR/chat-widget-loader.js" ]; then
  cp "$CANARY_DIR/chat-widget-loader.js" "$STABLE_DIR/chat-widget-loader.js"
  echo "✓ Copied chat-widget-loader.js"
fi

# Sync WIDGET_VERSION_LIVE so subsequent stable builds use this filename
echo "$WIDGET_ASSET_VERSION" > "$SCRIPT_DIR/WIDGET_VERSION_LIVE"
echo "✓ Updated WIDGET_VERSION_LIVE → $WIDGET_ASSET_VERSION"

cat <<EOF

✅ Widget promoted from canary to stable!
   All widgets using 'stable' version will now receive ${WIDGET_ASSET_VERSION}

⚠️  Next steps:
   1. Update WIDGET_ASSET_VERSION_LIVE in public/chat-widget-loader.js and
      public/live/chat-widget-loader.js to "${WIDGET_ASSET_VERSION}" so the
      loader requests the new file for stable customers.
   2. Commit and push:
        git add . && git commit -m 'chore: promote widget ${WIDGET_ASSET_VERSION} to stable' && git push
   3. Or run the GitHub Action: .github/workflows/promote-widget.yml
EOF
