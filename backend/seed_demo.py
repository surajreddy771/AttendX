"""
seed_demo.py — Run this directly to populate demo data into attendance.db
Usage:  python seed_demo.py
        python seed_demo.py --db path/to/attendance.db

Students are distributed across all 4 years with different subjects per year.
Year → Subject mapping matches subjects.js in the frontend.
"""

import sqlite3, hashlib, hmac, os, random, sys
from datetime import date, datetime, timedelta

DB_PATH = sys.argv[sys.argv.index("--db") + 1] if "--db" in sys.argv else os.path.join(os.path.dirname(__file__), "attendance.db")
SECRET_KEY = "facetrack-dev-secret-change-in-prod"

def hash_password(password: str) -> str:
    return hmac.new(SECRET_KEY.encode(), password.encode(), hashlib.sha256).hexdigest()

conn = sqlite3.connect(DB_PATH)
conn.row_factory = sqlite3.Row
cur = conn.cursor()

# ── Ensure tables exist ───────────────────────────────────────────────────────
cur.executescript("""
CREATE TABLE IF NOT EXISTS users (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT UNIQUE NOT NULL,
    email       TEXT,
    phone       TEXT,
    role        TEXT DEFAULT 'student',
    enrolled_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    is_active   INTEGER DEFAULT 1,
    password    TEXT,
    roll_number TEXT UNIQUE,
    department  TEXT,
    course      TEXT,
    semester    TEXT,
    year        TEXT
);
CREATE TABLE IF NOT EXISTS faculty_students (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    faculty_name TEXT NOT NULL,
    student_name TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS attendance (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_name    TEXT NOT NULL,
    timestamp    DATETIME DEFAULT CURRENT_TIMESTAMP,
    session_date TEXT,
    confidence   INTEGER,
    camera_id    TEXT,
    is_late      INTEGER DEFAULT 0,
    note         TEXT,
    subject      TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS ix_users_roll_number
    ON users (roll_number) WHERE roll_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_fs_faculty ON faculty_students (faculty_name);
CREATE INDEX IF NOT EXISTS ix_fs_student ON faculty_students (student_name);
CREATE INDEX IF NOT EXISTS ix_att_user   ON attendance (user_name);
CREATE INDEX IF NOT EXISTS ix_att_date   ON attendance (session_date);
""")
conn.commit()

# Add year/semester columns if missing (migration)
cur.execute("PRAGMA table_info(users)")
cols = [r[1] for r in cur.fetchall()]
for col, sql in [
    ("semester", "ALTER TABLE users ADD COLUMN semester TEXT"),
    ("year",     "ALTER TABLE users ADD COLUMN year TEXT"),
]:
    if col not in cols:
        cur.execute(sql)
        conn.commit()
        print(f"✓ Added column: {col}")

DEMO_PW  = hash_password("demo1234")
ADMIN_PW = hash_password("admin123")

# ── Semester helper — mirrors subjects.js logic ───────────────────────────────
def _sem_for(year):
    is_odd = 7 <= date.today().month <= 12
    return {"1st Year":"1st","2nd Year":"3rd","3rd Year":"5th","4th Year":"7th"}[year] if is_odd \
        else {"1st Year":"2nd","2nd Year":"4th","3rd Year":"6th","4th Year":"8th"}[year]

# ── Admin ─────────────────────────────────────────────────────────────────────
cur.execute("SELECT id FROM users WHERE name = 'admin'")
if not cur.fetchone():
    cur.execute(
        "INSERT INTO users (name, role, password, is_active) VALUES (?, ?, ?, 1)",
        ("admin", "admin", ADMIN_PW)
    )
    print("✓ admin created")
else:
    print("  admin already exists")

