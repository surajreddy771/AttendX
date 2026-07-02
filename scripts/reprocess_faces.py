"""
reprocess_faces.py — Re-derive face embeddings using the improved filter pipeline.

Place this file in:  AttendX/MP1/scripts/reprocess_faces.py
Run:                 python reprocess_faces.py

What it does:
  - Reads known_faces.json (existing embeddings)
  - For each person, looks for saved images in enrolled_images/<name>/
  - Re-computes embeddings with: CLAHE, gamma correction, bilateral filter, unsharp mask
  - Overwrites known_faces.json with improved embeddings
  - Backs up original to known_faces_backup.json

NOTE: known_faces.json stores embedding VECTORS, not photos.
  - People enrolled BEFORE this update: must be re-enrolled via the Enroll page
    (no original photos were saved for them)
  - People enrolled AFTER this update: images are saved in enrolled_images/
    and this script can reprocess them automatically
"""
import json, sys, shutil, tempfile
from pathlib import Path

SCRIPTS_DIR    = Path(__file__).parent
KNOWN_FACES    = SCRIPTS_DIR / "known_faces.json"
ENROLLED_IMGS  = SCRIPTS_DIR / "enrolled_images"

if not KNOWN_FACES.exists():
    print("known_faces.json not found — no faces enrolled yet.")
    sys.exit(0)

with open(KNOWN_FACES) as f:
    data = json.load(f)

if not data:
    print("known_faces.json is empty — no faces to reprocess.")
    sys.exit(0)

print(f"Found {len(data)} enrolled name(s) in known_faces.json:")
for name in data:
    img_dir = ENROLLED_IMGS / name
    imgs = list(img_dir.glob("*.jpg")) + list(img_dir.glob("*.png")) if img_dir.exists() else []
    status = f"  ✓ {len(imgs)} image(s) found — can reprocess" if imgs else "  ✗ No saved images — needs re-enrollment via Enroll page"
    print(f"  {name}: {status}")

# Check who can be reprocessed
can_reprocess = {
    name: (list((ENROLLED_IMGS / name).glob("*.jpg")) + list((ENROLLED_IMGS / name).glob("*.png")))
    for name in data
    if (ENROLLED_IMGS / name).exists()
}
can_reprocess = {k: v for k, v in can_reprocess.items() if v}

needs_reenroll = [name for name in data if name not in can_reprocess]

print(f"\n{'─'*50}")
print(f"Can reprocess automatically : {len(can_reprocess)} person(s)")
print(f"Needs manual re-enrollment  : {len(needs_reenroll)} person(s)")
if needs_reenroll:
    print(f"  → Go to Enroll page and re-capture face for: {', '.join(needs_reenroll)}")
print(f"{'─'*50}")

if not can_reprocess:
    print("\nNothing to reprocess automatically.")
    print("Re-enroll all persons via the Enroll page — new enrollments save images automatically.")
    sys.exit(0)

confirm = input(f"\nReprocess {len(can_reprocess)} person(s)? [y/N] ").strip().lower()
if confirm != "y":
    print("Cancelled.")
    sys.exit(0)

try:
    import cv2
    import numpy as np
    from deepface import DeepFace
except ImportError as e:
    print(f"Missing dependency: {e}\nRun: pip install deepface opencv-python numpy")
    sys.exit(1)

def preprocess_face(img_bgr):
    img = img_bgr.copy()
    h, w = img.shape[:2]
    if h < 160 or w < 160:
        scale = max(160/h, 160/w)
        img = cv2.resize(img, (int(w*scale), int(h*scale)), interpolation=cv2.INTER_CUBIC)
    lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB)
    l, a, b = cv2.split(lab)
    clahe = cv2.createCLAHE(clipLimit=2.5, tileGridSize=(8,8))
    img = cv2.cvtColor(cv2.merge([clahe.apply(l), a, b]), cv2.COLOR_LAB2BGR)
    gamma = 0.85
    table = np.array([((i/255.0)**gamma)*255 for i in range(256)], dtype=np.uint8)
    img = cv2.LUT(img, table)
    img = cv2.bilateralFilter(img, d=7, sigmaColor=50, sigmaSpace=50)
    gauss = cv2.GaussianBlur(img, (0,0), sigmaX=2.0)
    img = cv2.addWeighted(img, 1.5, gauss, -0.5, 0)
    return np.clip(img, 0, 255).astype(np.uint8)

# Backup
backup = SCRIPTS_DIR / "known_faces_backup.json"
shutil.copy(KNOWN_FACES, backup)
print(f"\nBacked up → {backup.name}")

updated = dict(data)  # start with existing (keeps non-reprocessable entries)
success, fail = 0, 0

for name, imgs in can_reprocess.items():
    embeddings = []
    for img_path in imgs:
        frame = cv2.imread(str(img_path))
        if frame is None:
            continue
        processed = preprocess_face(frame)
        with tempfile.NamedTemporaryFile(suffix=".jpg", delete=False) as tmp:
            cv2.imwrite(tmp.name, processed)
            try:
                r = DeepFace.represent(
                    img_path=tmp.name, model_name="Facenet",
                    enforce_detection=False, detector_backend="opencv"
                )
                embeddings.append(np.array(r[0]["embedding"]))
            except Exception as e:
                print(f"    warning {img_path.name}: {e}")
            finally:
                Path(tmp.name).unlink(missing_ok=True)

    if embeddings:
        updated[name] = np.mean(embeddings, axis=0).tolist()
        print(f"  ✓ {name} — updated from {len(embeddings)} image(s)")
        success += 1
    else:
        print(f"  ✗ {name} — all images failed, keeping old embedding")
        fail += 1

with open(KNOWN_FACES, "w") as f:
    json.dump(updated, f, indent=2)

print(f"\n✓ Done — {success} updated, {fail} failed")
print(f"  known_faces.json saved  ({len(updated)} total entries)")
print(f"  Original backed up →  known_faces_backup.json")