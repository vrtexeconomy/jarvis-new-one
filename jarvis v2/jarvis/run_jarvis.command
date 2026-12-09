#!/bin/bash
# Double-click this file on Mac to start Jarvis.
cd "$(dirname "$0")"

# Find Python 3
if command -v python3 >/dev/null 2>&1; then
  PY=python3
else
  echo "Python 3 was not found. Please install it from python.org, then double-click this file again."
  read -p "Press Enter to close..."
  exit 1
fi

# Install libraries automatically if they are missing
if ! $PY -c "import customtkinter, google.genai, psutil" >/dev/null 2>&1; then
  echo "Installing Jarvis libraries, please wait..."
  $PY setup.py
fi

$PY main.py
