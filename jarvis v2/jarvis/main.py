"""
main.py - press Run on this file to start Jarvis.
"""

import sys


def show_problem(message):
    """Show a simple pop-up (tkinter is built into Python) and also print it."""
    print(message)
    try:
        import tkinter
        from tkinter import messagebox
        root = tkinter.Tk()
        root.withdraw()
        messagebox.showerror("Jarvis", message)
        root.destroy()
    except Exception:
        pass


def main():
    # Make sure the libraries are installed before opening the window.
    try:
        import customtkinter  # noqa: F401
        import psutil  # noqa: F401
        from google import genai  # noqa: F401
    except ImportError:
        show_problem("Some libraries are missing.\n\nPlease open setup.py and press Run first.")
        sys.exit(1)

    import ui
    ui.run()


if __name__ == "__main__":
    main()
