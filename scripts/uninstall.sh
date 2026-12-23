#!/usr/bin/env bash
set -euo pipefail

PLIST="$HOME/Library/LaunchAgents/com.jobsearch.whisper.plist"
launchctl bootout "gui/$(id -u)" "$PLIST" 2>/dev/null || true
rm -f "$PLIST"
echo "removed com.jobsearch.whisper"
echo "model and dictionary kept in ~/Library/Application Support/JobSearch/whisper and ~/.config/jobsearch"
