# migrate.py — run once to apply schema changes to an existing database
import sqlite3, os

DB_PATH = os.environ.get("DB_PATH", "./attendance.db")

conn = sqlite3.connect(DB_PATH)
cursor = conn.cursor()

cursor.execute("PRAGMA table_info(users)")
cols = [row[1] for row in cursor.fetchall()]

# Column migrations for users table
col_migrations = [
    ("password",    "ALTER TABLE users ADD COLUMN password TEXT"),
    ("roll_number", "ALTER TABLE users ADD COLUMN roll_number TEXT"),
    ("department",  "ALTER TABLE users ADD COLUMN department TEXT"),
    ("course",      "ALTER TABLE users ADD COLUMN course TEXT"),
]

for col, sql in col_migrations:
    if col not in cols:
        cursor.execute(sql)
        conn.commit()
        print(f"✓ '{col}' column added to users.")
    else:
        print(f"'{col}' already exists, skipping.")

# Unique index on roll_number (SQLite can't do UNIQUE in ALTER TABLE)
cursor.execute("SELECT name FROM sqlite_master WHERE type='index' AND name='ix_users_roll_number'")
if not cursor.fetchone():
    cursor.execute(
        "CREATE UNIQUE INDEX ix_users_roll_number ON users (roll_number) "
        "WHERE roll_number IS NOT NULL"
    )
    conn.commit()
    print("✓ Unique index on 'roll_number' created.")
else:
    print("Unique index on 'roll_number' already exists, skipping.")

# Create faculty_students table if it doesn't exist
cursor.execute("""
    CREATE TABLE IF NOT EXISTS faculty_students (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        faculty_name TEXT NOT NULL,
        student_name TEXT NOT NULL
    )
""")
cursor.execute("CREATE INDEX IF NOT EXISTS ix_fs_faculty ON faculty_students (faculty_name)")
cursor.execute("CREATE INDEX IF NOT EXISTS ix_fs_student ON faculty_students (student_name)")
conn.commit()
print("✓ 'faculty_students' table ready.")

conn.close()
print("Migration complete.")