# J.A.R.V.I.S. – Step 1: the chat app

A desktop chat window where you talk to Jarvis (powered by Google Gemini).
He remembers the conversation while the app is open.

## What you need
- **Python 3.10 or newer** from <https://www.python.org/downloads/>
  (on Windows, tick **"Add Python to PATH"** in the installer)
- **Visual Studio Code** with the **Python extension** installed
- A free **Gemini API key** from <https://aistudio.google.com/apikey>

## Setup (once)
1. Open VS Code → **File → Open Folder…** → choose the `jarvis` folder.
2. In the left file list, click **setup.py**, then press the **Run ▶** button (top right).
   Wait until you see: `Setup complete, now run main.py`
3. Click **main.py** and press **Run ▶**. The Jarvis window opens.
4. First time only: Settings opens by itself. Paste your API key, press **Save**. Done!

## Starting Jarvis later (no VS Code needed)
- **Windows:** double-click `run_jarvis.bat`
- **Mac:** double-click `run_jarvis.command`
  (first time only, if Mac refuses: right-click it → **Open** → **Open**)

## Using the app
- Type in the round box at the bottom ("Ask Jarvis anything…") and press **Enter** (or click the **▶** button).
- The conversation appears in the **ACTIVITY** panel on the right. The orb in the middle reacts while Jarvis is thinking and replying.
- The **SYSTEM** panel shows your computer's live CPU, memory and network use.
- **F11** (or the ⛶ button) toggles fullscreen, **Esc** leaves fullscreen.
- **⚙** opens Settings: your API key and the model name. (Jarvis's character is built in and can't be changed from the app.)
- **CLEAR** (round button next to the input) wipes the conversation so Jarvis forgets it.

## The files
| File | What it does |
|------|--------------|
| `setup.py` | Installs the libraries |
| `main.py` | Starts the app |
| `ui.py` | The window and its design |
| `hud.py` | The animated orb in the middle of the window |
| `sysinfo.py` | Reads CPU / memory / network stats for the SYSTEM panel |
| `brain.py` | All the AI code, including Jarvis's built-in character (change only this file to switch AI providers) |
| `settings.py` | Loads/saves `settings.json` |
| `settings.json` | Created automatically; holds your key and model |

## If something goes wrong
- *"Some libraries are missing"* → run `setup.py` again.
- *"API key appears to be invalid"* → open ⚙ and paste the key again.
- *Rate limit* → wait a minute; the free plan has limits.
- Your API key is stored only in `settings.json` on your computer. Don't share that file.
