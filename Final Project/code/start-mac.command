#!/bin/bash
# Glove Band: double-click to start the game server on a Mac.
# First run sets up Python packages (about a minute); later runs start straight away.
cd "$(dirname "$0")" || exit 1

PY=""
for p in "$(command -v python3)" /opt/homebrew/bin/python3 /usr/local/bin/python3 \
         "$HOME/anaconda3/bin/python3" "$HOME/opt/anaconda3/bin/python3" \
         "$HOME/miniconda3/bin/python3" "$HOME/miniforge3/bin/python3" /usr/bin/python3; do
  if [ -n "$p" ] && [ -x "$p" ] && "$p" -c 'import sys; sys.exit(sys.version_info < (3, 9))' 2>/dev/null; then
    PY="$p"; break
  fi
done
if [ -z "$PY" ]; then
  echo "Python 3.9 or newer was not found."
  echo "Install it from https://www.python.org/downloads/ and double-click this file again."
  read -r -p "Press Enter to close."
  exit 1
fi

if [ ! -x .venv/bin/python ] || ! .venv/bin/python -c 'import aiohttp, qrcode' 2>/dev/null; then
  echo "Setting up (first run only) with $PY ..."
  "$PY" -m venv .venv && .venv/bin/python -m pip install -q --upgrade pip && \
    .venv/bin/python -m pip install -q -r requirements.txt
  if ! .venv/bin/python -c 'import aiohttp' 2>/dev/null; then
    echo "Setup failed. Check your internet connection and try again."
    read -r -p "Press Enter to close."
    exit 1
  fi
fi

echo
echo "Starting Glove Band. Leave this window open while you play; close it (or press Ctrl+C) to stop."
echo "Players: open the Phones address below on each phone (same Wi-Fi), or scan the QR code on the big screen."
echo "If macOS asks whether Python may accept incoming connections, click Allow so the Pis can connect."
echo
if command -v open >/dev/null; then (sleep 2; open "http://localhost:8080") & fi
exec .venv/bin/python server.py "$@"
