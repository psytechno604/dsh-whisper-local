#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TARGET="${1:-$HOME/Library/Application Support/JobSearch/whisper/models}"
MODEL="$TARGET/ggml-large-v3-turbo.bin"
PART="$MODEL.part"
URL="https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo.bin"

mkdir -p "$TARGET"
if [ -s "$MODEL" ]; then
  echo "model already exists: $MODEL"
  exit 0
fi
curl -L --fail --retry 3 --continue-at - -o "$PART" "$URL"
mv "$PART" "$MODEL"
shasum -a 256 "$MODEL" | tee "$MODEL.sha256"
