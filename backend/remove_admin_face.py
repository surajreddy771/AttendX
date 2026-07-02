"""
remove_admin_face.py
Removes admin from known_faces.json if accidentally enrolled.
Run once: python remove_admin_face.py
"""
import json, os, sys
from pathlib import Path

SCRIPTS_DIR  = Path(__file__).parent
KNOWN_FACES  = SCRIPTS_DIR / "known_faces.json"

if not KNOWN_FACES.exists():
    print("known_faces.json not found — nothing to do.")
    sys.exit(0)

with open(KNOWN_FACES) as f:
    data = json.load(f)

if "admin" in data:
    del data["admin"]
    with open(KNOWN_FACES, "w") as f:
        json.dump(data, f, indent=2)
    print("✓ Removed 'admin' from known_faces.json")
else:
    print("  admin was not in known_faces.json — nothing to do.")