# ── Students — 4 students per year, spread across departments ─────────────────
# Format: (name, roll_number, department, year, semester)
students = [
    # 1st Year
    ("Aarav Sharma",   "22CS001", "CSE",        "1st Year"),
    ("Priya Patel",    "22CS002", "CSE",        "1st Year"),
    ("Rohan Mehta",    "22EC001", "ECE",        "1st Year"),
    ("Ananya Singh",   "22ME001", "Mechanical", "1st Year"),
    # 2nd Year
    ("Karan Verma",    "21CS001", "CSE",        "2nd Year"),
    ("Sneha Iyer",     "21CS002", "CSE",        "2nd Year"),
    ("Arjun Nair",     "21EC001", "ECE",        "2nd Year"),
    ("Divya Reddy",    "21ME001", "Mechanical", "2nd Year"),
    # 3rd Year
    ("Suraj Kumar",    "20CS001", "CSE",        "3rd Year"),
    ("Meera Joshi",    "20CS002", "AIML",       "3rd Year"),
    ("Vikram Rao",     "20EC001", "ECE",        "3rd Year"),
    ("Lakshmi Pillai", "20ME001", "Mechanical", "3rd Year"),
    # 4th Year
    ("Nikhil Desai",   "19CS001", "CSE",        "4th Year"),
    ("Pooja Gupta",    "19CS002", "CSM",        "4th Year"),
    ("Aditya Bansal",  "19EC001", "EEE",        "4th Year"),
]

# Clear all existing roll numbers for demo students to avoid UNIQUE conflicts
student_names = [s[0] for s in students]
placeholders  = ",".join("?" * len(student_names))
cur.execute(f"UPDATE users SET roll_number=NULL WHERE name IN ({placeholders})", student_names)
conn.commit()
print("✓ Cleared existing roll numbers to prevent conflicts")

for name, roll, dept, year in students:
    semester = _sem_for(year)
    cur.execute("SELECT id FROM users WHERE name = ?", (name,))
    if cur.fetchone():
        # Clear roll_number first to avoid UNIQUE conflict, then set new one
        cur.execute("UPDATE users SET roll_number=NULL WHERE name=?", (name,))
        conn.commit()
        cur.execute(
            "UPDATE users SET department=?, roll_number=?, year=?, semester=? WHERE name=?",
            (dept, roll, year, semester, name)
        )
        print(f"  updated: {name} ({year}, {semester} Sem)")
    else:
        cur.execute(
            "INSERT INTO users (name, roll_number, department, year, semester, role, password, is_active) VALUES (?,?,?,?,?,?,?,1)",
            (name, roll, dept, year, semester, "student", DEMO_PW)
        )
        print(f"✓ created: {name} — {year}, {semester} Semester, {dept}")

# ── Faculty ───────────────────────────────────────────────────────────────────
faculty = [
    ("Dr. Rajesh Kumar",  "FAC001", "rajesh.kumar@college.edu",  "CSE",        "Data Structures & Algorithms"),
    ("Prof. Sunita Rao",  "FAC002", "sunita.rao@college.edu",    "ECE",        "Digital Electronics"),
    ("Dr. Amit Tiwari",   "FAC003", "amit.tiwari@college.edu",   "Mechanical", "Thermodynamics"),
]

for name, fac_id, email, dept, course in faculty:
    cur.execute("SELECT id FROM users WHERE name = ?", (name,))
    if cur.fetchone():
        cur.execute(
            "UPDATE users SET department=?, course=?, email=?, roll_number=? WHERE name=?",
            (dept, course, email, fac_id, name)
        )
        print(f"  updated: {name} (ID: {fac_id})")
    else:
        cur.execute(
            "INSERT INTO users (name, roll_number, email, department, course, role, password, is_active) VALUES (?,?,?,?,?,?,?,1)",
            (name, fac_id, email, dept, course, "faculty", DEMO_PW)
        )
        print(f"✓ created faculty: {name} (ID: {fac_id})")

conn.commit()

# ── Faculty → Student assignments ─────────────────────────────────────────────
assignments = {
    "Dr. Rajesh Kumar": [
        "Aarav Sharma","Priya Patel","Karan Verma","Sneha Iyer",
        "Suraj Kumar","Meera Joshi","Nikhil Desai","Pooja Gupta",
    ],
    "Prof. Sunita Rao": [
        "Rohan Mehta","Arjun Nair","Vikram Rao","Aditya Bansal",
    ],
    "Dr. Amit Tiwari": [
        "Ananya Singh","Divya Reddy","Lakshmi Pillai",
    ],
}

for fname, snames in assignments.items():
    cur.execute("SELECT COUNT(*) FROM faculty_students WHERE faculty_name=?", (fname,))
    if cur.fetchone()[0] == 0:
        for sname in snames:
            cur.execute("INSERT INTO faculty_students (faculty_name, student_name) VALUES (?,?)", (fname, sname))
        print(f"✓ assigned {len(snames)} students to {fname}")
    else:
        # Update to ensure correct assignments
        cur.execute("DELETE FROM faculty_students WHERE faculty_name=?", (fname,))
        for sname in snames:
            cur.execute("INSERT INTO faculty_students (faculty_name, student_name) VALUES (?,?)", (fname, sname))
        print(f"  refreshed assignments for {fname}")

