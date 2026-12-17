#!/bin/bash

# Determine which version to build (default: canary for development)
WIDGET_VERSION="${WIDGET_VERSION:-canary}"

# Per-channel asset version files (single source of truth for filename):
#   - WIDGET_VERSION_CANARY  → used when building canary
#   - WIDGET_VERSION_LIVE    → used when building stable
# Falls back to legacy WIDGET_VERSION file if a per-channel file is missing.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

read_version_file() {
  local f="$1"
  [ -f "$f" ] && cat "$f" | tr -d '[:space:]' || true
}

if [ "$WIDGET_VERSION" = "canary" ]; then
  DEFAULT_ASSET_VERSION="$(read_version_file "$SCRIPT_DIR/WIDGET_VERSION_CANARY")"
  [ -z "$DEFAULT_ASSET_VERSION" ] && DEFAULT_ASSET_VERSION="$(read_version_file "$SCRIPT_DIR/WIDGET_VERSION")"
else
  DEFAULT_ASSET_VERSION="$(read_version_file "$SCRIPT_DIR/WIDGET_VERSION_LIVE")"
  [ -z "$DEFAULT_ASSET_VERSION" ] && DEFAULT_ASSET_VERSION="$(read_version_file "$SCRIPT_DIR/WIDGET_VERSION")"
fi

WIDGET_ASSET_VERSION="${WIDGET_ASSET_VERSION:-$DEFAULT_ASSET_VERSION}"
if [ -z "$WIDGET_ASSET_VERSION" ]; then
  echo "❌ No widget asset version found. Expected WIDGET_VERSION_CANARY or WIDGET_VERSION_LIVE in $SCRIPT_DIR"
  exit 1
fi

echo "Building widget version: $WIDGET_VERSION"
echo "Using widget asset version: $WIDGET_ASSET_VERSION"

if [ "$WIDGET_VERSION" = "canary" ]; then
  # Build to canary folder for staging/testing
  BUILD_WIDGET=true WIDGET_VERSION=canary WIDGET_ASSET_VERSION="$WIDGET_ASSET_VERSION" npm run build
  OUT_DIR="public/canary"
  echo "✅ Canary widget built to $OUT_DIR/"
  echo "   Then run ./promote-widget.sh to promote to stable"
else
  # Build directly to stable (production)
  BUILD_WIDGET=true WIDGET_VERSION=stable WIDGET_ASSET_VERSION="$WIDGET_ASSET_VERSION" npm run build
  OUT_DIR="public/live"
  echo "✅ Stable widget built to $OUT_DIR/"
fi

# Minify the widget JS with terser (aggressive settings for smallest output)
WIDGET_JS="$OUT_DIR/zerohassle-chat-widget.${WIDGET_ASSET_VERSION}.js"
if [ -f "$WIDGET_JS" ]; then
  BEFORE=$(wc -c < "$WIDGET_JS")
  echo "Minifying widget JS: $WIDGET_JS (before: ${BEFORE} bytes)"
  npx terser "$WIDGET_JS" -o "$WIDGET_JS" \
    --ecma 2020 \
    --compress passes=3,booleans=false,drop_console=true,pure_funcs=['console.log','console.debug','console.info'],unsafe_arrows=true,unsafe_methods=true,toplevel=true \
    --mangle toplevel=true \
    --format comments=false
  AFTER=$(wc -c < "$WIDGET_JS")
  SAVED=$((BEFORE - AFTER))
  PERCENT=$((100 * SAVED / BEFORE))
  echo "✅ Widget JS minified: ${AFTER} bytes (saved ${SAVED} bytes, ${PERCENT}%)"
  # Report gzip + brotli equivalents so CI logs reflect on-the-wire size
  GZ=$(gzip -9c "$WIDGET_JS" | wc -c)
  echo "   gzip -9:  ${GZ} bytes"
  if command -v brotli >/dev/null 2>&1; then
    BR=$(brotli -q 11 -c "$WIDGET_JS" | wc -c)
    echo "   brotli q11: ${BR} bytes"
  fi
else
  echo "⚠️ Widget JS not found at $WIDGET_JS, skipping minification"
fi

# Canary only: ship the scoped atlas-dark theme stylesheet next to the bundle
# (the bundle also inlines it; this file is a static reference copy).
if [ "$WIDGET_VERSION" = "canary" ] && [ -f "src/widget/atlas-dark.css" ]; then
  cp src/widget/atlas-dark.css "$OUT_DIR/zerohassle-chat-widget.${WIDGET_ASSET_VERSION}.css"
  echo "✅ Copied atlas-dark theme CSS to $OUT_DIR/zerohassle-chat-widget.${WIDGET_ASSET_VERSION}.css"
fi
