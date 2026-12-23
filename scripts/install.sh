#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
HOME_DIR="${HOME}"
APP_DIR="$HOME_DIR/Library/Application Support/JobSearch/whisper"
MODEL_DIR="$APP_DIR/models"
LOG_DIR="$APP_DIR/logs"
CONFIG_DIR="$HOME_DIR/.config/jobsearch"
AGENT_DIR="$HOME_DIR/Library/LaunchAgents"
PLIST="$AGENT_DIR/com.jobsearch.whisper.plist"
WHISPER_SERVER="$(command -v whisper-server || true)"

if [ -z "$WHISPER_SERVER" ]; then
  echo "whisper-server not found. Install it with: brew install whisper-cpp" >&2
  exit 1
fi

mkdir -p "$MODEL_DIR" "$LOG_DIR" "$CONFIG_DIR" "$AGENT_DIR"
if [ ! -s "$MODEL_DIR/ggml-large-v3-turbo.bin" ]; then
  "$ROOT/scripts/download-model.sh" "$MODEL_DIR"
fi
if [ -s "$MODEL_DIR/ggml-large-v3-turbo.bin.sha256" ]; then
  (cd "$MODEL_DIR" && shasum -a 256 -c ggml-large-v3-turbo.bin.sha256)
fi
if [ ! -s "$CONFIG_DIR/whisper-dictionary.json" ]; then
  cp "$ROOT/config/whisper-dictionary.json" "$CONFIG_DIR/whisper-dictionary.json"
fi

sed \
  -e "s|__WHISPER_SERVER__|$WHISPER_SERVER|g" \
  -e "s|__MODEL__|$MODEL_DIR/ggml-large-v3-turbo.bin|g" \
  -e "s|__LOG_DIR__|$LOG_DIR|g" \
  "$ROOT/launchd/com.jobsearch.whisper.plist" > "$PLIST"

launchctl bootout "gui/$(id -u)" "$PLIST" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
launchctl enable "gui/$(id -u)/com.jobsearch.whisper"

for _ in $(seq 1 60); do
  if curl -sS --max-time 1 -o /dev/null "http://127.0.0.1:18797/"; then
    echo "whisper-server is listening on 127.0.0.1:18797"
    exit 0
  fi
  sleep 1
done

echo "whisper-server did not become ready; see $LOG_DIR/whisper.err.log" >&2
exit 1