conn.commit()

# ── Subjects — semester + department aware (mirrors subjects.js) ──────────────
from datetime import date as _date

def _get_sem(year):
    month = _date.today().month
    is_odd = 7 <= month <= 12
    return {"1st Year":"1st","2nd Year":"3rd","3rd Year":"5th","4th Year":"7th"}[year] if is_odd         else {"1st Year":"2nd","2nd Year":"4th","3rd Year":"6th","4th Year":"8th"}[year]

_SUBJ = {
    "1st Year": {
        "1st": ["Engineering Mathematics I","Engineering Physics","Engineering Chemistry",
                "Programming in C","Engineering Graphics"],
        "2nd": ["Engineering Mathematics II","Engineering Physics Lab","Engineering Chemistry Lab",
                "Data Structures","Environmental Science"],
    },
    "2nd Year": {
        "3rd": {
            "CSE":        ["Discrete Mathematics","Digital Logic Design","Data Structures","Computer Organization","OOP with Java"],
            "AIML":       ["Discrete Mathematics","Digital Logic Design","Data Structures","Probability & Statistics","Python Programming"],
            "ECE":        ["Signals & Systems","Electronic Devices","Network Analysis","Electromagnetic Theory","Digital Electronics"],
            "EEE":        ["Electrical Machines I","Network Theory","Signals & Systems","Electromagnetic Fields","Measurements & Instruments"],
            "Mechanical": ["Engineering Thermodynamics","Fluid Mechanics","Material Science","Manufacturing Processes","Kinematics of Machinery"],
            "_default":   ["Discrete Mathematics","Digital Logic Design","Data Structures","Computer Organization","OOP"],
        },
        "4th": {
            "CSE":        ["Design & Analysis of Algorithms","Operating Systems","DBMS","Computer Networks","Software Engineering"],
            "AIML":       ["Design & Analysis of Algorithms","Machine Learning Basics","DBMS","Computer Networks","Statistics & Probability"],
            "ECE":        ["Analog Circuits","Digital Communication","Microprocessors","Control Systems","VLSI Design"],
            "EEE":        ["Electrical Machines II","Power Systems I","Control Systems","Power Electronics","Microcontrollers"],
            "Mechanical": ["Machine Design","Heat Transfer","Theory of Machines","Industrial Engineering","Metrology"],
            "_default":   ["Algorithms","Operating Systems","DBMS","Computer Networks","Software Engineering"],
        },
    },
    "3rd Year": {
        "5th": {
            "CSE":        ["Compiler Design","Computer Graphics","Cryptography & Network Security","Machine Learning","Cloud Computing"],
            "AIML":       ["Deep Learning","Natural Language Processing","Computer Vision","Reinforcement Learning","Big Data Analytics"],
            "ECE":        ["Wireless Communication","Embedded Systems","Signal Processing","Optical Communication","Antenna Theory"],
            "EEE":        ["Power Systems II","High Voltage Engineering","Switchgear & Protection","Electric Drives","Renewable Energy"],
            "Mechanical": ["Finite Element Analysis","Refrigeration & AC","Automotive Engineering","Operations Research","CNC Programming"],
            "_default":   ["Compiler Design","Machine Learning","Cloud Computing","Network Security","Mobile Dev"],
        },
        "6th": {
            "CSE":        ["Distributed Systems","Information Retrieval","Blockchain Technology","Internet of Things","Software Testing"],
            "AIML":       ["Generative AI","Edge Computing","AI for Healthcare","Autonomous Systems","MLOps"],
            "ECE":        ["5G Technologies","RF Circuit Design","Digital Image Processing","Satellite Communication","Nanoelectronics"],
            "EEE":        ["Smart Grid Technology","Electric Vehicle Technology","FACTS Devices","Power Quality","Industrial Automation"],
            "Mechanical": ["Robotics","Rapid Prototyping","Vibration Analysis","Product Design","Six Sigma"],
            "_default":   ["Distributed Systems","IoT","Blockchain","DevOps","Software Testing"],
        },
    },
    "4th Year": {
        "7th": {
            "CSE":        ["High Performance Computing","Advanced DBMS","Cyber Security","Research Methodology","Major Project I"],
            "AIML":       ["Advanced Deep Learning","AI in Robotics","Explainable AI","Research Methodology","Major Project I"],
            "ECE":        ["Radar & Navigation Systems","Advanced VLSI","Cognitive Radio","Research Methodology","Major Project I"],
            "EEE":        ["Advanced Power Systems","SCADA Systems","FACTS Devices","Research Methodology","Major Project I"],
            "Mechanical": ["Advanced Manufacturing","Composite Materials","Additive Manufacturing","Research Methodology","Major Project I"],
            "_default":   ["Advanced Topics","Cyber Security","Research Methodology","Major Project I","Elective"],
        },
        "8th": {
            "_default":   ["Major Project II","Entrepreneurship","Internship","Technical Seminar","Elective IV"],
        },
    },
}

