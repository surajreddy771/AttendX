"""
migrate_cleanup.py — Fix inconsistent database records

Fixes:
1. Correct semester for all students based on current month
2. Remove orphan attendance entries (no matching user profile) — optional
3. Deactivate/report test/incomplete profiles

Usage:
    python migrate_cleanup.py
    python migrate_cleanup.py --db path/to/attendance.db
    python migrate_cleanup.py --remove-orphans    # also delete orphan attendance records
"""
import sqlite3, sys, os
from datetime import date

DB_PATH = next((sys.argv[sys.argv.index("--db")+1] for _ in [0] if "--db" in sys.argv),
               os.path.join(os.path.dirname(__file__), "attendance.db"))

REMOVE_ORPHANS = "--remove-orphans" in sys.argv

conn = sqlite3.connect(DB_PATH)
conn.row_factory = sqlite3.Row
cur = conn.cursor()

# ── 1. Auto-correct semester for all students ─────────────────────────────────
month   = date.today().month
is_odd  = 7 <= month <= 12
SEM_MAP = {
    "1st Year": "1st" if is_odd else "2nd",
    "2nd Year": "3rd" if is_odd else "4th",
    "3rd Year": "5th" if is_odd else "6th",
    "4th Year": "7th" if is_odd else "8th",
}

print(f"\nCurrent month: {month} → {'ODD' if is_odd else 'EVEN'} semester period")
print("Correcting semesters…")

cur.execute("SELECT id, name, year, semester FROM users WHERE role='student' AND year IS NOT NULL")
rows = cur.fetchall()
updated = 0
for row in rows:
    correct = SEM_MAP.get(row["year"])
    if correct and row["semester"] != correct:
        cur.execute("UPDATE users SET semester=? WHERE id=?", (correct, row["id"]))
        print(f"  {row['name']}: {row['semester']} → {correct}  ({row['year']})")
        updated += 1
conn.commit()
print(f"  ✓ {updated} semesters corrected\n")

# ── 2. Identify issues ────────────────────────────────────────────────────────
print("Scanning for inconsistencies…")

# Orphan attendance (attendance record but no user profile)
cur.execute("""
    SELECT DISTINCT a.user_name FROM attendance a
    LEFT JOIN users u ON u.name = a.user_name
    WHERE u.id IS NULL
""")
orphans = [r[0] for r in cur.fetchall()]
print(f"\n{'='*50}")
print(f"Orphan attendance names ({len(orphans)}) — in attendance table but no user profile:")
for o in orphans:
    cur.execute("SELECT COUNT(*) FROM attendance WHERE user_name=?", (o,))
    n = cur.fetchone()[0]
    print(f"  '{o}' — {n} attendance records")

if REMOVE_ORPHANS and orphans:
    for o in orphans:
        cur.execute("DELETE FROM attendance WHERE user_name=?", (o,))
    conn.commit()
    print(f"  ✓ Removed {len(orphans)} orphan attendance sets")
else:
    print("  → Run with --remove-orphans to delete these records")

# Students missing year/semester
cur.execute("SELECT name, roll_number, year, semester, department FROM users WHERE role='student' AND (year IS NULL OR semester IS NULL OR department IS NULL)")
missing = cur.fetchall()
print(f"\nStudents with incomplete profiles ({len(missing)}):")
for r in missing:
    issues = []
    if not r["year"]:       issues.append("no year")
    if not r["semester"]:   issues.append("no semester")
    if not r["department"]: issues.append("no department")
    print(f"  {r['name']} ({r['roll_number'] or 'no roll'}) — {', '.join(issues)}")

# Duplicate roll numbers
cur.execute("""
    SELECT roll_number, COUNT(*) as cnt FROM users
    WHERE roll_number IS NOT NULL
    GROUP BY roll_number HAVING cnt > 1
""")
dupes = cur.fetchall()
if dupes:
    print(f"\nDuplicate roll numbers ({len(dupes)}):")
    for d in dupes:
        cur.execute("SELECT name FROM users WHERE roll_number=?", (d["roll_number"],))
        names = [r[0] for r in cur.fetchall()]
        print(f"  {d['roll_number']}: {', '.join(names)}")
else:
    print("\n✓ No duplicate roll numbers")

# Inactive students
cur.execute("SELECT name, roll_number FROM users WHERE role='student' AND is_active=0")
inactive = cur.fetchall()
print(f"\nInactive students ({len(inactive)}):")
for r in inactive:
    print(f"  {r['name']} ({r['roll_number'] or 'no roll'})")

print(f"\n{'='*50}")
print("Done. Database:", DB_PATH)
conn.close()