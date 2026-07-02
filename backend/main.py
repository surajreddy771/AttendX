"""
Attendance System — FastAPI Backend
=====================================
Install deps:
    pip install fastapi uvicorn[standard] sqlalchemy pydantic python-multipart twilio

Run:
    python -m uvicorn main:app --reload --port 8000
"""

import os
import csv

# Auto-load config.env if present
try:
    import load_env
except Exception:
    pass  # config.env is optional — env vars may be set externally
import io
import subprocess
import sys
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Optional

from fastapi import Depends, FastAPI, HTTPException, Query, status
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy import Boolean, Column, DateTime, Integer, String, create_engine, func, desc
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

# ── Database ──────────────────────────────────────────────────────────────────

DATABASE_URL = os.environ.get("DATABASE_URL", "sqlite:///./attendance.db")
engine = create_engine(DATABASE_URL, connect_args={"check_same_thread": False})
SessionLocal = sessionmaker(bind=engine)


class Base(DeclarativeBase):
    pass


class UserModel(Base):
    __tablename__ = "users"
    id          = Column(Integer, primary_key=True, index=True)
    name        = Column(String, unique=True, nullable=False)
    email       = Column(String, nullable=True)
    phone       = Column(String, nullable=True)   # e.g. +919876543210
    role        = Column(String, default="student")
    enrolled_at = Column(DateTime, default=datetime.utcnow)
    is_active   = Column(Boolean, default=True)
    password    = Column(String, nullable=True)   # hashed
    roll_number = Column(String, nullable=True, unique=True)
    department  = Column(String, nullable=True)
    course      = Column(String, nullable=True)
    semester    = Column(String, nullable=True)   # e.g. '3rd'
    year        = Column(String, nullable=True)    # e.g. '2nd Year'


class FacultyStudentModel(Base):
    __tablename__ = "faculty_students"
    id           = Column(Integer, primary_key=True, index=True)
    faculty_name = Column(String, nullable=False, index=True)
    student_name = Column(String, nullable=False, index=True)


class AttendanceModel(Base):
    __tablename__ = "attendance"
    id           = Column(Integer, primary_key=True, index=True)
    user_name    = Column(String, nullable=False, index=True)
    timestamp    = Column(DateTime, default=datetime.utcnow, index=True)
    session_date = Column(String, index=True)
    confidence   = Column(Integer, nullable=True)
    camera_id    = Column(String, nullable=True)
    is_late      = Column(Boolean, default=False)
    note         = Column(String, nullable=True)
    subject      = Column(String, nullable=True)   # subject/course name


Base.metadata.create_all(bind=engine)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


# ── Schemas ───────────────────────────────────────────────────────────────────

class UserCreate(BaseModel):
    name:        str
    email:       Optional[str] = None
    phone:       Optional[str] = None
    role:        str = "student"
    password:    Optional[str] = None   # plaintext — hashed before storage
    roll_number:  Optional[str] = None
    department:   Optional[str] = None
    course:       Optional[str] = None
    semester:     Optional[str] = None
    year:         Optional[str] = None


class UserOut(BaseModel):
    id:           int
    name:         str
    email:        Optional[str]
    phone:        Optional[str]
    role:         str
    enrolled_at:  datetime
    is_active:    bool
    has_password: bool = False
    has_face:     bool = False
    roll_number:  Optional[str] = None
    class Config:
        from_attributes = True


class AttendanceMark(BaseModel):
    name:         str
    timestamp:    Optional[datetime] = None
    confidence:   Optional[int]      = None
    camera_id:    Optional[str]      = None
    session_date: Optional[str]      = None
    late_after:   Optional[str]      = None
    subject:      Optional[str]      = None


class AttendanceOut(BaseModel):
    id:           int
    user_name:    str
    timestamp:    datetime
    session_date: str
    camera_id:    Optional[str]
    subject:      Optional[str] = None
    is_late:      bool
    note:         Optional[str]
    class Config:
        from_attributes = True


class DailySummary(BaseModel):
    date:          str
    total_present: int
    total_enrolled: int
    late_count:    int
    absent_names:  list[str]


class FaceCommand(BaseModel):
    command:    str              # "enroll" | "recognize" | "list" | "delete"
    name:       Optional[str] = None
    image_path: Optional[str] = None
    camera:     int = 0
    headless:   bool = True


class SMSRequest(BaseModel):
    threshold:    float = 75.0    # send SMS to anyone below this %
    faculty_name: Optional[str] = None  # restrict to faculty's students
    date_from:  Optional[str] = None
    date_to:    Optional[str] = None
    dry_run:    bool = False    # if True, return who would be messaged without sending


# ── App ───────────────────────────────────────────────────────────────────────


# ── Auth helpers ──────────────────────────────────────────────────────────────

SECRET_KEY = os.environ.get("SECRET_KEY", "facetrack-dev-secret-change-in-prod")
ALGORITHM  = "HS256"
TOKEN_EXP  = 60 * 24   # minutes


# ── Time slot helper — maps current time to a subject slot ───────────────────
def get_current_slot():
    """
    Returns (slot_hour, subject_index) for the current time.
    Slots: 9-10, 10-11, 11-12, 12-13, 14-15 (5 slots per day)
    Returns None outside class hours.
    """
    now  = datetime.now()
    hour = now.hour
    SLOT_HOURS = [9, 10, 11, 12, 14]
    for i, h in enumerate(SLOT_HOURS):
        if h <= hour < h + 1:
            return h, i
    return None, None

# ── Face image preprocessing ──────────────────────────────────────────────────
# Pipeline based on research-recommended steps for maximising FaceNet accuracy:
# Crop → Grayscale → Denoise → Histogram Equalisation → Sharpen → Resize

def preprocess_face(img_bgr):
    """
    Full preprocessing pipeline for face recognition:

    Step 1  — Resize to minimum 160×160 (FaceNet input requirement)
    Step 2  — Grayscale conversion (removes irrelevant colour data,
               focuses model on geometry and structure)
    Step 3  — Median filter (removes salt-and-pepper noise from low-quality
               cameras without blurring edges)
    Step 4  — Gaussian blur (light smoothing to remove remaining texture noise)
    Step 5  — Histogram Equalisation via CLAHE (contrast-limited adaptive HE)
               corrects uneven lighting region-by-region
    Step 6  — Gamma correction γ=0.75 (non-linear brightening of shadows
               without washing out highlights)
    Step 7  — Unsharp mask sharpening (enhances eye/nose/mouth edges)
    Step 8  — Homomorphic-style high-pass boost (suppresses low-freq
               illumination variation, preserves high-freq facial features)
    Step 9  — Convert back to BGR 3-channel (DeepFace/FaceNet expects RGB input)
    Step 10 — Final clip and normalise to uint8

    Returns a preprocessed BGR image ready for DeepFace.represent().
    """
    import cv2 as _cv2
    import numpy as _np

    img = img_bgr.copy()

    # ── Step 1: Ensure minimum resolution ────────────────────────────────────
    h, w = img.shape[:2]
    if h < 160 or w < 160:
        scale = max(160 / h, 160 / w)
        img = _cv2.resize(img, (int(w * scale), int(h * scale)),
                          interpolation=_cv2.INTER_CUBIC)

    # ── Step 2: Convert to grayscale ─────────────────────────────────────────
    # Removes colour information; face recognition relies on structure not colour
    gray = _cv2.cvtColor(img, _cv2.COLOR_BGR2GRAY)

    # ── Step 3: Median filter — salt-and-pepper noise removal ────────────────
    # Kernel 3 preserves edges better than Gaussian at this stage
    gray = _cv2.medianBlur(gray, 3)

    # ── Step 4: Gaussian blur — smooth remaining camera noise ─────────────────
    gray = _cv2.GaussianBlur(gray, (3, 3), sigmaX=0.8)

    # ── Step 5: CLAHE — adaptive histogram equalisation ──────────────────────
    # Corrects uneven illumination tile-by-tile (8×8 grid)
    # clipLimit=3 prevents over-amplifying noise in flat regions
    clahe = _cv2.createCLAHE(clipLimit=3.0, tileGridSize=(8, 8))
    gray  = clahe.apply(gray)

    # ── Step 6: Gamma correction γ=0.75 — shadow brightening ─────────────────
    # γ < 1 brightens; 0.75 lifts dark shadow areas without blowing highlights
    gamma = 0.75
    table = _np.array([((i / 255.0) ** gamma) * 255
                        for i in _np.arange(256)], dtype=_np.uint8)
    gray  = _cv2.LUT(gray, table)

    # ── Step 7: Unsharp mask — edge and landmark sharpening ──────────────────
    # Enhances eye contours, nasal bridge, lip edges — key FaceNet landmarks
    blur     = _cv2.GaussianBlur(gray, (0, 0), sigmaX=2.0)
    gray     = _cv2.addWeighted(gray, 1.6, blur, -0.6, 0)

    # ── Step 8: Homomorphic-style high-pass boost ─────────────────────────────
    # Suppresses broad low-freq lighting gradient; preserves facial detail
    # Method: log → FFT high-pass → exp (approximated with subtract of low-freq)
    gray_f   = _np.float32(gray) / 255.0
    log_img  = _np.log1p(gray_f)
    blur_hp  = _cv2.GaussianBlur(log_img, (0, 0), sigmaX=30)
    hp       = log_img - blur_hp          # high-pass component
    hp_norm  = _np.expm1(hp)
    # Normalise to 0-255
    hp_min, hp_max = hp_norm.min(), hp_norm.max()
    if hp_max > hp_min:
        gray = _np.uint8(255 * (hp_norm - hp_min) / (hp_max - hp_min))
    # else keep the already-processed gray

    # ── Step 9: Convert back to 3-channel BGR for DeepFace ───────────────────
    img = _cv2.cvtColor(gray, _cv2.COLOR_GRAY2BGR)

    # ── Step 10: Final clip and normalise ─────────────────────────────────────
    img = _np.clip(img, 0, 255).astype(_np.uint8)
    return img


