"""
load_env.py — Load environment variables from config.env
Place this file in: D:\AttendX\MP1\backend\

Usage:
    import load_env   # at the top of main.py, or run standalone

Standalone (sets for current session):
    python load_env.py

Auto-detects config.env in the same folder as this script.
"""
import os
from pathlib import Path


def load_config(path: Path = None, verbose: bool = True):
    """Load key=value pairs from config.env into os.environ."""
    if path is None:
        path = Path(__file__).parent / "config.env"

    if not path.exists():
        if verbose:
            print(f"[load_env] config.env not found at {path}")
        return

    loaded = []
    with open(path) as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            if "=" not in line:
                continue
            key, _, val = line.partition("=")
            key = key.strip()
            val = val.strip()
            os.environ[key] = val
            loaded.append(key)

    if verbose:
        print(f"[load_env] Loaded {len(loaded)} variable(s): {', '.join(loaded)}")


# Auto-load when imported or run directly
load_config()

if __name__ == "__main__":
    print("Environment variables set for this session:")
    for k in ["TWILIO_SID", "TWILIO_TOKEN", "TWILIO_FROM", "SECRET_KEY"]:
        v = os.environ.get(k, "NOT SET")
        # Mask sensitive values
        if k in ("TWILIO_TOKEN", "SECRET_KEY") and v != "NOT SET":
            v = v[:6] + "…" + v[-4:]
        print(f"  {k} = {v}")