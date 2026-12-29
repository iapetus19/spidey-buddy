#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
ELECTRON_BIN="$APP_DIR/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron"
PLIST_PATH="$HOME/Library/LaunchAgents/com.priyanshu.desktop-buddy.plist"

if [[ ! -x "$ELECTRON_BIN" ]]; then
  echo "Electron binary not found at: $ELECTRON_BIN"
  echo "Run npm install inside $APP_DIR first."
  exit 1
fi

mkdir -p "$HOME/Library/LaunchAgents"

cat <<PLIST > "$PLIST_PATH"
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.priyanshu.desktop-buddy</string>
  <key>ProgramArguments</key>
  <array>
    <string>$ELECTRON_BIN</string>
    <string>$APP_DIR</string>
  </array>
  <key>WorkingDirectory</key>
  <string>$APP_DIR</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>ProcessType</key>
  <string>Interactive</string>
  <key>StandardOutPath</key>
  <string>/tmp/desktop-buddy.log</string>
  <key>StandardErrorPath</key>
  <string>/tmp/desktop-buddy.err.log</string>
</dict>
</plist>
PLIST

# Stop any older LaunchAgent instance cleanly, then start the new one
launchctl bootout "gui/$(id -u)" "$PLIST_PATH" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST_PATH"
launchctl kickstart -k "gui/$(id -u)/com.priyanshu.desktop-buddy"

echo "Installed & started auto-launch agent:"
echo "  $PLIST_PATH"
echo "Logs: /tmp/desktop-buddy.log"
