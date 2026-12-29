#!/usr/bin/env bash
set -euo pipefail

REPO_URL="${SPIDEY_REPO:-https://github.com/iapetus19/spidey-buddy.git}"
INSTALL_DIR="$HOME/.spidey-buddy"
LABEL="com.spidey.desktop-buddy"
PLIST="$HOME/Library/LaunchAgents/${LABEL}.plist"
UID_NUM="$(id -u)"

echo "Installing Spidey Desktop Buddy..."

if ! command -v git >/dev/null 2>&1; then
  echo "Error: git is required. Run: xcode-select --install"
  exit 1
fi

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "Error: Node.js is required. Install it via: brew install node"
  exit 1
fi

if [[ -d "$INSTALL_DIR/.git" ]]; then
  echo "Updating existing install in $INSTALL_DIR..."
  git -C "$INSTALL_DIR" pull --ff-only
else
  rm -rf "$INSTALL_DIR"
  git clone --depth 1 "$REPO_URL" "$INSTALL_DIR"
fi

cd "$INSTALL_DIR"
npm install --no-audit --no-fund

ELECTRON_BIN="$INSTALL_DIR/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron"
if [[ ! -x "$ELECTRON_BIN" ]]; then
  echo "Error: Electron binary missing after npm install."
  exit 1
fi

mkdir -p "$HOME/Library/LaunchAgents"
cat <<PLIST > "$PLIST"
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${ELECTRON_BIN}</string>
    <string>${INSTALL_DIR}</string>
  </array>
  <key>WorkingDirectory</key>
  <string>${INSTALL_DIR}</string>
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
  <string>/tmp/spidey-buddy.log</string>
  <key>StandardErrorPath</key>
  <string>/tmp/spidey-buddy.err.log</string>
</dict>
</plist>
PLIST

mkdir -p "$INSTALL_DIR/scripts"
cat <<'CLI' > "$INSTALL_DIR/scripts/spidey.sh"
#!/usr/bin/env bash
set -euo pipefail

LABEL="com.spidey.desktop-buddy"
UID_NUM="$(id -u)"
PLIST="$HOME/Library/LaunchAgents/${LABEL}.plist"
CMD="${1:-start}"

ensure_loaded() {
  if ! launchctl print "gui/${UID_NUM}/${LABEL}" >/dev/null 2>&1; then
    launchctl bootstrap "gui/${UID_NUM}" "$PLIST"
  fi
}

case "$CMD" in
  start)
    ensure_loaded
    launchctl kickstart "gui/${UID_NUM}/${LABEL}"
    echo "Spidey started."
    ;;
  restart)
    ensure_loaded
    launchctl kickstart -k "gui/${UID_NUM}/${LABEL}"
    echo "Spidey restarted."
    ;;
  stop)
    PORT="$(tr -d '\r\n' < "$HOME/.config/spidey-buddy/port" 2>/dev/null || echo 4789)"
    TOKEN="$(tr -d '\r\n' < "$HOME/.config/spidey-buddy/token" 2>/dev/null || true)"
    if [[ -n "$TOKEN" ]] && printf 'header = "Authorization: Bearer %s"\n' "$TOKEN" | curl -fsS -m 1 -K - -X POST "http://127.0.0.1:${PORT}/event" \
      -H 'Content-Type: application/json' \
      -d '{"type":"quit"}' >/dev/null 2>&1; then
      echo "Spidey put to rest (0 MB RAM)."
    else
      launchctl kill SIGTERM "gui/${UID_NUM}/${LABEL}" 2>/dev/null || true
      echo "Spidey stopped."
    fi
    ;;
  status)
    PID="$(launchctl print "gui/${UID_NUM}/${LABEL}" 2>/dev/null | awk '/pid =/{print $3; exit}')"
    if [[ -n "${PID:-}" ]] && kill -0 "$PID" 2>/dev/null; then
      RSS_MB="$(ps -o rss= -p "$PID" | awk '{printf "%.1f MB", $1/1024}')"
      echo "Spidey running (PID $PID · $RSS_MB)"
    else
      echo "Spidey is resting (not running)."
    fi
    ;;
  uninstall)
    launchctl bootout "gui/${UID_NUM}" "$PLIST" 2>/dev/null || true
    rm -rf "$PLIST" "$HOME/Applications/Spidey.app" "$HOME/.spidey-buddy"
    echo "Spidey uninstalled."
    ;;
  *)
    echo "Usage: spidey [start|restart|stop|status|uninstall]"
    exit 1
    ;;
esac
CLI
chmod +x "$INSTALL_DIR/scripts/spidey.sh"

for rc in "$HOME/.zshrc" "$HOME/.bashrc"; do
  if [[ -f "$rc" ]] && ! grep -q 'alias spidey=' "$rc"; then
    echo 'alias spidey="$HOME/.spidey-buddy/scripts/spidey.sh"' >> "$rc"
  fi
done

mkdir -p "$HOME/Applications/Spidey.app/Contents/MacOS"
cat <<'APP_PLIST' > "$HOME/Applications/Spidey.app/Contents/Info.plist"
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>Spidey</string>
  <key>CFBundleDisplayName</key>
  <string>Spidey</string>
  <key>CFBundleIdentifier</key>
  <string>com.spidey.launcher</string>
  <key>CFBundleVersion</key>
  <string>1.0</string>
  <key>CFBundleExecutable</key>
  <string>Spidey</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>LSUIElement</key>
  <true/>
</dict>
</plist>
APP_PLIST

cat <<'APP_BIN' > "$HOME/Applications/Spidey.app/Contents/MacOS/Spidey"
#!/usr/bin/env bash
exec "$HOME/.spidey-buddy/scripts/spidey.sh" start
APP_BIN
chmod +x "$HOME/Applications/Spidey.app/Contents/MacOS/Spidey"
mdimport "$HOME/Applications/Spidey.app" 2>/dev/null || true

launchctl bootout "gui/${UID_NUM}" "$PLIST" 2>/dev/null || true
launchctl bootstrap "gui/${UID_NUM}" "$PLIST"
launchctl kickstart -k "gui/${UID_NUM}/${LABEL}"

echo ""
echo "Done! Spidey is now hanging at your top notch."
echo "Commands: spidey [start|stop|restart|status|uninstall]"
echo "Or open anytime via Spotlight (Cmd+Space -> Spidey)."
