"""
setup.py - press Run on this file ONCE to install everything Jarvis needs.
"""

import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
REQUIREMENTS = os.path.join(HERE, "requirements.txt")


def step(text):
    print("\n" + "=" * 60)
    print(text)
    print("=" * 60, flush=True)


def run_pip(args):
    """Run pip using the SAME Python that is running this file."""
    return subprocess.call([sys.executable, "-m", "pip"] + args)


def main():
    print("J.A.R.V.I.S. setup starting...")
    print(f"Using Python {sys.version.split()[0]} at: {sys.executable}")

    # 1. Check the Python version
    step("Step 1 of 4: Checking your Python version")
    if sys.version_info < (3, 9):
        print("Your Python is too old. Please install Python 3.10 or newer from python.org")
        print("and run this file again.")
        return 1
    print("Python version is fine.")

    # 2. Check that tkinter (the window system) exists
    step("Step 2 of 4: Checking the window system (tkinter)")
    try:
        import tkinter  # noqa: F401
        print("tkinter is available.")
    except ImportError:
        print("Your Python has no tkinter (needed for windows).")
        if sys.platform == "darwin":
            print("On Mac, install Python from https://www.python.org/downloads/ (it includes tkinter).")
        else:
            print("On Windows, re-run the Python installer and make sure 'tcl/tk and IDLE' is ticked.")
        return 1

    # 3. Update pip (helps avoid install problems)
    step("Step 3 of 4: Updating the installer (pip)")
    if run_pip(["install", "--upgrade", "pip"]) != 0:
        print("(Could not update pip, continuing anyway...)")

    # 4. Install the libraries
    step("Step 4 of 4: Installing libraries (this can take a minute or two)")
    if run_pip(["install", "-r", REQUIREMENTS]) != 0:
        print("\nSomething went wrong while installing.")
        print("Please check your internet connection and press Run on setup.py again.")
        return 1

    print("\nAll libraries installed successfully.")
    print("\nSetup complete, now run main.py")
    return 0


if __name__ == "__main__":
    code = main()
    sys.exit(code)
