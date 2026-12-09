"""
settings.py - loads and saves settings.json

settings.json lives right next to the app files. It stores:
  - api_key : your Gemini API key (never hardcoded in the code)
  - model   : the Gemini model name

(Jarvis's character is built into brain.py and is not a setting.)
"""

import json
import os

# Folder where this file lives (works on Windows and Mac)
APP_DIR = os.path.dirname(os.path.abspath(__file__))
SETTINGS_PATH = os.path.join(APP_DIR, "settings.json")

DEFAULT_MODEL = "gemini-2.5-flash"


def _defaults():
    """Fresh copy of the default settings."""
    return {
        "api_key": "",
        "model": DEFAULT_MODEL,
    }


def save_settings(data):
    """Write the settings dictionary to settings.json."""
    with open(SETTINGS_PATH, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)


def load_settings():
    """
    Read settings.json. If it does not exist yet (first run), create it with
    the defaults. Missing keys are filled in with defaults, and old keys that
    are no longer used (like the old character text) are dropped.
    """
    data = _defaults()

    if not os.path.exists(SETTINGS_PATH):
        save_settings(data)  # first run: create the file
        return data

    try:
        with open(SETTINGS_PATH, "r", encoding="utf-8") as f:
            saved = json.load(f)
        if isinstance(saved, dict):
            data.update({k: v for k, v in saved.items() if k in data})
    except (json.JSONDecodeError, OSError):
        # File is damaged: fall back to defaults (the next Save will repair it)
        pass

    # Never allow an empty model name
    if not str(data.get("model", "")).strip():
        data["model"] = DEFAULT_MODEL
    return data


def has_api_key(data):
    """True if an API key has been saved."""
    return bool(str(data.get("api_key", "")).strip())
