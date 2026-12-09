@echo off
title Jarvis
cd /d "%~dp0"
REM Install libraries automatically if they are missing
python -c "import customtkinter, google.genai, psutil" >nul 2>nul
if errorlevel 1 (
  echo Installing Jarvis libraries, please wait...
  python setup.py
)
REM pythonw opens the app without a black console window
where pythonw >nul 2>nul
if errorlevel 1 (
  python main.py
) else (
  start "" pythonw main.py
)
if errorlevel 1 (
  echo.
  echo Python could not be found. Please install it from python.org
  echo and tick "Add Python to PATH" during installation.
  pause
)