def get_subjects_for(year, dept):
    sem = _get_sem(year)
    if year == "1st Year":
        return _SUBJ["1st Year"].get(sem, _SUBJ["1st Year"]["1st"])
    sem_data = _SUBJ.get(year, {}).get(sem, {})
    return sem_data.get(dept, sem_data.get("_default", []))

# ── Subject schedule — each subject gets 2 slots per week (Mon-Fri rotation) ──
SLOT_TIMES = ["09:00", "10:00", "11:00", "12:00", "14:00"]

# ── Clear existing attendance for demo students and re-seed with correct subjects ──
print("\n⟳ Clearing old attendance for demo students (will re-seed with correct subjects)…")
student_names_list = [s[0] for s in students]
placeholders = ",".join("?" * len(student_names_list))
cur.execute(f"DELETE FROM attendance WHERE user_name IN ({placeholders})", student_names_list)
deleted = cur.rowcount
conn.commit()
print(f"  Cleared {deleted} old records")

# ── Attendance records — per subject per day ───────────────────────────────────
today = date.today()
random.seed(42)

att_created = 0
for name, roll, dept, year in students:
    semester = _sem_for(year)
    subjects = get_subjects_for(year, dept)
    base_rate = {"1st Year": 0.88, "2nd Year": 0.82, "3rd Year": 0.72, "4th Year": 0.78}[year]

    for d in range(30):
        day = today - timedelta(days=d + 1)
        if day.weekday() >= 5:
            continue  # skip weekends

        # Each weekday has 2-3 subjects based on day of week
        day_of_week = day.weekday()  # 0=Mon … 4=Fri
        # Rotate 2 subjects per day across the week
        day_subjects = [subjects[day_of_week % len(subjects)],
                        subjects[(day_of_week + 2) % len(subjects)]]

        for slot_idx, subject in enumerate(day_subjects):
            # Each subject has its own attendance probability
            # Some students may skip specific subjects
            subject_rate = base_rate - random.uniform(0, 0.12)

            if random.random() >= subject_rate:
                continue  # absent for this subject

            cur.execute(
                "SELECT id FROM attendance WHERE user_name=? AND session_date=? AND subject=?",
                (name, day.isoformat(), subject)
            )
            if cur.fetchone():
                continue

            hour_str   = SLOT_TIMES[slot_idx]
            hour, minute = int(hour_str.split(":")[0]), random.randint(0, 15)
            ts = datetime(day.year, day.month, day.day, hour, minute)
            is_late = 1 if minute > 10 else 0

            cur.execute(
                "INSERT INTO attendance (user_name, timestamp, session_date, subject, is_late) VALUES (?,?,?,?,?)",
                (name, ts.isoformat(), day.isoformat(), subject, is_late)
            )
            att_created += 1

conn.commit()
conn.close()

print(f"\n✓ {att_created} attendance records created/verified")
print(f"✓ Seed complete! Database: {DB_PATH}")
print("\n── Login credentials ──────────────────────────────")
print("  admin    / admin123")
print("\n  Students (password: demo1234)")
print("  1st Year: 22CS001, 22CS002, 22EC001, 22ME001")
print("  2nd Year: 21CS001, 21CS002, 21EC001, 21ME001")
print("  3rd Year: 20CS001, 20CS002, 20EC001, 20ME001")
print("  4th Year: 19CS001, 19CS002, 19EC001")
print("\n  Faculty (password: demo1234)")
print("  FAC001 (Dr. Rajesh Kumar)  FAC002 (Prof. Sunita Rao)  FAC003 (Dr. Amit Tiwari)")