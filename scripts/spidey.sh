#!/usr/bin/env bash
set -euo pipefail

LABEL="com.priyanshu.desktop-buddy"
UID_NUM="$(id -u)"
PLIST="$HOME/Library/LaunchAgents/${LABEL}.plist"
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
CMD="${1:-start}"

ensure_loaded() {
  if [[ ! -f "$PLIST" ]]; then
    "$APP_DIR/scripts/install-autostart.sh" >/dev/null
    return
  fi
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
  *)
    echo "Usage: spidey [start|restart|stop|status]"
    exit 1
    ;;
esac