def preprocess_and_save(img_bgr, path: str):
    """Preprocess a face crop and save to path for DeepFace ingestion."""
    import cv2 as _cv2
    processed = preprocess_face(img_bgr)
    _cv2.imwrite(path, processed)



oauth2_scheme = OAuth2PasswordBearer(tokenUrl="auth/login")


def hash_password(password: str) -> str:
    import hashlib, hmac
    return hmac.new(SECRET_KEY.encode(), password.encode(), hashlib.sha256).hexdigest()


def verify_password(plain: str, hashed: str) -> bool:
    return hash_password(plain) == hashed


def create_token(data: dict) -> str:
    import json, base64, hmac, hashlib, time
    payload = {**data, "exp": time.time() + TOKEN_EXP * 60}
    header  = base64.urlsafe_b64encode(b'{"alg":"HS256","typ":"JWT"}').rstrip(b"=").decode()
    body    = base64.urlsafe_b64encode(json.dumps(payload).encode()).rstrip(b"=").decode()
    sig_raw = hmac.new(SECRET_KEY.encode(), f"{header}.{body}".encode(), hashlib.sha256).digest()
    sig     = base64.urlsafe_b64encode(sig_raw).rstrip(b"=").decode()
    return f"{header}.{body}.{sig}"


def decode_token(token: str) -> dict:
    import json, base64, hmac, hashlib, time
    try:
        header, body, sig = token.split(".")
        # Verify signature
        expected_sig = hmac.new(
            SECRET_KEY.encode(),
            f"{header}.{body}".encode(),
            hashlib.sha256
        ).digest()
        expected_b64 = base64.urlsafe_b64encode(expected_sig).rstrip(b"=").decode()
        if sig != expected_b64:
            raise ValueError("Invalid signature")
        # Decode payload
        padded  = body + "=" * (-len(body) % 4)
        payload = json.loads(base64.urlsafe_b64decode(padded))
        if payload.get("exp", 0) < time.time():
            raise ValueError("Token expired")
        return payload
    except Exception as e:
        raise HTTPException(status_code=401, detail=f"Invalid token: {e}")


def get_current_user(token: str = Depends(oauth2_scheme), db: Session = Depends(get_db)):
    payload = decode_token(token)
    user    = db.query(UserModel).filter(UserModel.name == payload.get("sub")).first()
    if not user or not user.is_active:
        raise HTTPException(status_code=401, detail="User not found or inactive.")
    return user


def require_role(*roles):
    def checker(current_user: UserModel = Depends(get_current_user)):
        if current_user.role not in roles:
            raise HTTPException(status_code=403, detail=f"Requires role: {roles}")
        return current_user
    return checker


