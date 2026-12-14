#!/usr/bin/env bash
set -euo pipefail

APP_DIR="/usr/local/google/home/jafitzgerald/course-review-app"
SERVICE_NAME="course-review-hub.service"
URL="http://127.0.0.1:8780/api/health"

# Free port 8780 if an ad-hoc server.py from a previous session is holding it
if pgrep -f "$APP_DIR/server.py" >/dev/null 2>&1; then
  pkill -f "$APP_DIR/server.py" || true
  sleep 0.5
fi

MODE=""
if systemctl --user show-environment >/dev/null 2>&1; then
  /usr/bin/python3 "$APP_DIR/autostart_manager.py" enable >/dev/null 2>&1 || true
  systemctl --user daemon-reload
  systemctl --user enable --now "$SERVICE_NAME"
  loginctl enable-linger "$USER" >/dev/null 2>&1 || true
  STATE="$(systemctl --user is-active "$SERVICE_NAME" || true)"
  MODE="systemd-user+login-hooks ($STATE)"
else
  # Fallback when systemd user bus is unavailable: cron @reboot + watchdog + detached start
  CRON_MARKER="# course-review-hub-autostart"
  EXISTING="$(crontab -l 2>/dev/null | grep -v "$CRON_MARKER" || true)"
  {
    if [ -n "$EXISTING" ]; then
      printf '%s\n' "$EXISTING"
    fi
    printf '@reboot /usr/bin/python3 %s/ensure_running.py --quiet %s\n' "$APP_DIR" "$CRON_MARKER"
    printf '*/5 * * * * /usr/bin/python3 %s/ensure_running.py --quiet %s\n' "$APP_DIR" "$CRON_MARKER"
  } | crontab -
  /usr/bin/python3 "$APP_DIR/ensure_running.py" --quiet
  MODE="cron-watchdog"
fi

# Wait up to 5 seconds for server health check
for _ in $(seq 1 25); do
  if curl -fsS --noproxy '*' "$URL" >/dev/null 2>&1; then
    echo "SERVICE_MODE=$MODE"
    curl -fsS --noproxy '*' "$URL"
    echo ""
    exit 0
  fi
  sleep 0.2
done

echo "ERROR: CLS ID Hub did not respond at $URL (mode=$MODE)" >&2
exit 1
