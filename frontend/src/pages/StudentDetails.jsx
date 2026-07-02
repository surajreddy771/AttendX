import { useEffect, useState } from "react";
const API = "http://localhost:8000";

// ── Shared modal backdrop ────────────────────────────────────────────────────
function Modal({ onClose, children, width = 460 }) {
  return (
    <div
      style={{
        position: "fixed", inset: 0, background: "rgba(0,0,0,0.65)",
        display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000,
      }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div style={{
        background: "var(--bg1)", border: "1px solid var(--border)",
        borderRadius: "var(--radius)", padding: 28,
        width: `min(${width}px, 96vw)`, maxHeight: "90vh", overflowY: "auto",
      }}>
        {children}
      </div>
    </div>
  );
}

// ── Edit modal ───────────────────────────────────────────────────────────────
function EditModal({ user, onClose, onDone }) {
  const [name, setName]             = useState(user.name);
  const [rollNumber, setRollNumber] = useState(user.roll_number || "");
  const [email, setEmail]           = useState(user.email || "");
  const [phone, setPhone]           = useState(user.phone || "");
  const [role, setRole]             = useState(user.role === "unknown" ? "student" : user.role);
  const [department, setDepartment] = useState(user.department || "");
  const [year, setYear]             = useState(user.year || "");
  const [semester, setSemester]     = useState(user.semester || "");
  const [course, setCourse]         = useState(user.course || "");
  const [password, setPassword]     = useState("");
  const [saving, setSaving]         = useState(false);
  const [error, setError]           = useState("");

  // Auto-derive semester when year changes
  const deriveSemester = (y) => {
    const month = new Date().getMonth() + 1;
    const odd = month >= 7 && month <= 12;
    const map = { "1st Year": odd?"1st":"2nd", "2nd Year": odd?"3rd":"4th", "3rd Year": odd?"5th":"6th", "4th Year": odd?"7th":"8th" };
    return map[y] || "";
  };

  const handleYearChange = (y) => {
    setYear(y);
    setSemester(deriveSemester(y));
  };

  const handleSave = async () => {
    if (!name.trim()) { setError("Name is required."); return; }
    setError(""); setSaving(true);
    try {
      const body = {
        name: name.trim(),
        roll_number: rollNumber.trim() || null,
        email: email.trim() || null,
        phone: phone.trim() || null,
        role,
        department: department || null,
        year: year || null,
        semester: semester || null,
        course: course.trim() || null,
      };
      if (password.trim()) body.password = password.trim();

      const res = await fetch(`${API}/users/${encodeURIComponent(user.name)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        // Show detailed validation errors if present
        const detail = Array.isArray(data.detail)
          ? data.detail.map(e => `${e.loc?.slice(-1)[0]}: ${e.msg}`).join(", ")
          : data.detail || `Server error (${res.status})`;
        setError(detail);
      } else onDone(data);
    } catch (e) { setError(`Network error: ${e.message}`); }
    setSaving(false);
  };

  const DEPARTMENTS = ["CSE","ECE","EEE","Mechanical","Civil","IT","AIML","CSM","CET","AIDS","Chemical"];
  const YEARS       = ["1st Year","2nd Year","3rd Year","4th Year"];
  const SEMESTERS   = ["1st","2nd","3rd","4th","5th","6th","7th","8th"];

  return (
    <Modal onClose={onClose} width={520}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 16 }}>Edit profile</div>
          <div style={{ fontSize: 12, color: "var(--text2)", marginTop: 2 }}>{user.name}</div>
          {user.is_orphan && (
            <div style={{ fontSize: 11, color: "#f59e0b", marginTop: 4 }}>
              ⚠ Attendance records exist but no user profile. Saving will create their profile.
            </div>
          )}
        </div>
        <button className="btn btn-ghost" style={{ padding: "3px 10px", fontSize: 12 }} onClick={onClose}>✕</button>
      </div>

      {error && <div className="error-msg" style={{ marginBottom: 14 }}>{error}</div>}

      <div className="section-label">Personal Details</div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0 16px" }}>
        <div className="field">
          <label className="input-label">Full name *</label>
          <input className="input" value={name} onChange={e => setName(e.target.value)} />
        </div>
        <div className="field">
          <label className="input-label">Roll / Faculty ID</label>
          <input className="input" placeholder="e.g. 22CS101 / FAC001"
            value={rollNumber} onChange={e => setRollNumber(e.target.value)} />
        </div>
        <div className="field">
          <label className="input-label">Email</label>
          <input className="input" type="email" placeholder="email@example.com"
            value={email} onChange={e => setEmail(e.target.value)} />
        </div>
        <div className="field">
          <label className="input-label">Phone</label>
          <input className="input" placeholder="+919876543210"
            value={phone} onChange={e => setPhone(e.target.value)} />
        </div>
      </div>

      <div className="section-label" style={{ marginTop: 8 }}>Academic Details</div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0 16px" }}>
        <div className="field">
          <label className="input-label">Role</label>
          <select className="input" value={role} onChange={e => setRole(e.target.value)}>
            <option value="student">Student</option>
            <option value="faculty">Faculty</option>
          </select>
        </div>
        <div className="field">
          <label className="input-label">Department</label>
          <select className="input" value={department} onChange={e => setDepartment(e.target.value)}>
            <option value="">Select department</option>
            {DEPARTMENTS.map(d => <option key={d} value={d}>{d}</option>)}
          </select>
        </div>
        <div className="field">
          <label className="input-label">Year</label>
          <select className="input" value={year} onChange={e => handleYearChange(e.target.value)}>
            <option value="">Select year</option>
            {YEARS.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
        <div className="field">
          <label className="input-label">Semester</label>
          <select className="input" value={semester} onChange={e => setSemester(e.target.value)}>
            <option value="">Select semester</option>
            {SEMESTERS.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div className="field" style={{ gridColumn: "1 / -1" }}>
          <label className="input-label">Course / Specialisation <span style={{ color: "var(--text2)", fontWeight: 400 }}>(optional)</span></label>
          <input className="input" placeholder="e.g. Data Structures & Algorithms"
            value={course} onChange={e => setCourse(e.target.value)} />
        </div>
      </div>

      <div className="section-label" style={{ marginTop: 8 }}>Security</div>
      <div className="field">
        <label className="input-label">New password <span style={{ fontWeight: 400, color: "var(--text2)" }}>(leave blank to keep current)</span></label>
        <input className="input" type="password" placeholder="••••••••"
          value={password} onChange={e => setPassword(e.target.value)} />
      </div>

      <div style={{ display: "flex", gap: 10, marginTop: 12 }}>
        <button className="btn btn-ghost" style={{ flex: 1 }} onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" style={{ flex: 1, opacity: saving ? 0.6 : 1 }}
          disabled={saving} onClick={handleSave}>
          {saving ? "Saving…" : "Save changes"}
        </button>
      </div>
    </Modal>
  );
}

// ── Detail drawer ────────────────────────────────────────────────────────────
function DetailDrawer({ user, onClose, onEdit, onDeactivate, onToggleActive, onHardDelete, isAdmin }) {
  const [attendance, setAttendance] = useState([]);
  const [loadingAtt, setLoadingAtt] = useState(true);

  useEffect(() => {
    setLoadingAtt(true);
    fetch(`${API}/attendance?user_name=${encodeURIComponent(user.name)}&limit=500`)
      .then(r => r.json())
      .then(d => { setAttendance(Array.isArray(d) ? d : []); setLoadingAtt(false); })
      .catch(() => { setAttendance([]); setLoadingAtt(false); });
  }, [user.name]);

  // Per-subject breakdown from real attendance records
  const subjectMap = {};
  attendance.forEach(a => {
    if (!a.subject) return;
    if (!subjectMap[a.subject]) subjectMap[a.subject] = { present: 0, late: 0 };
    subjectMap[a.subject].present += 1;
    if (a.is_late) subjectMap[a.subject].late += 1;
  });
  const subjectList = Object.entries(subjectMap).sort((a, b) => a[0].localeCompare(b[0]));

  // Overall rate
  const totalPresent = attendance.length;
  const uniqueDays   = new Set(attendance.map(a => a.session_date)).size;

  const Field = ({ label, value }) => (
    <div style={{ marginBottom: 12 }}>
      <div style={{ fontSize: 11, color: "var(--text2)", marginBottom: 3, textTransform: "uppercase", letterSpacing: "0.05em" }}>{label}</div>
      <div style={{ fontSize: 13, color: "var(--text0)", fontWeight: 500 }}>
        {value || <span style={{ color: "var(--text2)" }}>—</span>}
      </div>
    </div>
  );

  const rateColor = pct => pct >= 75 ? "#00e5a0" : pct >= 60 ? "#f59e0b" : "#ff6b6b";

  return (
    <div style={{
      position: "fixed", top: 0, right: 0, bottom: 0,
      width: "min(420px, 95vw)",
      background: "var(--bg1)", borderLeft: "1px solid var(--border)",
      boxShadow: "-4px 0 24px rgba(0,0,0,0.3)",
      zIndex: 900, display: "flex", flexDirection: "column",
      animation: "slideIn 0.2s ease",
    }}>
      <style>{`@keyframes slideIn { from{transform:translateX(100%)} to{transform:translateX(0)} }`}</style>

      {/* Header */}
      <div style={{ padding: "18px 20px", borderBottom: "1px solid var(--border)", display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 4 }}>{user.name}</div>
          {user.is_orphan && (
            <div style={{ fontSize: 11, color: "#f59e0b", background: "rgba(245,158,11,0.1)", border: "1px solid rgba(245,158,11,0.3)", borderRadius: 4, padding: "3px 8px", marginBottom: 6 }}>
              ⚠ Attendance records exist but no user profile
            </div>
          )}
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {!user.is_orphan && <span className={`badge ${user.role}`}>{user.role}</span>}
            {user.is_active && !user.is_orphan ? <span className="badge present">Active</span> : !user.is_orphan && <span className="badge absent">Inactive</span>}
            {user.has_face ? <span style={{ fontSize: 11, color: "#22c55e", fontWeight: 600 }}>✓ Face enrolled</span>
                           : <span style={{ fontSize: 11, color: "#f59e0b", fontWeight: 600 }}>⚠ No face</span>}
          </div>
        </div>
        <button className="btn btn-ghost" style={{ padding: "3px 10px", fontSize: 12 }} onClick={onClose}>✕</button>
      </div>

      <div style={{ flex: 1, overflowY: "auto", padding: 20 }}>

        {/* Profile fields */}
        {!user.is_orphan && (
          <>
            <div className="section-label">Profile</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0 16px" }}>
              <Field label="Roll Number"  value={user.roll_number} />
              <Field label="Department"   value={user.department} />
              <Field label="Year"         value={user.year} />
              <Field label="Semester"     value={user.semester ? `${user.semester} Semester` : null} />
              <Field label="Email"        value={user.email} />
              <Field label="Phone"        value={user.phone} />
              <Field label="Enrolled on"  value={user.enrolled_at ? new Date(user.enrolled_at).toLocaleDateString() : null} />
            </div>
          </>
        )}

        <div style={{ borderTop: "1px solid var(--border)", margin: "16px 0" }} />

        {/* Attendance summary */}
        <div className="section-label">Attendance Summary</div>
        {loadingAtt ? (
          <div className="loading" style={{ fontSize: 12 }}>Loading…</div>
        ) : (
          <>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 16 }}>
              {[
                { label: "Total Sessions", value: totalPresent, color: "var(--accent)" },
                { label: "Days Present",   value: uniqueDays,   color: "var(--text0)" },
              ].map(c => (
                <div key={c.label} style={{ background: "var(--bg2)", borderRadius: 8, padding: "12px 14px", border: "1px solid var(--border)" }}>
                  <div style={{ fontSize: 22, fontWeight: 700, color: c.color }}>{c.value}</div>
                  <div style={{ fontSize: 11, color: "var(--text2)", marginTop: 2 }}>{c.label}</div>
                </div>
              ))}
            </div>

            {/* Per-subject breakdown */}
            {subjectList.length > 0 && (
              <>
                <div className="section-label" style={{ marginTop: 8 }}>Subject-wise</div>
                {subjectList.map(([subj, data]) => {
                  const pct = Math.min(100, Math.round((data.present / Math.max(data.present, 1)) * 100));
                  return (
                    <div key={subj} style={{ marginBottom: 10 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                        <span style={{ fontSize: 12, color: "var(--text1)", fontWeight: 500 }}>{subj}</span>
                        <span style={{ fontSize: 12, fontWeight: 700, color: rateColor(data.present > 0 ? 80 : 0), fontFamily: "var(--font-mono)" }}>
                          {data.present} sessions{data.late > 0 ? ` · ${data.late} late` : ""}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </>
            )}

            {/* Recent sessions */}
            {attendance.length > 0 && (
              <>
                <div className="section-label" style={{ marginTop: 8 }}>Recent Sessions</div>
                {attendance.slice(0, 10).map((a, i) => (
                  <div key={i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "7px 0", borderBottom: "1px solid var(--border)", fontSize: 12 }}>
                    <div>
                      <span style={{ color: "var(--text1)", fontWeight: 500 }}>
                        {new Date(a.timestamp).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
                      </span>
                      {a.subject && (
                        <span style={{ marginLeft: 8, fontSize: 11, color: "var(--text2)" }}>{a.subject}</span>
                      )}
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ color: "var(--text2)", fontFamily: "var(--font-mono)" }}>
                        {new Date(a.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </span>
                      {a.is_late && <span className="badge late">Late</span>}
                    </div>
                  </div>
                ))}
                {attendance.length > 10 && (
                  <div style={{ fontSize: 11, color: "var(--text2)", marginTop: 8, textAlign: "center" }}>
                    + {attendance.length - 10} more sessions
                  </div>
                )}
              </>
            )}

            {attendance.length === 0 && (
              <div className="empty-state" style={{ padding: "20px 0" }}>
                <span className="empty-state-icon">📋</span>
                <span>No attendance records yet</span>
              </div>
            )}
          </>
        )}
      </div>

      <div style={{ padding: "14px 20px", borderTop: "1px solid var(--border)" }}>
        {isAdmin && !user.is_orphan && (
          <>
            {/* Row 1: Edit */}
            <button className="btn btn-primary" style={{ width: "100%", marginBottom: 8 }}
              onClick={() => onEdit(user)}>
              ✏ Edit details
            </button>

            {/* Row 2: Toggle active + Hard delete */}
            <div style={{ display: "flex", gap: 8 }}>
              <button onClick={() => onToggleActive(user)} style={{
                flex: 1, padding: "8px 10px", borderRadius: 6, fontSize: 12,
                cursor: "pointer", transition: "all 0.15s",
                background: user.is_active ? "rgba(245,158,11,0.08)" : "rgba(0,229,160,0.08)",
                color:      user.is_active ? "#f59e0b" : "#00e5a0",
                border:     user.is_active ? "1px solid rgba(245,158,11,0.3)" : "1px solid rgba(0,229,160,0.3)",
              }}>
                {user.is_active ? "⏸ Deactivate" : "▶ Activate"}
              </button>
              <button onClick={() => onHardDelete(user)} style={{
                flex: 1, padding: "8px 10px", borderRadius: 6, fontSize: 12,
                cursor: "pointer", transition: "all 0.15s",
                background: "rgba(239,68,68,0.08)",
                color: "#ff6b6b",
                border: "1px solid rgba(239,68,68,0.3)",
              }}
                onMouseEnter={e => { e.currentTarget.style.background = "rgba(239,68,68,0.18)"; }}
                onMouseLeave={e => { e.currentTarget.style.background = "rgba(239,68,68,0.08)"; }}>
                🗑 Delete permanently
              </button>
            </div>
          </>
        )}
        {isAdmin && user.is_orphan && (
          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn btn-primary" style={{ flex: 1 }} onClick={() => onEdit(user)}>
              Add profile
            </button>
            <button onClick={() => onHardDelete(user)} style={{
              flex: 1, padding: "8px 10px", borderRadius: 6, fontSize: 12,
              cursor: "pointer", background: "rgba(239,68,68,0.08)",
              color: "#ff6b6b", border: "1px solid rgba(239,68,68,0.3)",
            }}>
              🗑 Delete records
            </button>
          </div>
        )}
        {!isAdmin && (
          <button className="btn btn-ghost" style={{ width: "100%" }} onClick={onClose}>Close</button>
        )}
      </div>
    </div>
  );
}

// ── Main page ────────────────────────────────────────────────────────────────
export default function StudentDetails({ currentUser }) {
  const isAdmin   = currentUser?.role === "admin";
  const isFaculty = currentUser?.role === "faculty";
  const [users, setUsers]               = useState([]);
  const [loading, setLoading]           = useState(true);
  const [fetchError, setFetchError]     = useState("");
  const [search, setSearch]             = useState("");
  const [filterRole, setFilterRole]     = useState("all");
  const [filterFace, setFilterFace]     = useState("all");
  const [filterActive, setFilterActive] = useState("all");
  const [sortBy, setSortBy]             = useState("name");
  const [sortDir, setSortDir]           = useState("asc");
  const [selected, setSelected]         = useState(null);
  const [actionMsg, setActionMsg]       = useState("");
  const [editUser, setEditUser]         = useState(null);

  const loadUsers = async () => {
    setLoading(true);
    setFetchError("");
    try {
      const facultyQ = isFaculty ? `?faculty_name=${encodeURIComponent(currentUser.name)}` : "";
      const endpoint = `${API}/users/merged${facultyQ}`;
      const r = await fetch(endpoint);
      if (!r.ok) { setFetchError(`Server responded with ${r.status}`); setLoading(false); return; }
      const d = await r.json();
      if (Array.isArray(d)) setUsers(d);
      else setFetchError("Unexpected response format from server.");
    } catch {
      setFetchError("Cannot reach the API — make sure the backend is running on port 8000.");
    }
    setLoading(false);
  };

  useEffect(() => { loadUsers(); }, []);

  const handleToggleActive = async (u) => {
    if (!window.confirm(`${u.is_active ? "Deactivate" : "Activate"} '${u.name}'?`)) return;
    const res = await fetch(`${API}/users/${encodeURIComponent(u.name)}/toggle-active`, { method: "PATCH" });
    if (res.ok) { loadUsers(); setSelected(null); }
  };

  const handleHardDelete = async (u) => {
    if (!window.confirm(
      `PERMANENTLY DELETE '${u.name}'?\n\nThis will remove:\n• Their user profile\n• All attendance records\n• Face enrollment\n\nThis cannot be undone.`
    )) return;
    const res = await fetch(`${API}/users/${encodeURIComponent(u.name)}/hard`, { method: "DELETE" });
    if (res.ok) { loadUsers(); setSelected(null); }
  };

  const handleDeactivate = async (user) => {
    if (!confirm(`Deactivate '${user.name}'?`)) return;
    await fetch(`${API}/users/${encodeURIComponent(user.name)}`, { method: "DELETE" });
    setSelected(null);
    loadUsers();
  };

  const handleEditDone = async () => {
    setEditUser(null);
    const facultyQ = isFaculty ? `?faculty_name=${encodeURIComponent(currentUser.name)}` : "";
      const endpoint = `${API}/users/merged${facultyQ}`;
      const r = await fetch(endpoint);
    const d = await r.json();
    const arr = Array.isArray(d) ? d : [];
    setUsers(arr);
    if (selected) setSelected(arr.find(u => u.name === selected.name) || null);
  };

  const toggleSort = (col) => {
    if (sortBy === col) setSortDir(d => d === "asc" ? "desc" : "asc");
    else { setSortBy(col); setSortDir("asc"); }
  };

  const SortTh = ({ col, children }) => (
    <th style={{ cursor: "pointer", userSelect: "none", whiteSpace: "nowrap" }}
      onClick={() => toggleSort(col)}>
      {children}
      {sortBy === col && <span style={{ marginLeft: 4, color: "var(--accent)" }}>{sortDir === "asc" ? "↑" : "↓"}</span>}
    </th>
  );

  const filtered = users.filter(u => {
    if (filterRole !== "all" && u.role !== filterRole) return false;
    if (filterFace === "yes" && !u.has_face) return false;
    if (filterFace === "no"  &&  u.has_face) return false;
    if (filterActive === "active"   && (!u.is_active || u.is_orphan)) return false;
    if (filterActive === "inactive" && (u.is_active  || u.is_orphan)) return false;
    if (filterActive === "orphan"   && !u.is_orphan)  return false;
    const q = search.toLowerCase();
    if (q && !u.name.toLowerCase().includes(q) &&
        !(u.roll_number || "").toLowerCase().includes(q) &&
        !(u.email || "").toLowerCase().includes(q) &&
        !(u.phone || "").includes(q)) return false;
    return true;
  });

  const sorted = [...filtered].sort((a, b) => {
    let va = a[sortBy] ?? "";
    let vb = b[sortBy] ?? "";
    if (sortBy === "enrolled_at") { va = new Date(va || 0); vb = new Date(vb || 0); }
    else { va = String(va).toLowerCase(); vb = String(vb).toLowerCase(); }
    if (va < vb) return sortDir === "asc" ? -1 : 1;
    if (va > vb) return sortDir === "asc" ?  1 : -1;
    return 0;
  });

  const stats = {
    total:          users.length,
    active:         users.filter(u => u.is_active && !u.is_orphan).length,
    withFace:       users.filter(u => u.has_face).length,
    orphans:        users.filter(u => u.is_orphan).length,
  };

  return (
    <div>
      <div className="page-title">Student Details</div>

      {fetchError && (
        <div className="error-msg" style={{ marginBottom: 16, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span>{fetchError}</span>
          <button className="btn btn-ghost" style={{ fontSize: 11, padding: "2px 10px" }} onClick={loadUsers}>Retry</button>
        </div>
      )}

      {/* Stat cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 12, marginBottom: 20 }}>
        {[
          { label: "Total",          value: stats.total,           color: "var(--accent)" },
          { label: "Active",         value: stats.active,          color: "#22c55e" },
          { label: "Face exists",    value: stats.withFace,        color: "#22c55e" },
          { label: "No profile",     value: stats.orphans,         color: "#f59e0b",
            title: "Have attendance records but no user profile" },
        ].map(s => (
          <div key={s.label} className="card" style={{ padding: "14px 18px" }} title={s.title}>
            <div style={{ fontSize: 26, fontWeight: 700, color: s.color }}>{s.value}</div>
            <div style={{ fontSize: 11, color: "var(--text2)", marginTop: 2 }}>{s.label}</div>
          </div>
        ))}
      </div>

      {/* Main table */}
      <div className="card">
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 16, alignItems: "center" }}>
          <input
            className="input" placeholder="Search name, roll no, email, phone…"
            style={{ flex: 1, minWidth: 200 }}
            value={search} onChange={e => setSearch(e.target.value)}
          />
          <select className="input" style={{ width: 120 }} value={filterRole} onChange={e => setFilterRole(e.target.value)}>
            <option value="all">All roles</option>
            <option value="student">Student</option>
            <option value="faculty">Faculty</option>
            <option value="admin">Admin</option>
            <option value="unknown">No profile</option>
          </select>
          <select className="input" style={{ width: 130 }} value={filterFace} onChange={e => setFilterFace(e.target.value)}>
            <option value="all">Any face</option>
            <option value="yes">Face exists</option>
            <option value="no">No face</option>
          </select>
          <select className="input" style={{ width: 130 }} value={filterActive} onChange={e => setFilterActive(e.target.value)}>
            <option value="all">All status</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="orphan">No profile</option>
          </select>
          <span style={{ fontSize: 12, color: "var(--text2)", whiteSpace: "nowrap" }}>
            {sorted.length} of {users.length}
          </span>
          <button className="btn btn-ghost" style={{ fontSize: 11, padding: "4px 10px" }} onClick={loadUsers}>
            ↺ Refresh
          </button>
        </div>

        {loading ? (
          <div className="loading">Loading…</div>
        ) : sorted.length === 0 ? (
          <div className="empty-state">
            <span className="empty-state-icon">{users.length === 0 ? "👥" : "🔍"}</span>
            <span>{users.length === 0 ? "No students enrolled yet." : "No records match your filters."}</span>
            {users.length === 0 && <span style={{ fontSize: 12 }}>Go to the Enroll page to add students.</span>}
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th style={{ width: 36 }}>#</th>
                  <SortTh col="name">Name</SortTh>
                  <SortTh col="roll_number">Roll No. / ID</SortTh>
                  <SortTh col="email">Email</SortTh>
                  <SortTh col="phone">Phone</SortTh>
                  <SortTh col="year">Year</SortTh>
                  <SortTh col="role">Role</SortTh>
                  <th>Face</th>
                  <SortTh col="is_active">Status</SortTh>
                  {isAdmin && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {sorted.map((u, idx) => (
                  <tr
                    key={u.name}
                    style={{
                      opacity: u.is_active && !u.is_orphan ? 1 : 0.6,
                      background: selected?.name === u.name
                        ? "var(--bg2)"
                        : u.is_orphan ? "rgba(245,158,11,0.04)" : undefined,
                      cursor: "pointer",
                    }}
                    onClick={() => setSelected(u)}
                  >
                    <td className="mono" style={{ color: "var(--text2)", fontSize: 11 }}>{idx + 1}</td>
                    <td style={{ fontWeight: 600 }}>
                      {u.name}
                      {u.is_orphan && (
                        <span style={{
                          marginLeft: 6, fontSize: 10, color: "#f59e0b",
                          border: "1px solid #f59e0b", borderRadius: 3, padding: "1px 4px",
                        }}>no profile</span>
                      )}
                    </td>
                    <td className="mono">
                      {u.roll_number
                        ? <span title={u.role === "faculty" ? "Faculty ID" : "Roll No."}>{u.roll_number}</span>
                        : "—"}
                    </td>
                    <td style={{ fontSize: 12, color: "var(--text2)" }}>{u.email || "—"}</td>
                    <td className="mono" style={{ fontSize: 12 }}>{u.phone || "—"}</td>
                    <td style={{ fontSize: 12, color: "var(--text2)" }}>
                      {u.year ? <>{u.year}{u.semester ? <><br/><span style={{fontSize:10}}>{u.semester} Sem</span></> : ""}</> : "—"}
                    </td>
                    <td>
                      {u.is_orphan
                        ? <span style={{ fontSize: 11, color: "var(--text2)" }}>—</span>
                        : <span className={`badge ${u.role}`}>{u.role}</span>}
                    </td>
                    <td>
                      {u.has_face
                        ? <span style={{ color: "#22c55e", fontSize: 12, fontWeight: 600 }}>Exists</span>
                        : <span style={{ color: "#f59e0b", fontSize: 12 }}>None</span>}
                    </td>

                    <td>
                      {u.is_orphan
                        ? <span style={{ fontSize: 11, color: "#f59e0b" }}>No profile</span>
                        : u.is_active
                          ? <span className="badge present">Active</span>
                          : <span className="badge absent">Inactive</span>}
                    </td>

                    <td onClick={e => e.stopPropagation()}>
                      {isAdmin ? (
                        <button style={{
                            padding: "3px 10px", fontSize: 11, borderRadius: 6,
                            background: "transparent", cursor: "pointer",
                            border: "1px solid rgba(255,255,255,0.15)",
                            color: "var(--text1)", transition: "all 0.15s",
                          }}
                          onMouseEnter={e => { e.target.style.borderColor="var(--accent)"; e.target.style.color="var(--accent)"; }}
                          onMouseLeave={e => { e.target.style.borderColor="rgba(255,255,255,0.15)"; e.target.style.color="var(--text1)"; }}
                          onClick={() => setSelected(u)}>
                          {u.is_orphan ? "Add profile" : "Manage →"}
                        </button>
                      ) : (
                        <span style={{ fontSize: 11, color: "var(--text2)" }}>View only</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selected && (
        <>
          <div style={{ position: "fixed", inset: 0, zIndex: 800 }} onClick={() => setSelected(null)} />
          <DetailDrawer
            user={selected}
            onToggleActive={handleToggleActive}
            onHardDelete={handleHardDelete}
            onClose={() => setSelected(null)}
            onEdit={u => { setEditUser(u); setSelected(null); }}
            onDeactivate={handleDeactivate}
            isAdmin={isAdmin}
          />
        </>
      )}

      {editUser && (
        <EditModal
          user={editUser}
          onClose={() => setEditUser(null)}
          onDone={handleEditDone}
        />
      )}
    </div>
  );
}