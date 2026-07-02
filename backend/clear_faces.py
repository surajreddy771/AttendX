"""
clear_faces.py — Wipe all enrolled face data.
Searches common locations automatically.

Usage:
    python clear_faces.py
    python clear_faces.py --yes
"""
import os, sys, shutil, json
from pathlib import Path

YES = "--yes" in sys.argv

# ── Search for known_faces.json in multiple locations ─────────────────────────
THIS_DIR = Path(__file__).parent.resolve()

SEARCH_PATHS = [
    THIS_DIR / "scripts" / "known_faces.json",          # backend/scripts/
    THIS_DIR.parent / "scripts" / "known_faces.json",   # MP1/scripts/
    THIS_DIR / "known_faces.json",
    THIS_DIR.parent / "known_faces.json",
    THIS_DIR.parent.parent / "scripts" / "known_faces.json",
]

KNOWN_FACES = None
for p in SEARCH_PATHS:
    if p.exists():
        KNOWN_FACES = p
        break

# Also search for enrolled_images
ENROLLED_IMGS = None
img_search = [
    THIS_DIR / "enrolled_images",
    THIS_DIR / "scripts" / "enrolled_images",
    THIS_DIR.parent / "scripts" / "enrolled_images",
    THIS_DIR.parent / "enrolled_images",
]
for p in img_search:
    if p.exists():
        ENROLLED_IMGS = p
        break

# ── Preview ───────────────────────────────────────────────────────────────────
face_count = 0
img_count  = 0

if KNOWN_FACES:
    try:
        data = json.load(open(KNOWN_FACES))
        face_count = len(data)
        print(f"\nFound known_faces.json at: {KNOWN_FACES}")
        print(f"{face_count} enrolled face(s):")
        for name in sorted(data.keys()):
            print(f"  • {name}")
    except Exception as e:
        print(f"  Found {KNOWN_FACES} but could not read it: {e}")
else:
    print(f"\nknown_faces.json not found. Searched:")
    for p in SEARCH_PATHS:
        print(f"  {p}")
    print("\nEnter the full path to known_faces.json manually:")
    manual = input("Path (or Enter to skip): ").strip().strip('"')
    if manual and Path(manual).exists():
        KNOWN_FACES = Path(manual)
        data = json.load(open(KNOWN_FACES))
        face_count = len(data)
        print(f"Using: {KNOWN_FACES} ({face_count} faces)")

if ENROLLED_IMGS:
    for d in ENROLLED_IMGS.iterdir():
        if d.is_dir():
            img_count += len(list(d.glob("*.jpg")) + list(d.glob("*.png")))
    print(f"\nFound enrolled_images/ at: {ENROLLED_IMGS} ({img_count} images)")

if face_count == 0 and img_count == 0:
    print("\nNothing to delete.")
    sys.exit(0)

# ── Confirm ───────────────────────────────────────────────────────────────────
print(f"\nWill delete: {face_count} face embeddings, {img_count} images.")
print("Profiles and attendance records are NOT affected.")

if not YES:
    confirm = input("Type YES to confirm: ").strip()
    if confirm != "YES":
        print("Cancelled.")
        sys.exit(0)

# ── Delete ────────────────────────────────────────────────────────────────────
if KNOWN_FACES and KNOWN_FACES.exists():
    os.remove(KNOWN_FACES)
    print(f"✓ Deleted {KNOWN_FACES}")

if ENROLLED_IMGS and ENROLLED_IMGS.exists():
    shutil.rmtree(ENROLLED_IMGS)
    print(f"✓ Deleted {ENROLLED_IMGS}")

print("\nDone. Re-enroll everyone via the Enroll page.")