app = FastAPI(title="FaceTrack API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Path to face_engine.py — adjust if your layout differs
FACE_ENGINE = Path(__file__).parent.parent / "scripts" / "face_engine.py"


# ── Auto-migrate on startup ───────────────────────────────────────────────────

@app.on_event("startup")
def auto_migrate():
    """Automatically add new columns and tables if they don't exist yet."""
    import sqlite3 as _sq
    db_url = DATABASE_URL.replace("sqlite:///", "")
    if not db_url.startswith("/"):
        db_url = Path(__file__).parent / db_url.lstrip("./")
    try:
        con = _sq.connect(str(db_url))
        cur = con.cursor()
        cur.execute("PRAGMA table_info(users)")
        existing = {row[1] for row in cur.fetchall()}
        migrations = [
            ("roll_number", "ALTER TABLE users ADD COLUMN roll_number TEXT"),
            ("department",  "ALTER TABLE users ADD COLUMN department TEXT"),
            ("course",      "ALTER TABLE users ADD COLUMN course TEXT"),
            ("semester",    "ALTER TABLE users ADD COLUMN semester TEXT"),
            ("year",        "ALTER TABLE users ADD COLUMN year TEXT"),
        ]
        # Attendance table migrations
        cur.execute("PRAGMA table_info(attendance)")
        att_cols = {row[1] for row in cur.fetchall()}
        if "subject" not in att_cols:
            cur.execute("ALTER TABLE attendance ADD COLUMN subject TEXT")
            con.commit()
        for col, sql in migrations:
            if col not in existing:
                cur.execute(sql)
                con.commit()
        cur.execute(
            "SELECT name FROM sqlite_master WHERE type='index' AND name='ix_users_roll_number'"
        )
        if not cur.fetchone():
            cur.execute(
                "CREATE UNIQUE INDEX ix_users_roll_number ON users (roll_number) "
                "WHERE roll_number IS NOT NULL"
            )
            con.commit()
        cur.execute("""
            CREATE TABLE IF NOT EXISTS faculty_students (
                id           INTEGER PRIMARY KEY AUTOINCREMENT,
                faculty_name TEXT NOT NULL,
                student_name TEXT NOT NULL
            )
        """)
        cur.execute("CREATE INDEX IF NOT EXISTS ix_fs_faculty ON faculty_students (faculty_name)")
        cur.execute("CREATE INDEX IF NOT EXISTS ix_fs_student ON faculty_students (student_name)")
        con.commit()
        con.close()
    except Exception as e:
        print(f"[auto_migrate] warning: {e}")


# ── Health ────────────────────────────────────────────────────────────────────

@app.get("/health")
def health():
    return {"status": "ok", "time": datetime.utcnow().isoformat()}



# ── Auth endpoints ────────────────────────────────────────────────────────────

class LoginRequest(BaseModel):
    username: str
    password: str


class TokenOut(BaseModel):
    access_token: str
    token_type:   str = "bearer"
    role:         str
    name:         str


@app.post("/auth/login", response_model=TokenOut, tags=["auth"])
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    # Admin logs in by name; students & faculty log in by roll_number / faculty_id
    user = db.query(UserModel).filter(UserModel.name == payload.username).first()
    if not user:
        # Try matching by roll_number (used as login ID for students & faculty)
        user = db.query(UserModel).filter(UserModel.roll_number == payload.username).first()
    if not user or not user.is_active:
        raise HTTPException(401, "Invalid username or password.")
    if not user.password:
        raise HTTPException(401, "Account has no password set. Contact admin.")
    if not verify_password(payload.password, user.password):
        raise HTTPException(401, "Invalid username or password.")
    token = create_token({"sub": user.name, "role": user.role})
    return TokenOut(access_token=token, role=user.role, name=user.name)



class FaceImageRequest(BaseModel):
    image_b64: str


@app.post("/auth/face-login", response_model=TokenOut, tags=["auth"])
def face_login(payload: FaceImageRequest, db: Session = Depends(get_db)):
    """
    Authenticate a user by face recognition.
    Receives a base64 JPEG frame, runs face detection + matching,
    and returns a JWT token if a known face is found.
    """
    import base64 as _b64, tempfile, json, numpy as np

    try:
        img_bytes = _b64.b64decode(payload.image_b64)
    except Exception:
        raise HTTPException(400, "Invalid base64 image data.")

    with tempfile.NamedTemporaryFile(suffix=".jpg", delete=False) as tmp:
        tmp.write(img_bytes)
        tmp_path = tmp.name

    try:
        import cv2
        frame = cv2.imread(tmp_path)
        if frame is None:
            raise HTTPException(400, "Could not decode image.")

        gray    = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        cascade = cv2.CascadeClassifier(
            cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
        faces = cascade.detectMultiScale(gray, 1.1, 5, minSize=(60, 60))

        if len(faces) == 0:
            raise HTTPException(401, "No face detected. Please face the camera directly.")

        encodings_file = Path(__file__).parent.parent / "scripts" / "known_faces.json"
        if not encodings_file.exists():
            raise HTTPException(401, "No faces enrolled in the system yet.")

        with open(encodings_file) as f:
            raw = json.load(f)
        known_names = list(raw.keys())
        known_encs  = [np.array(v) for v in raw.values()]

        if not known_names:
            raise HTTPException(401, "No faces enrolled in the system yet.")

        from deepface import DeepFace

        def cosine_dist(a, b):
            a = a / (np.linalg.norm(a) + 1e-9)
            b = b / (np.linalg.norm(b) + 1e-9)
            return float(1 - np.dot(a, b))

        matched_name = None
        best_conf    = 0
        THRESHOLD    = 0.55  # generous threshold for login (stricter 0.40 used for attendance)

        # Try on the full frame first (handles cases where Haar Cascade crops poorly)
        candidates = [(x, y, w, h) for (x, y, w, h) in faces]

        for (x, y, w, h) in candidates:
            m    = 30  # wider margin for login
            crop = frame[max(0,y-m):y+h+m, max(0,x-m):x+w+m]
            with tempfile.NamedTemporaryFile(suffix=".jpg", delete=False) as ct:
                preprocess_and_save(crop, ct.name)
                crop_path = ct.name
            try:
                r   = DeepFace.represent(img_path=crop_path, model_name="Facenet",
                                         enforce_detection=False, detector_backend="opencv")
                emb = np.array(r[0]["embedding"])
                dists   = [cosine_dist(emb, e) for e in known_encs]
                best_i  = int(np.argmin(dists))
                if dists[best_i] <= THRESHOLD:
                    matched_name = known_names[best_i]
                    best_conf    = round((1 - dists[best_i]) * 100, 1)
                    break
            except Exception:
                pass
            finally:
                Path(crop_path).unlink(missing_ok=True)

        # Fallback: try on the full frame without cropping
        if not matched_name:
            with tempfile.NamedTemporaryFile(suffix=".jpg", delete=False) as ct:
                preprocess_and_save(frame, ct.name)
                full_path = ct.name
            try:
                r   = DeepFace.represent(img_path=full_path, model_name="Facenet",
                                         enforce_detection=False, detector_backend="opencv")
                emb = np.array(r[0]["embedding"])
                dists   = [cosine_dist(emb, e) for e in known_encs]
                best_i  = int(np.argmin(dists))
                if dists[best_i] <= THRESHOLD:
                    matched_name = known_names[best_i]
                    best_conf    = round((1 - dists[best_i]) * 100, 1)
            except Exception:
                pass
            finally:
                Path(full_path).unlink(missing_ok=True)

    finally:
        Path(tmp_path).unlink(missing_ok=True)

    if not matched_name:
        raise HTTPException(401, "Face not recognised. Make sure your face is enrolled and well-lit.")

    user = db.query(UserModel).filter(UserModel.name == matched_name).first()
    if not user or not user.is_active:
        raise HTTPException(401, "User account is inactive or not found.")

    token = create_token({"sub": user.name, "role": user.role})
    return TokenOut(access_token=token, role=user.role, name=user.name)


@app.get("/auth/me", tags=["auth"])
def me(current_user: UserModel = Depends(get_current_user)):
    return {
        "name":  current_user.name,
        "role":  current_user.role,
        "email": current_user.email,
        "phone": current_user.phone,
    }


@app.post("/auth/seed-admin", tags=["auth"])
def seed_admin(db: Session = Depends(get_db)):
    """
    Creates default admin account if none exists.
    Username: admin  Password: admin123
    Change password immediately after first login.
    """
    existing = db.query(UserModel).filter(UserModel.name == "admin").first()
    if existing:
        return {"message": "Admin already exists."}
    admin = UserModel(
        name="admin", role="admin",
        password=hash_password("admin123"), is_active=True,
    )
    db.add(admin); db.commit()
    return {"message": "Admin created. Username: admin  Password: admin123"}


@app.patch("/auth/change-password", tags=["auth"])
def change_password(
    body: dict,
    current_user: UserModel = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    new_pw = body.get("new_password", "").strip()
    if len(new_pw) < 4:
        raise HTTPException(400, "Password must be at least 4 characters.")
    current_user.password = hash_password(new_pw)
    db.commit()
    return {"message": "Password updated."}


# ── Student-specific endpoints ────────────────────────────────────────────────

@app.get("/student/my-attendance", tags=["student"])
def my_attendance(
    current_user: UserModel = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Student sees only their own attendance."""
    records = db.query(AttendanceModel).filter(
        AttendanceModel.user_name == current_user.name
    ).order_by(desc(AttendanceModel.timestamp)).all()

    # Compute rate based on unique days this student was present
    # vs total school days (any student had class)
    all_school_dates  = {r.session_date for r in db.query(AttendanceModel).all()}
    student_dates     = {r.session_date for r in records}
    total_days        = len(all_school_dates) or 1
    present_days      = len(student_dates)   # unique days present
    present           = len(records)          # total records (includes multi-subject)
    rate              = round((present_days / total_days) * 100, 1)

    return {
        "name":       current_user.name,
        "present":    present,
        "total_days": total_days,
        "rate":       rate,
        "records":    [
            {
                "date":    r.session_date,
                "time":    r.timestamp.isoformat(),
                "is_late": r.is_late,
                "subject": getattr(r, "subject", None),
            }
            for r in records
        ],
    }


@app.get("/student/profile", tags=["student"])
def student_profile(
    current_user: UserModel = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Return student profile details."""
    return {
        "name":        current_user.name,
        "roll_number": getattr(current_user, "roll_number", None),
        "email":       current_user.email,
        "phone":       current_user.phone,
        "department":  getattr(current_user, "department", None),
        "course":      getattr(current_user, "course", None),
        "semester":    getattr(current_user, "semester", None),
        "year":        getattr(current_user, "year", None),
        "enrolled_at": current_user.enrolled_at.isoformat() if current_user.enrolled_at else None,
    }


# ── Faculty endpoints ──────────────────────────────────────────────────────────

class FacultyStudentAssign(BaseModel):
    faculty_name: str
    student_names: list[str]


@app.post("/faculty/assign-students", tags=["faculty"])
def assign_students(payload: FacultyStudentAssign, db: Session = Depends(get_db)):
    """Admin assigns students to a faculty member."""
    # Remove old assignments for this faculty
    db.query(FacultyStudentModel).filter(
        FacultyStudentModel.faculty_name == payload.faculty_name
    ).delete()
    for sname in payload.student_names:
        db.add(FacultyStudentModel(faculty_name=payload.faculty_name, student_name=sname))
    db.commit()
    return {"assigned": len(payload.student_names)}



@app.get("/faculty/assigned-students", tags=["faculty"])
def get_assigned_students(faculty_name: str, db: Session = Depends(get_db)):
    """Get list of students currently assigned to a faculty member."""
    rows = db.query(FacultyStudentModel).filter(
        FacultyStudentModel.faculty_name == faculty_name
    ).all()
    names = [r.student_name for r in rows]
    students = db.query(UserModel).filter(UserModel.name.in_(names)).all()
    return [{"name": s.name, "roll_number": getattr(s, "roll_number", None),
             "department": getattr(s, "department", None), "year": getattr(s, "year", None)}
            for s in students]

@app.get("/faculty/my-students", tags=["faculty"])
def faculty_my_students(
    current_user: UserModel = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Faculty sees only their assigned students."""
    import json as _json
    if current_user.role == "admin":
        students = db.query(UserModel).filter(UserModel.role == "student").order_by(UserModel.name).all()
    else:
        rows = db.query(FacultyStudentModel).filter(
            FacultyStudentModel.faculty_name == current_user.name
        ).all()
        names = [r.student_name for r in rows]
        students = db.query(UserModel).filter(UserModel.name.in_(names)).order_by(UserModel.name).all()

    encodings_file = Path(__file__).parent.parent / "scripts" / "known_faces.json"
    known_names = set()
    if encodings_file.exists():
        try:
            with open(encodings_file) as f:
                known_names = set(_json.load(f).keys())
        except Exception:
            pass

    return [
        {
            "id":          s.id,
            "name":        s.name,
            "roll_number": getattr(s, "roll_number", None),
            "email":       s.email,
            "phone":       s.phone,
            "department":  getattr(s, "department", None),
            "course":      getattr(s, "course", None),
            "semester":    getattr(s, "semester", None),
            "year":        getattr(s, "year", None),
            "is_active":   s.is_active,
            "has_face":    s.name in known_names,
            "enrolled_at": s.enrolled_at.isoformat() if s.enrolled_at else None,
        }
        for s in students
    ]


@app.get("/faculty/list", tags=["faculty"])
def list_faculty(db: Session = Depends(get_db)):
    """List all faculty members with their assigned student counts."""
    faculty = db.query(UserModel).filter(UserModel.role == "faculty").order_by(UserModel.name).all()
    result = []
    for f in faculty:
        count = db.query(FacultyStudentModel).filter(FacultyStudentModel.faculty_name == f.name).count()
        result.append({
            "name":       f.name,
            "email":      f.email,
            "phone":      f.phone,
            "department": getattr(f, "department", None),
            "course":     getattr(f, "course", None),
            "is_active":  f.is_active,
            "student_count": count,
        })
    return result


@app.post("/admin/seed-demo", tags=["admin"])
def seed_demo(db: Session = Depends(get_db)):
    """Seed 18 demo users (15 students + 3 faculty) with attendance data."""
    import random, json as _json
    from datetime import date, timedelta

    demo_password = hash_password("demo1234")

    students = [
        {"name": "Aarav Sharma",    "roll_number": "22CS001", "department": "CSE"},
        {"name": "Priya Patel",     "roll_number": "22CS002", "department": "CSE"},
        {"name": "Rohan Mehta",     "roll_number": "22CS003", "department": "CSE"},
        {"name": "Ananya Singh",    "roll_number": "22CS004", "department": "AIML"},
        {"name": "Karan Verma",     "roll_number": "22CS005", "department": "AIML"},
        {"name": "Sneha Iyer",      "roll_number": "22EC001", "department": "ECE"},
        {"name": "Arjun Nair",      "roll_number": "22EC002", "department": "ECE"},
        {"name": "Divya Reddy",     "roll_number": "22EC003", "department": "ECE"},
        {"name": "Suraj Kumar",     "roll_number": "22ME001", "department": "Mechanical"},
        {"name": "Meera Joshi",     "roll_number": "22ME002", "department": "Mechanical"},
        {"name": "Vikram Rao",      "roll_number": "22ME003", "department": "Civil"},
        {"name": "Lakshmi Pillai",  "roll_number": "22CS006", "department": "CSM"},
        {"name": "Nikhil Desai",    "roll_number": "22CS007", "department": "IT"},
        {"name": "Pooja Gupta",     "roll_number": "22EC004", "department": "EEE"},
        {"name": "Aditya Bansal",   "roll_number": "22ME004", "department": "Chemical"},
    ]

    faculty_list = [
        {"name": "Dr. Rajesh Kumar",   "roll_number": "FAC001", "department": "CSE",        "course": "Data Structures & Algorithms", "email": "rajesh.kumar@college.edu"},
        {"name": "Prof. Sunita Rao",   "roll_number": "FAC002", "department": "ECE",        "course": "Digital Electronics",          "email": "sunita.rao@college.edu"},
        {"name": "Dr. Amit Tiwari",    "roll_number": "FAC003", "department": "Mechanical", "course": "Thermodynamics",               "email": "amit.tiwari@college.edu"},
    ]

    created = []

    for s in students:
        existing = db.query(UserModel).filter(UserModel.name == s["name"]).first()
        if existing:
            # Update department if it changed
            existing.department = s["department"]
            db.commit()
            continue
        u = UserModel(
            name=s["name"], roll_number=s["roll_number"],
            department=s["department"], semester=s.get("semester","3rd"), year=s.get("year","2nd Year"),
            role="student", password=demo_password, is_active=True,
        )
        db.add(u)
        created.append(s["name"])

    for f in faculty_list:
        existing = db.query(UserModel).filter(UserModel.name == f["name"]).first()
        if existing:
            existing.department  = f["department"]
            existing.course      = f["course"]
            if f.get("roll_number"):
                existing.roll_number = f["roll_number"]
            db.commit()
            continue
        u = UserModel(
            name=f["name"], email=f.get("email"),
            roll_number=f.get("roll_number"),
            department=f["department"], course=f["course"],
            role="faculty", password=demo_password, is_active=True,
        )
        db.add(u)
        created.append(f["name"])

    db.commit()

    # Assign faculty → students
    assignments = {
        "Dr. Rajesh Kumar":  ["Aarav Sharma","Priya Patel","Rohan Mehta","Ananya Singh","Karan Verma","Lakshmi Pillai","Nikhil Desai"],
        "Prof. Sunita Rao":  ["Sneha Iyer","Arjun Nair","Divya Reddy","Pooja Gupta"],
        "Dr. Amit Tiwari":   ["Suraj Kumar","Meera Joshi","Vikram Rao","Aditya Bansal"],
    }
    for fname, snames in assignments.items():
        if not db.query(FacultyStudentModel).filter(FacultyStudentModel.faculty_name == fname).first():
            for sname in snames:
                db.add(FacultyStudentModel(faculty_name=fname, student_name=sname))
    db.commit()

    # Generate attendance for last 20 days (random, weighted high)
    today = date.today()
    for sdata in students:
        sname = sdata["name"]
        for d in range(20):
            day = today - timedelta(days=d+1)
            if day.weekday() >= 5: continue  # skip weekends
            if random.random() < 0.78:  # 78% attendance rate
                if db.query(AttendanceModel).filter(
                    AttendanceModel.user_name == sname,
                    AttendanceModel.session_date == day.isoformat()
                ).first():
                    continue
                db.add(AttendanceModel(
                    user_name=sname,
                    timestamp=datetime.combine(day, datetime.min.time()).replace(hour=random.randint(8,10)),
                    session_date=day.isoformat(),
                    confidence=random.randint(85, 99),
                    is_late=(random.random() < 0.15),
                ))
    db.commit()
    return {"created": created, "message": f"{len(created)} users seeded."}

# ── Users ─────────────────────────────────────────────────────────────────────

class AtomicEnrollRequest(BaseModel):
    name:        str
    email:       Optional[str] = None
    phone:       Optional[str] = None
    role:        str = "student"
    password:    Optional[str] = None
    roll_number:  Optional[str] = None
    department:   Optional[str] = None
    course:       Optional[str] = None
    semester:     Optional[str] = None
    year:         Optional[str] = None
    # List of base64 JPEG face images (1–5). All must detect a face.
    face_images: list[str]  # non-empty


@app.post("/users/enroll-atomic", response_model=UserOut, tags=["users"])
def enroll_atomic(payload: AtomicEnrollRequest, db: Session = Depends(get_db)):
    """
    Atomic enrollment: user record + face encoding are created together or not at all.
    Requires at least one face image. If face detection fails on any image, nothing is saved.
    """
    import base64 as _b64, tempfile, json
    try:
        import numpy as np
        from deepface import DeepFace
    except ImportError:
        raise HTTPException(500, "DeepFace not installed on the server.")

    if not payload.face_images:
        raise HTTPException(400, "At least one face image is required.")

    # Block admin enrollment — admin is a single system account
    if payload.role == "admin":
        raise HTTPException(400, "Admin account cannot be created via enrollment. Use the seed script.")

    # Check duplicate name
    if db.query(UserModel).filter(UserModel.name == payload.name).first():
        raise HTTPException(400, f"'{payload.name}' already exists.")

    # Save directory for original images (enables future re-enrollment with better filters)
    images_dir = Path(__file__).parent.parent / "scripts" / "enrolled_images" / payload.name
    images_dir.mkdir(parents=True, exist_ok=True)

    # Process each face image — fail fast if any image has no face
    embeddings = []
    for idx, img_b64 in enumerate(payload.face_images):
        try:
            img_bytes = _b64.b64decode(img_b64)
        except Exception:
            raise HTTPException(400, f"Image {idx+1}: invalid base64 data.")

        with tempfile.NamedTemporaryFile(suffix=".jpg", delete=False) as tmp:
            tmp.write(img_bytes)
            tmp_path = tmp.name

        try:
            import shutil as _sh
            import cv2 as _ecv2

            # Save original image for future reprocessing
            orig_path = images_dir / f"face_{idx+1}.jpg"
            _sh.copy(tmp_path, str(orig_path))

            # Try preprocessed image first
            raw_frame = _ecv2.imread(tmp_path)
            proc_path = tmp_path + "_proc.jpg"
            if raw_frame is not None:
                preprocess_and_save(raw_frame, proc_path)
            else:
                _sh.copy(tmp_path, proc_path)

            embedding_found = False
            try:
                result = DeepFace.represent(
                    img_path=proc_path,
                    model_name="Facenet",
                    enforce_detection=False,
                    detector_backend="opencv",
                )
                embeddings.append(np.array(result[0]["embedding"]))
                embedding_found = True
            except Exception:
                pass
            finally:
                Path(proc_path).unlink(missing_ok=True)

            # Fallback: use original unprocessed image
            if not embedding_found:
                result = DeepFace.represent(
                    img_path=tmp_path,
                    model_name="Facenet",
                    enforce_detection=False,
                    detector_backend="opencv",
                )
                embeddings.append(np.array(result[0]["embedding"]))

        except Exception:
            Path(tmp_path).unlink(missing_ok=True)
            raise HTTPException(400, f"Image {idx+1}: no face detected. Please retake the photo.")
        finally:
            Path(tmp_path).unlink(missing_ok=True)

    # All images passed — compute average embedding
    avg_embedding = np.mean(embeddings, axis=0)

    # Save face encoding
    encodings_file = Path(__file__).parent.parent / "scripts" / "known_faces.json"
    known = {}
    if encodings_file.exists():
        with open(encodings_file) as f:
            known = json.load(f)
    known[payload.name] = avg_embedding.tolist()
    with open(encodings_file, "w") as f:
        json.dump(known, f, indent=2)

    # Create user in DB — only reached if face saved successfully
    data   = payload.model_dump(exclude={"face_images"})
    raw_pw = data.pop("password", None)
    yr     = data.pop("year",     None)
    sem    = data.pop("semester", None)

    user = UserModel(**data)
    if raw_pw:
        user.password = hash_password(raw_pw)

    db.add(user)
    db.commit()
    db.refresh(user)

    # Set year/semester after commit (handles migration-added columns)
    if yr or sem:
        import sqlite3 as _sq3
        _db_path = str(Path(__file__).parent / "attendance.db")
        try:
            _con = _sq3.connect(_db_path)
            _con.execute(
                "UPDATE users SET year=?, semester=? WHERE name=?",
                (yr, sem, payload.name)
            )
            _con.commit()
            _con.close()
        except Exception:
            pass
        db.refresh(user)

    user.has_password = bool(user.password)
    return user


@app.post("/users", response_model=UserOut, tags=["users"])
def create_user(payload: UserCreate, db: Session = Depends(get_db)):
    if db.query(UserModel).filter(UserModel.name == payload.name).first():
        raise HTTPException(400, f"'{payload.name}' already exists.")
    data = payload.model_dump()
    raw_pw = data.pop("password", None)
    user = UserModel(**data)
    if raw_pw:
        user.password = hash_password(raw_pw)
    db.add(user); db.commit(); db.refresh(user)
    user.has_password = bool(user.password)
    return user


@app.get("/users", tags=["users"])
def list_users(active_only: bool = True, db: Session = Depends(get_db)):
    import json as _json
    q = db.query(UserModel)
    if active_only:
        q = q.filter(UserModel.is_active == True)
    users = q.order_by(UserModel.name).all()

    # Load known faces to populate has_face flag
    encodings_file = Path(__file__).parent.parent / "scripts" / "known_faces.json"
    known_names = set()
    if encodings_file.exists():
        try:
            with open(encodings_file) as f:
                known_names = set(_json.load(f).keys())
        except Exception:
            pass

    result = []
    for u in users:
        result.append({
            "id":              u.id,
            "name":            u.name,
            "email":           u.email,
            "phone":           u.phone,
            "role":            u.role,
            "enrolled_at":     u.enrolled_at.isoformat() if u.enrolled_at else None,
            "is_active":       u.is_active,
            "has_password":    bool(u.password),
            "has_face":        u.name in known_names,
            "roll_number":     getattr(u, "roll_number", None),
            "department":      getattr(u, "department", None),
            "course":          getattr(u, "course", None),
        })
    return result


@app.patch("/users/{name}", response_model=UserOut, tags=["users"])
def update_user(name: str, payload: UserCreate, db: Session = Depends(get_db)):
    user = db.query(UserModel).filter(UserModel.name == name).first()
    if not user:
        raise HTTPException(404, f"'{name}' not found.")
    safe_fields = {"name", "email", "phone", "role", "roll_number", "department", "course", "semester", "year"}
    for k, v in payload.model_dump(exclude_unset=True).items():
        if k == "password":
            if v:
                user.password = hash_password(v)
        elif k in safe_fields:
            try:
                setattr(user, k, v)
            except Exception:
                pass
    db.commit(); db.refresh(user)
    return user


@app.delete("/users/{name}", tags=["users"])
def delete_user(name: str, db: Session = Depends(get_db)):
    """Deactivate a user (soft delete — keeps records)."""
    user = db.query(UserModel).filter(UserModel.name == name).first()
    if not user:
        raise HTTPException(404, f"'{name}' not found.")
    user.is_active = False
    db.commit()
    return {"message": f"'{name}' deactivated."}


@app.patch("/users/{name}/toggle-active", tags=["users"])
def toggle_active(name: str, db: Session = Depends(get_db)):
    """Toggle a user's active/inactive status."""
    user = db.query(UserModel).filter(UserModel.name == name).first()
    if not user:
        raise HTTPException(404, f"'{name}' not found.")
    user.is_active = not user.is_active
    db.commit()
    return {"name": name, "is_active": user.is_active,
            "message": f"'{name}' {'activated' if user.is_active else 'deactivated'}."}


@app.delete("/users/{name}/hard", tags=["users"])
def hard_delete_user(name: str, db: Session = Depends(get_db)):
    """Permanently delete a user and all their attendance records.
    Also works for orphan entries (attendance-only, no user profile)."""
    import json as _json

    user = db.query(UserModel).filter(UserModel.name == name).first()

    # Check if admin
    if user and user.role == "admin":
        raise HTTPException(403, "Cannot delete the admin account.")

    # For orphans there is no user row — still delete attendance records
    att_count = db.query(AttendanceModel).filter(AttendanceModel.user_name == name).count()
    if not user and att_count == 0:
        raise HTTPException(404, f"'{name}' not found.")

    # Delete attendance records
    db.query(AttendanceModel).filter(AttendanceModel.user_name == name).delete()

    # Delete faculty assignments (if any)
    db.query(FacultyStudentModel).filter(
        (FacultyStudentModel.student_name == name) |
        (FacultyStudentModel.faculty_name == name)
    ).delete()

    # Delete user record if it exists
    if user:
        db.delete(user)

    db.commit()

    # Remove from known_faces.json if present
    encodings_file = Path(__file__).parent.parent / "scripts" / "known_faces.json"
    if encodings_file.exists():
        try:
            with open(encodings_file) as f:
                faces = _json.load(f)
            if name in faces:
                del faces[name]
                with open(encodings_file, "w") as f:
                    _json.dump(faces, f, indent=2)
        except Exception:
            pass

    return {"message": f"'{name}' permanently deleted ({att_count} attendance records removed)."}


@app.get("/users/merged", tags=["users"])
def list_users_merged(
    faculty_name: Optional[str] = None,
    db: Session = Depends(get_db),
):
    """
    Returns all users. If faculty_name provided, returns only that
    faculty's assigned students (no orphans — faculty sees real profiles only).
    """
    import json as _json
    from sqlalchemy import distinct

    # Load known faces
    encodings_file = Path(__file__).parent.parent / "scripts" / "known_faces.json"
    known_names = set()
    if encodings_file.exists():
        try:
            with open(encodings_file) as f:
                known_names = set(_json.load(f).keys())
        except Exception:
            pass

    # Faculty: restrict to assigned students only
    if faculty_name:
        assigned = {r.student_name for r in db.query(FacultyStudentModel).filter(
            FacultyStudentModel.faculty_name == faculty_name).all()}
        db_users = db.query(UserModel).filter(
            UserModel.name.in_(assigned)
        ).order_by(UserModel.name).all()
        db_names = {u.name for u in db_users}
        result = []
        for u in db_users:
            result.append({
                "id": u.id, "name": u.name,
                "roll_number": getattr(u, "roll_number", None),
                "email": u.email, "phone": u.phone, "role": u.role,
                "enrolled_at": u.enrolled_at.isoformat() if u.enrolled_at else None,
                "is_active": u.is_active,
                "has_face": u.name in known_names,
                "has_password": bool(u.password),
                "semester": getattr(u, "semester", None),
                "year": getattr(u, "year", None),
                "is_orphan": False,
            })
        result.sort(key=lambda x: x["name"].lower())
        return result

    # Admin: all user records (including inactive)
    db_users = db.query(UserModel).filter(UserModel.role != 'admin').order_by(UserModel.name).all()
    db_names = {u.name for u in db_users}

    result = []
    for u in db_users:
        u.has_password = bool(u.password)
        u.has_face = u.name in known_names
        d = {
            "id": u.id,
            "name": u.name,
            "roll_number": getattr(u, "roll_number", None),
            "email": u.email,
            "phone": u.phone,
            "role": u.role,
            "enrolled_at": u.enrolled_at.isoformat() if u.enrolled_at else None,
            "is_active": u.is_active,
            "has_face":        u.has_face,
            "has_password":    u.has_password,
            "semester":        getattr(u, "semester", None),
            "year":            getattr(u, "year", None),
            "is_orphan":       False,
        }
        result.append(d)

    # Attendance-only names (present in attendance but not in users table)
    att_names = db.query(distinct(AttendanceModel.user_name)).all()
    att_names = {row[0] for row in att_names}
    orphan_names = att_names - db_names

    for name in sorted(orphan_names):
        result.append({
            "id":              None,
            "name":            name,
            "roll_number":     None,
            "email":           None,
            "phone":           None,
            "role":            "unknown",
            "enrolled_at":     None,
            "is_active":       False,
            "has_face":        name in known_names,
            "has_password":    False,
            "is_orphan":       True,
        })

    result.sort(key=lambda x: x["name"].lower())
    return result


# ── Attendance ────────────────────────────────────────────────────────────────

@app.post("/attendance/mark", response_model=AttendanceOut, tags=["attendance"])
def mark_attendance(payload: AttendanceMark, db: Session = Depends(get_db)):
    session_date = payload.session_date or date.today().isoformat()
    timestamp    = payload.timestamp    or datetime.utcnow()

    existing = db.query(AttendanceModel).filter(
        AttendanceModel.user_name    == payload.name,
        AttendanceModel.session_date == session_date,
    ).first()
    if existing:
        return existing

    is_late = False
    if payload.late_after:
        h, m   = map(int, payload.late_after.split(":"))
        cutoff = timestamp.replace(hour=h, minute=m, second=0, microsecond=0)
        is_late = timestamp > cutoff

    record = AttendanceModel(
        user_name=payload.name, timestamp=timestamp,
        session_date=session_date, confidence=payload.confidence,
        camera_id=payload.camera_id, is_late=is_late,
    )
    db.add(record); db.commit(); db.refresh(record)
    return record


@app.get("/attendance", response_model=list[AttendanceOut], tags=["attendance"])
def get_attendance(
    date_from:    Optional[str] = None,
    date_to:      Optional[str] = None,
    user_name:    Optional[str] = None,
    faculty_name: Optional[str] = None,
    limit:        int = Query(200, le=1000),
    db: Session = Depends(get_db),
):
    q = db.query(AttendanceModel)
    if date_from: q = q.filter(AttendanceModel.session_date >= date_from)
    if date_to:   q = q.filter(AttendanceModel.session_date <= date_to)
    if user_name: q = q.filter(AttendanceModel.user_name == user_name)
    if faculty_name:
        assigned = {r.student_name for r in db.query(FacultyStudentModel).filter(
            FacultyStudentModel.faculty_name == faculty_name).all()}
        q = q.filter(AttendanceModel.user_name.in_(assigned))
    return q.order_by(desc(AttendanceModel.timestamp)).limit(limit).all()


@app.get("/attendance/today", response_model=list[AttendanceOut], tags=["attendance"])
def get_today(db: Session = Depends(get_db)):
    today = date.today().isoformat()
    return db.query(AttendanceModel).filter(
        AttendanceModel.session_date == today
    ).order_by(desc(AttendanceModel.timestamp)).all()


@app.get("/attendance/summary/{session_date}", response_model=DailySummary, tags=["attendance"])
def daily_summary(
    session_date: str,
    faculty_name: Optional[str] = None,
    db: Session = Depends(get_db),
):
    # If faculty_name provided, restrict to their assigned students only
    if faculty_name:
        assigned = {r.student_name for r in db.query(FacultyStudentModel).filter(
            FacultyStudentModel.faculty_name == faculty_name).all()}
        all_users = db.query(UserModel).filter(
            UserModel.is_active == True,
            UserModel.role != 'admin',
            UserModel.name.in_(assigned)
        ).all()
        present = db.query(AttendanceModel).filter(
            AttendanceModel.session_date == session_date,
            AttendanceModel.user_name.in_(assigned)
        ).all()
    else:
        present   = db.query(AttendanceModel).filter(AttendanceModel.session_date == session_date).all()
        all_users = db.query(UserModel).filter(UserModel.is_active == True, UserModel.role != 'admin').all()

    present_names = {r.user_name for r in present}
    return DailySummary(
        date=session_date,
        total_present=len(present_names),
        total_enrolled=len(all_users),
        late_count=sum(1 for r in present if r.is_late),
        absent_names=sorted({u.name for u in all_users} - present_names),
    )


@app.get("/attendance/export", tags=["attendance"])
def export_csv(
    date_from: Optional[str] = None,
    date_to:   Optional[str] = None,
    db: Session = Depends(get_db),
):
    q = db.query(AttendanceModel)
    if date_from: q = q.filter(AttendanceModel.session_date >= date_from)
    if date_to:   q = q.filter(AttendanceModel.session_date <= date_to)
    records = q.order_by(AttendanceModel.session_date, AttendanceModel.timestamp).all()

    out = io.StringIO()
    w   = csv.writer(out)
    w.writerow(["ID", "Name", "Date", "Timestamp", "Late", "Confidence", "Camera"])
    for r in records:
        w.writerow([r.id, r.user_name, r.session_date, r.timestamp.isoformat(),
                    r.is_late, r.confidence or "", r.camera_id or ""])
    out.seek(0)
    return StreamingResponse(iter([out.getvalue()]), media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename=attendance.csv"})


# ── Attendance rate per student ───────────────────────────────────────────────

@app.get("/stats/rates", tags=["stats"])
def attendance_rates(
    date_from:    Optional[str] = None,
    date_to:      Optional[str] = None,
    faculty_name: Optional[str] = None,
    db: Session = Depends(get_db),
):
    """
    Return attendance % per person. If faculty_name provided,
    restricts to that faculty's assigned students only.
    """
    # Resolve target student set
    if faculty_name:
        assigned = {r.student_name for r in db.query(FacultyStudentModel).filter(
            FacultyStudentModel.faculty_name == faculty_name).all()}
        target_users = db.query(UserModel).filter(
            UserModel.is_active == True,
            UserModel.name.in_(assigned)
        ).all()
    else:
        assigned     = None
        target_users = db.query(UserModel).filter(UserModel.is_active == True, UserModel.role != 'admin').all()

    # Attendance records in range, scoped to target users
    q = db.query(AttendanceModel)
    if date_from: q = q.filter(AttendanceModel.session_date >= date_from)
    if date_to:   q = q.filter(AttendanceModel.session_date <= date_to)
    if assigned:  q = q.filter(AttendanceModel.user_name.in_(assigned))
    records = q.all()

    all_dates  = sorted({r.session_date for r in records})
    total_days = len(all_dates) if all_dates else 0

    counts: dict[str, int] = {}
    for r in records:
        counts[r.user_name] = counts.get(r.user_name, 0) + 1

    user_map  = {u.name: u for u in target_users}
    all_names = set(user_map.keys()) | set(counts.keys())

    result = []
    for name in all_names:
        u       = user_map.get(name)
        present = counts.get(name, 0)
        rate    = round((present / total_days) * 100, 1) if total_days > 0 else 0.0
        result.append({
            "name":       name,
            "phone":      u.phone  if u else None,
            "email":      u.email  if u else None,
            "role":       u.role   if u else "unknown",
            "present":    present,
            "total_days": total_days,
            "rate":       rate,
            "below_75":   rate < 75.0,
        })

    return sorted(result, key=lambda x: x["rate"])


@app.get("/stats/overview", tags=["stats"])
def overview_stats(
    faculty_name: Optional[str] = None,
    db: Session = Depends(get_db),
):
    today    = date.today().isoformat()
    week_ago = (date.today() - timedelta(days=7)).isoformat()

    # Only count STUDENTS — faculty/admin records inflate the numbers
    student_q = db.query(UserModel).filter(
        UserModel.is_active == True,
        UserModel.role == "student"
    )

    if faculty_name:
        assigned = {r.student_name for r in db.query(FacultyStudentModel).filter(
            FacultyStudentModel.faculty_name == faculty_name).all()}
        student_q = student_q.filter(UserModel.name.in_(assigned))

    student_names  = {u.name for u in student_q.all()}
    total_enrolled = len(student_names)

    # Today: unique students marked present
    today_present = db.query(AttendanceModel.user_name).filter(
        AttendanceModel.session_date == today,
        AttendanceModel.user_name.in_(student_names)
    ).distinct().count()

    # Week: records for students only
    week_records = db.query(AttendanceModel).filter(
        AttendanceModel.session_date >= week_ago,
        AttendanceModel.user_name.in_(student_names)
    ).all()

    # Avg rate = unique (student, day) pairs / (days × total students)
    unique_student_days = len({(r.user_name, r.session_date) for r in week_records})
    days_with_data      = len({r.session_date for r in week_records})

    avg_rate = round(
        (unique_student_days / (days_with_data * max(total_enrolled, 1))) * 100, 1
    ) if total_enrolled and days_with_data else 0
    avg_rate = min(avg_rate, 100.0)

    # Bar chart: unique students present per day
    daily: dict[str, set] = {}
    for r in week_records:
        daily.setdefault(r.session_date, set()).add(r.user_name)

    return {
        "today_present":  today_present,
        "total_enrolled": total_enrolled,
        "avg_weekly_rate": avg_rate,
        "daily_counts":   [{"date": d, "count": len(s)} for d, s in sorted(daily.items())],
    }


# ── Face engine control ───────────────────────────────────────────────────────

recognition_process = None   # global handle for the recognition subprocess

@app.post("/face/run", tags=["face"])
def run_face_command(payload: FaceCommand):
    """
    Trigger face_engine.py commands from the frontend.
    enroll/list/delete run synchronously and return output.
    recognize starts a background process.
    """
    global recognition_process

    if not FACE_ENGINE.exists():
        raise HTTPException(500, f"face_engine.py not found at {FACE_ENGINE}")

    if payload.command == "recognize":
        if recognition_process and recognition_process.poll() is None:
            return {"status": "already_running", "pid": recognition_process.pid}
        args = [sys.executable, str(FACE_ENGINE), "recognize",
                "--camera", str(payload.camera)]
        if payload.headless:
            args.append("--headless")
        recognition_process = subprocess.Popen(args,
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        return {"status": "started", "pid": recognition_process.pid}

    if payload.command == "stop":
        if recognition_process and recognition_process.poll() is None:
            recognition_process.terminate()
            return {"status": "stopped"}
        return {"status": "not_running"}

    # Synchronous commands: enroll, list, delete
    args = [sys.executable, str(FACE_ENGINE), payload.command]
    if payload.command == "enroll":
        if not payload.name:
            raise HTTPException(400, "name required for enroll")
        args += ["--name", payload.name]
        if payload.image_path:
            args += ["--image", payload.image_path]
        else:
            return {"status": "error",
                    "output": "Webcam enroll must be run from terminal. Use image upload instead."}
    elif payload.command == "delete":
        if not payload.name:
            raise HTTPException(400, "name required for delete")
        args += ["--name", payload.name]

    try:
        result = subprocess.run(args, capture_output=True, text=True, timeout=60)
        output = result.stdout + result.stderr
        return {"status": "ok" if result.returncode == 0 else "error", "output": output.strip()}
    except subprocess.TimeoutExpired:
        raise HTTPException(504, "Command timed out")


@app.get("/face/status", tags=["face"])
def recognition_status():
    global recognition_process
    if recognition_process is None:
        return {"running": False}
    running = recognition_process.poll() is None
    return {"running": running, "pid": recognition_process.pid if running else None}




# ── SMS alerts ────────────────────────────────────────────────────────────────

@app.post("/sms/send", tags=["sms"])
def send_sms_alerts(payload: SMSRequest, db: Session = Depends(get_db)):
    """
    Send SMS to students below the attendance threshold.
    Requires env vars: TWILIO_SID, TWILIO_TOKEN, TWILIO_FROM
    Set them before running the backend, or use dry_run=true to preview.
    """
    # Get rates
    q = db.query(AttendanceModel)
    if payload.date_from: q = q.filter(AttendanceModel.session_date >= payload.date_from)
    if payload.date_to:   q = q.filter(AttendanceModel.session_date <= payload.date_to)
    records    = q.all()
    all_dates  = sorted({r.session_date for r in records})
    total_days = len(all_dates) or 1
    counts: dict[str, int] = {}
    for r in records:
        counts[r.user_name] = counts.get(r.user_name, 0) + 1

    if payload.faculty_name:
        assigned = {r.student_name for r in db.query(FacultyStudentModel).filter(
            FacultyStudentModel.faculty_name == payload.faculty_name).all()}
        users = db.query(UserModel).filter(
            UserModel.is_active == True,
            UserModel.role == "student",
            UserModel.name.in_(assigned)
        ).all()
    else:
        users = db.query(UserModel).filter(
            UserModel.is_active == True, UserModel.role == "student"
        ).all()

    targets = []
    for u in users:
        rate = round((counts.get(u.name, 0) / total_days) * 100, 1)
        if rate < payload.threshold:
            targets.append({"name": u.name, "phone": u.phone, "rate": rate})

    if payload.dry_run:
        return {"dry_run": True, "would_message": targets, "total": len(targets)}

    # Send via Twilio
    sid   = os.environ.get("TWILIO_SID")
    token = os.environ.get("TWILIO_TOKEN")
    frm   = os.environ.get("TWILIO_FROM")

    if not all([sid, token, frm]):
        raise HTTPException(500,
            "Twilio not configured. Set TWILIO_SID, TWILIO_TOKEN, TWILIO_FROM env vars.")

    try:
        from twilio.rest import Client
        client = Client(sid, token)
    except ImportError:
        raise HTTPException(500, "Twilio not installed. Run: pip install twilio")

    sent, failed, skipped = [], [], []
    for t in targets:
        if not t["phone"]:
            skipped.append({"name": t["name"], "reason": "no phone number"})
            continue
        msg = (f"Dear {t['name']}, your attendance is {t['rate']}% which is below "
               f"the required {payload.threshold}%. Please contact your department.")
        try:
            client.messages.create(body=msg, from_=frm, to=t["phone"])
            sent.append({"name": t["name"], "phone": t["phone"], "rate": t["rate"]})
        except Exception as e:
            failed.append({"name": t["name"], "error": str(e)})

    return {"sent": sent, "failed": failed, "skipped": skipped,
            "total_sent": len(sent)}


# ── Browser-based face enrollment ─────────────────────────────────────────────

class EnrollFrameRequest(BaseModel):
    name:      str
    image_b64: str          # base64 JPEG from browser camera or uploaded file
    finalize:  bool = False # if True, treat as single image enrollment (no averaging)


# In-memory buffer: accumulate samples per name before finalizing
_enroll_samples: dict[str, list] = {}


@app.post("/face/enroll-frame", tags=["face"])
def enroll_frame(payload: EnrollFrameRequest):
    """
    Receive a base64 image from the browser, compute face embedding with
    DeepFace directly (no subprocess), save to known_faces.json.
    """
    import base64 as _b64, tempfile, json, numpy as np

    try:
        img_bytes = _b64.b64decode(payload.image_b64)
    except Exception:
        raise HTTPException(400, "Invalid base64 data.")

    with tempfile.NamedTemporaryFile(suffix=".jpg", delete=False) as tmp:
        tmp.write(img_bytes)
        tmp_path = tmp.name

    try:
        import cv2 as _cv2
        import shutil as _sh
        from deepface import DeepFace

        # Try 1: preprocessed image
        raw_frame = _cv2.imread(tmp_path)
        proc_path = tmp_path + "_proc.jpg"
        if raw_frame is not None:
            preprocess_and_save(raw_frame, proc_path)
        else:
            _sh.copy(tmp_path, proc_path)

        embedding = None
        try:
            result = DeepFace.represent(
                img_path=proc_path,
                model_name="Facenet",
                enforce_detection=False,
                detector_backend="opencv",
            )
            embedding = np.array(result[0]["embedding"])
        except Exception:
            pass
        finally:
            Path(proc_path).unlink(missing_ok=True)

        # Try 2: original image fallback
        if embedding is None:
            result = DeepFace.represent(
                img_path=tmp_path,
                model_name="Facenet",
                enforce_detection=False,
                detector_backend="opencv",
            )
            embedding = np.array(result[0]["embedding"])

    except Exception as e:
        Path(tmp_path).unlink(missing_ok=True)
        return {"status": "error", "message": "No face detected — please retake this photo."}
    finally:
        Path(tmp_path).unlink(missing_ok=True)

    encodings_file = Path(__file__).parent.parent / "scripts" / "known_faces.json"
    known = {}
    if encodings_file.exists():
        with open(encodings_file) as f:
            known = json.load(f)

    if payload.name not in _enroll_samples:
        _enroll_samples[payload.name] = []
    _enroll_samples[payload.name].append(embedding.tolist())
    count = len(_enroll_samples[payload.name])

    if payload.finalize or count >= 5:
        avg = np.mean(_enroll_samples[payload.name], axis=0)
        known[payload.name] = avg.tolist()
        with open(encodings_file, "w") as f:
            json.dump(known, f, indent=2)
        del _enroll_samples[payload.name]
        return {"status": "ok", "message": f"\'{payload.name}\' enrolled from {count} sample(s).", "finalized": True}

    return {"status": "ok", "message": f"Sample {count}/5 captured.", "finalized": False, "count": count}




# ── Per-frame recognition (called by browser live feed) ───────────────────────

class RecognizeFrameRequest(BaseModel):
    image_b64: str
    subject:   Optional[str] = None  # current class/subject being taught


# Session-level marked set — tracks who is already present today to skip cosine matching
_session_marked: set = set()

@app.post("/face/recognize-frame", tags=["face"])
def recognize_frame(payload: RecognizeFrameRequest, db: Session = Depends(get_db)):
    """
    Optimized face recognition:
    - OPT 1: Sort detected faces by area (largest = closest to camera first)
    - OPT 2: Process at most MAX_FACES per frame
    - OPT 3a: Skip entire loop if all known faces already marked today
    - OPT 3b: Match only against unmarked students (shrinks cosine search)
    - OPT 3c: Remove matched student from remaining targets within same frame
    """
    import base64 as _b64, tempfile, json, numpy as np

    MAX_FACES = 3
    THRESHOLD = 0.40
    MARGIN    = 20

    try:
        img_bytes = _b64.b64decode(payload.image_b64)
    except Exception:
        raise HTTPException(400, "Invalid base64 data.")

    with tempfile.NamedTemporaryFile(suffix=".jpg", delete=False) as tmp:
        tmp.write(img_bytes)
        tmp_path = tmp.name

    results = []
    try:
        import cv2
        frame = cv2.imread(tmp_path)
        if frame is None:
            return {"faces": [], "status": "error"}

        encodings_file = Path(__file__).parent.parent / "scripts" / "known_faces.json"
        if not encodings_file.exists():
            return {"faces": [], "status": "no_encodings"}

        with open(encodings_file) as f:
            raw = json.load(f)

        known_names = list(raw.keys())
        known_encs  = {n: np.array(v) for n, v in raw.items()}

        today = date.today().isoformat()

        # Exclude admin from recognition pool
        non_admin_known = {n for n in known_names
                           if not db.query(UserModel).filter(
                               UserModel.name == n, UserModel.role == "admin"
                           ).first()}

        # OPT 3a: Skip only if ALL students already marked for CURRENT SLOT
        # (not just for today — they need a new record each hour)
        slot_hour_check, slot_idx_check = get_current_slot()

        if slot_hour_check is not None:
            # Get current slot's subject for each student (simplified check)
            marked_this_slot = set()
            current_slot_records = db.query(AttendanceModel).filter(
                AttendanceModel.session_date == today,
                AttendanceModel.timestamp >= datetime.now().replace(minute=0, second=0, microsecond=0),
            ).all()
            for r in current_slot_records:
                marked_this_slot.add(r.user_name)
        else:
            # Outside class hours — use all-day check
            marked_this_slot = {
                r.user_name for r in db.query(AttendanceModel).filter(
                    AttendanceModel.session_date == today
                ).all()
            }

        if marked_this_slot.issuperset(non_admin_known):
            return {"faces": [], "status": "all_marked"}

        # Build remaining targets (not yet marked this slot)
        remaining = {n: e for n, e in known_encs.items() if n not in marked_this_slot and n in non_admin_known}

        gray    = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        cascade = cv2.CascadeClassifier(
            cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
        raw_faces = cascade.detectMultiScale(gray, 1.1, 5, minSize=(60, 60))

        if len(raw_faces) == 0:
            return {"faces": [], "status": "no_face"}

        # OPT 1: Sort by area descending (closest/largest face first)
        sorted_faces = sorted(raw_faces, key=lambda f: f[2] * f[3], reverse=True)

        from deepface import DeepFace

        def cosine_dist(a, b):
            a = a / (np.linalg.norm(a) + 1e-9)
            b = b / (np.linalg.norm(b) + 1e-9)
            return float(1 - np.dot(a, b))

        # OPT 2: Process at most MAX_FACES
        for (x, y, w, h) in sorted_faces[:MAX_FACES]:
            y1 = max(0, y - MARGIN);  y2 = min(frame.shape[0], y + h + MARGIN)
            x1 = max(0, x - MARGIN);  x2 = min(frame.shape[1], x + w + MARGIN)
            crop = frame[y1:y2, x1:x2]

            with tempfile.NamedTemporaryFile(suffix=".jpg", delete=False) as ct:
                preprocess_and_save(crop, ct.name)
                crop_path = ct.name

            matched, name = False, "Unknown"
            try:
                r   = DeepFace.represent(img_path=crop_path, model_name="Facenet",
                                         enforce_detection=False, detector_backend="opencv")
                emb = np.array(r[0]["embedding"])

                # OPT 3b: Match only against remaining (unmarked) students
                if remaining:
                    dists  = {n: cosine_dist(emb, e) for n, e in remaining.items()}
                    best_n = min(dists, key=dists.get)
                    if dists[best_n] <= THRESHOLD:
                        matched = True
                        name    = best_n
            except Exception:
                pass
            finally:
                Path(crop_path).unlink(missing_ok=True)

            if matched:
                # Determine current time slot and subject
                slot_hour, slot_idx = get_current_slot()

                # Look up this student's current subject based on their year/dept
                subject_for_slot = None
                student_user = db.query(UserModel).filter(UserModel.name == name).first()
                if student_user and slot_hour is not None:
                    import json as _sj
                    from pathlib import Path as _SP
                    # Get subjects for their year/dept (inline import to avoid circular)
                    _yr   = getattr(student_user, "year",       None) or "3rd Year"
                    _dept = getattr(student_user, "department", None) or "CSE"
                    _SUBJ = {
                        "1st Year": {
                            "1st": ["Engineering Mathematics I","Engineering Physics","Engineering Chemistry","Programming in C","Engineering Graphics"],
                            "2nd": ["Engineering Mathematics II","Engineering Physics Lab","Engineering Chemistry Lab","Data Structures","Environmental Science"],
                        },
                        "2nd Year": {
                            "3rd": {"CSE":["Discrete Mathematics","Digital Logic Design","Data Structures","Computer Organization","OOP with Java"],"AIML":["Discrete Mathematics","Digital Logic Design","Data Structures","Probability & Statistics","Python Programming"],"ECE":["Signals & Systems","Electronic Devices","Network Analysis","Electromagnetic Theory","Digital Electronics"],"EEE":["Electrical Machines I","Network Theory","Signals & Systems","Electromagnetic Fields","Measurements & Instruments"],"Mechanical":["Engineering Thermodynamics","Fluid Mechanics","Material Science","Manufacturing Processes","Kinematics of Machinery"],"_default":["Discrete Mathematics","Digital Logic Design","Data Structures","Computer Organization","OOP"]},
                            "4th": {"CSE":["Design & Analysis of Algorithms","Operating Systems","DBMS","Computer Networks","Software Engineering"],"AIML":["Design & Analysis of Algorithms","Machine Learning Basics","DBMS","Computer Networks","Statistics & Probability"],"ECE":["Analog Circuits","Digital Communication","Microprocessors","Control Systems","VLSI Design"],"EEE":["Electrical Machines II","Power Systems I","Control Systems","Power Electronics","Microcontrollers"],"Mechanical":["Machine Design","Heat Transfer","Theory of Machines","Industrial Engineering","Metrology"],"_default":["Algorithms","Operating Systems","DBMS","Computer Networks","Software Engineering"]},
                        },
                        "3rd Year": {
                            "5th": {"CSE":["Compiler Design","Computer Graphics","Cryptography & Network Security","Machine Learning","Cloud Computing"],"AIML":["Deep Learning","Natural Language Processing","Computer Vision","Reinforcement Learning","Big Data Analytics"],"ECE":["Wireless Communication","Embedded Systems","Signal Processing","Optical Communication","Antenna Theory"],"EEE":["Power Systems II","High Voltage Engineering","Switchgear & Protection","Electric Drives","Renewable Energy"],"Mechanical":["Finite Element Analysis","Refrigeration & AC","Automotive Engineering","Operations Research","CNC Programming"],"_default":["Compiler Design","Machine Learning","Cloud Computing","Network Security","Mobile Dev"]},
                            "6th": {"CSE":["Distributed Systems","Information Retrieval","Blockchain Technology","Internet of Things","Software Testing"],"AIML":["Generative AI","Edge Computing","AI for Healthcare","Autonomous Systems","MLOps"],"ECE":["5G Technologies","RF Circuit Design","Digital Image Processing","Satellite Communication","Nanoelectronics"],"EEE":["Smart Grid Technology","Electric Vehicle Technology","FACTS Devices","Power Quality","Industrial Automation"],"Mechanical":["Robotics","Rapid Prototyping","Vibration Analysis","Product Design","Six Sigma"],"_default":["Distributed Systems","IoT","Blockchain","DevOps","Software Testing"]},
                        },
                        "4th Year": {
                            "7th": {"CSE":["High Performance Computing","Advanced DBMS","Cyber Security","Research Methodology","Major Project I"],"AIML":["Advanced Deep Learning","AI in Robotics","Explainable AI","Research Methodology","Major Project I"],"ECE":["Radar & Navigation Systems","Advanced VLSI","Cognitive Radio","Research Methodology","Major Project I"],"EEE":["Advanced Power Systems","SCADA Systems","FACTS Devices","Research Methodology","Major Project I"],"Mechanical":["Advanced Manufacturing","Composite Materials","Additive Manufacturing","Research Methodology","Major Project I"],"_default":["Advanced Topics","Cyber Security","Research Methodology","Major Project I","Elective"]},
                            "8th": {"_default":["Major Project II","Entrepreneurship","Internship","Technical Seminar","Elective IV"]},
                        },
                    }
                    month = datetime.now().month
                    is_odd = 7 <= month <= 12
                    _sem_map = {"1st Year":"1st","2nd Year":"3rd","3rd Year":"5th","4th Year":"7th"} if is_odd else {"1st Year":"2nd","2nd Year":"4th","3rd Year":"6th","4th Year":"8th"}
                    _sem = _sem_map.get(_yr, "6th")
                    if _yr == "1st Year":
                        _subj_list = _SUBJ["1st Year"].get(_sem, [])
                    else:
                        _sem_data = _SUBJ.get(_yr, {}).get(_sem, {})
                        _subj_list = _sem_data.get(_dept, _sem_data.get("_default", []))
                    if _subj_list and slot_idx is not None and slot_idx < len(_subj_list):
                        subject_for_slot = _subj_list[slot_idx]

                # Check if already marked for THIS slot (same date + same subject or same hour)
                slot_start = datetime.now().replace(minute=0, second=0, microsecond=0) if slot_hour else None
                already = db.query(AttendanceModel).filter(
                    AttendanceModel.user_name    == name,
                    AttendanceModel.session_date == today,
                    AttendanceModel.subject      == subject_for_slot,
                ).first()

                if not already:
                    db.add(AttendanceModel(
                        user_name=name,
                        timestamp=datetime.utcnow(),
                        session_date=today,
                        subject=subject_for_slot,
                    ))
                    db.commit()

                # OPT 3c: Remove from remaining — student already matched this frame
                # Keep in pool for NEXT slot (don't remove permanently)
                remaining.pop(name, None)

            results.append({
                "box":     {"x": int(x), "y": int(y), "w": int(w), "h": int(h)},
                "matched": matched,
                "name":    name,
            })

    finally:
        Path(tmp_path).unlink(missing_ok=True)

    return {"faces": results, "status": "ok"}


# ── Live camera stream ────────────────────────────────────────────────────────
# Streams MJPEG frames with face recognition overlays directly to the browser.
# The frontend displays it as a simple <img src="/face/stream"> tag.

import threading
import time as _time

_stream_active  = False
_stream_thread  = None
_current_frame  = None   # latest JPEG bytes with annotations
_frame_lock     = threading.Lock()
_stream_db_url  = DATABASE_URL   # used inside thread to log attendance


def _recognition_loop(camera_index: int):
    """Runs in a background thread. Reads frames, annotates, stores in _current_frame."""
    global _stream_active, _current_frame

    import cv2
    import numpy as np

    # Lazy load encodings + DeepFace
    from pathlib import Path as _Path
    import json, sys as _sys

    encodings_file = _Path(__file__).parent.parent / "scripts" / "known_faces.json"

    def load_known():
        if not encodings_file.exists():
            return [], []
        with open(encodings_file) as f:
            raw = json.load(f)
        names = list(raw.keys())
        encs  = [np.array(v) for v in raw.values()]
        return names, encs

    def cosine_dist(a, b):
        a = a / (np.linalg.norm(a) + 1e-9)
        b = b / (np.linalg.norm(b) + 1e-9)
        return float(1 - np.dot(a, b))

    def get_emb(img_rgb):
        from deepface import DeepFace
        try:
            r = DeepFace.represent(img_path=img_rgb, model_name="Facenet",
                                   enforce_detection=True, detector_backend="opencv")
            return np.array(r[0]["embedding"])
        except Exception:
            return None

    cap = cv2.VideoCapture(camera_index)
    cap.set(cv2.CAP_PROP_FRAME_WIDTH,  640)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)

    cascade = cv2.CascadeClassifier(
        cv2.data.haarcascades + "haarcascade_frontalface_default.xml")

    last_logged: dict[str, float] = {}
    frame_n = 0
    names, encs = load_known()

    while _stream_active:
        ret, frame = cap.read()
        if not ret:
            _time.sleep(0.05)
            continue

        frame_n += 1

        # Reload encodings every 100 frames (picks up new enrollments live)
        if frame_n % 100 == 0:
            names, encs = load_known()

        # Run recognition every 4th frame
        if frame_n % 4 == 0 and names:
            gray  = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            faces = cascade.detectMultiScale(gray, 1.1, 5, minSize=(60, 60))

            for (x, y, w, h) in faces:
                m     = 20
                crop  = frame[max(0,y-m):y+h+m, max(0,x-m):x+w+m]
                rgb   = cv2.cvtColor(crop, cv2.COLOR_BGR2RGB)
                emb   = get_emb(rgb)

                if emb is not None and encs:
                    dists   = [cosine_dist(emb, e) for e in encs]
                    best_i  = int(np.argmin(dists))
                    matched = dists[best_i] <= 0.40
                    label   = names[best_i] if matched else "Unknown"
                    conf    = round((1 - dists[best_i]) * 100, 1) if matched else 0
                    color   = (0, 220, 100) if matched else (0, 80, 220)

                    if matched:
                        now = _time.time()
                        if now - last_logged.get(label, 0) >= 30:
                            last_logged[label] = now
                            # Log to DB directly (no subprocess needed)
                            try:
                                db = SessionLocal()
                                today = date.today().isoformat()
                                exists = db.query(AttendanceModel).filter(
                                    AttendanceModel.user_name    == label,
                                    AttendanceModel.session_date == today,
                                ).first()
                                if not exists:
                                    db.add(AttendanceModel(
                                        user_name=label,
                                        timestamp=datetime.utcnow(),
                                        session_date=today,
                                        confidence=int(conf),
                                    ))
                                    db.commit()
                                db.close()
                            except Exception:
                                pass
                else:
                    label, conf, color = "?", 0, (120, 120, 120)

                # Draw box + label
                cv2.rectangle(frame, (x, y), (x+w, y+h), color, 2)
                cv2.rectangle(frame, (x, y+h-28), (x+w, y+h), color, cv2.FILLED)
                txt = f"{label}  {conf}%" if conf else label
                cv2.putText(frame, txt, (x+6, y+h-9),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.55, (255, 255, 255), 1)

        # Encode to JPEG
        _, buf = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 75])
        with _frame_lock:
            _current_frame = buf.tobytes()

    cap.release()
    with _frame_lock:
        _current_frame = None


def _mjpeg_generator():
    """Yields MJPEG multipart frames for the streaming response."""
    while _stream_active:
        with _frame_lock:
            frame = _current_frame
        if frame is None:
            _time.sleep(0.05)
            continue
        yield (
            b"--frame\r\n"
            b"Content-Type: image/jpeg\r\n\r\n" + frame + b"\r\n"
        )
        _time.sleep(0.04)   # ~25 fps cap


@app.get("/face/stream", tags=["face"])
def video_stream(camera: int = 0):
    """
    MJPEG stream with live face recognition overlays.
    Use as: <img src="http://localhost:8000/face/stream" />
    """
    global _stream_active, _stream_thread

    if not _stream_active:
        _stream_active = True
        _stream_thread = threading.Thread(
            target=_recognition_loop, args=(camera,), daemon=True)
        _stream_thread.start()

    return StreamingResponse(
        _mjpeg_generator(),
        media_type="multipart/x-mixed-replace; boundary=frame",
    )


@app.post("/face/stream/stop", tags=["face"])
def stop_stream():
    global _stream_active
    _stream_active = False
    return {"status": "stopped"}


@app.get("/face/stream/status", tags=["face"])
def stream_status():
    return {"active": _stream_active}