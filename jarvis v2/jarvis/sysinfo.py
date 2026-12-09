"""
sysinfo.py - reads live computer stats for the SYSTEM panel.

Uses the `psutil` library. If psutil is not installed the panel simply shows
"N/A" instead of crashing.
"""

import platform
import time

try:
    import psutil
except ImportError:  # the app still works without it
    psutil = None

# Friendly operating-system names
OS_NAMES = {"Darwin": "macOS", "Windows": "Windows", "Linux": "Linux"}


class SystemStats:
    def __init__(self):
        self.os_name = OS_NAMES.get(platform.system(), platform.system() or "Unknown")
        self._last_bytes = None
        self._last_time = None
        if psutil:
            psutil.cpu_percent(None)   # first call is always 0, so "prime" it

    def read(self):
        """Return a dictionary with the current stats (values can be None)."""
        stats = {"cpu": None, "mem": None, "net_kbs": None,
                 "uptime": "N/A", "procs": "N/A", "os": self.os_name}
        if not psutil:
            return stats

        try:
            stats["cpu"] = psutil.cpu_percent(None)
            stats["mem"] = psutil.virtual_memory().percent
        except Exception:
            pass

        # Network speed = bytes moved since the last reading
        try:
            io = psutil.net_io_counters()
            total, now = io.bytes_sent + io.bytes_recv, time.time()
            if self._last_bytes is not None and now > self._last_time:
                stats["net_kbs"] = max(0.0, (total - self._last_bytes) / (now - self._last_time) / 1024)
            else:
                stats["net_kbs"] = 0.0
            self._last_bytes, self._last_time = total, now
        except Exception:
            pass

        # Computer uptime
        try:
            secs = int(time.time() - psutil.boot_time())
            days, rest = divmod(secs, 86400)
            hours, rest = divmod(rest, 3600)
            minutes = rest // 60
            stats["uptime"] = f"{days}d {hours:02d}h" if days else f"{hours:02d}:{minutes:02d}"
        except Exception:
            pass

        try:
            stats["procs"] = str(len(psutil.pids()))
        except Exception:
            pass

        return stats
