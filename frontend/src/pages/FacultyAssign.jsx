import { useEffect, useState } from "react";

const API = "http://localhost:8000";

export default function FacultyAssign() {
  const [faculty, setFaculty]         = useState([]);
  const [students, setStudents]       = useState([]);
  const [selected, setSelected]       = useState(null);   // selected faculty name
  const [assigned, setAssigned]       = useState([]);     // currently assigned student names
  const [saving, setSaving]           = useState(false);
  const [search, setSearch]           = useState("");
  const [msg, setMsg]                 = useState("");
  const [loading, setLoading]         = useState(true);

  useEffect(() => {
    Promise.all([
      fetch(`${API}/faculty/list`).then(r => r.json()),
      fetch(`${API}/users?active_only=true`).then(r => r.json()),
    ]).then(([fac, usr]) => {
      setFaculty(Array.isArray(fac) ? fac : []);
      setStudents(Array.isArray(usr) ? usr.filter(u => u.role === "student") : []);
      setLoading(false);
    }).catch(() => setLoading(false));
  }, []);

  const selectFaculty = (name) => {
    setSelected(name); setMsg(""); setSearch("");
    loadAssigned(name);
  };

  const loadAssigned = async (fname) => {
    try {
      const res = await fetch(`${API}/faculty/assigned-students?faculty_name=${encodeURIComponent(fname)}`);
      const data = await res.json();
      setAssigned(Array.isArray(data) ? data.map(s => s.name || s) : []);
    } catch { setAssigned([]); }
  };

  const toggle = (name) => {
    setAssigned(prev =>
      prev.includes(name) ? prev.filter(n => n !== name) : [...prev, name]
    );
    setMsg("");
  };

  const save = async () => {
    if (!selected) return;
    setSaving(true); setMsg("");
    try {
      const res = await fetch(`${API}/faculty/assign-students`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ faculty_name: selected, student_names: assigned }),
      });
      if (res.ok) {
        setMsg(`✓ Saved — ${assigned.length} students assigned to ${selected}`);
        // Refresh faculty list for updated counts
        const fac = await fetch(`${API}/faculty/list`).then(r => r.json());
        setFaculty(Array.isArray(fac) ? fac : []);
      } else {
        const d = await res.json();
        setMsg(`✗ ${d.detail || "Failed to save"}`);
      }
    } catch { setMsg("✗ Cannot reach server."); }
    setSaving(false);
  };

  const filtered = students.filter(s =>
    !search || s.name.toLowerCase().includes(search.toLowerCase()) ||
    (s.roll_number || "").toLowerCase().includes(search.toLowerCase()) ||
    (s.department || "").toLowerCase().includes(search.toLowerCase())
  );

  const selectedFaculty = faculty.find(f => f.name === selected);

  return (
    <div>
      <div className="page-title">Assign Students to Faculty</div>

      <div style={{ display: "grid", gridTemplateColumns: "280px 1fr", gap: 16 }}>

        {/* ── Faculty list ── */}
        <div className="card" style={{ padding: 0, overflow: "hidden" }}>
          <div style={{ padding: "14px 16px", borderBottom: "1px solid var(--border)", fontWeight: 600, fontSize: 13 }}>
            Faculty ({faculty.length})
          </div>
          {loading ? <div className="loading" style={{ padding: 20 }}>Loading…</div> : (
            <div style={{ overflowY: "auto", maxHeight: 520 }}>
              {faculty.map(f => (
                <div key={f.name}
                  onClick={() => selectFaculty(f.name)}
                  style={{
                    padding: "12px 16px", cursor: "pointer",
                    background: selected === f.name ? "rgba(0,229,160,0.08)" : "transparent",
                    borderLeft: selected === f.name ? "3px solid var(--accent)" : "3px solid transparent",
                    borderBottom: "1px solid var(--border)",
                    transition: "all 0.15s",
                  }}>
                  <div style={{ fontWeight: 600, fontSize: 13, color: selected === f.name ? "var(--accent)" : "var(--text0)", marginBottom: 3 }}>
                    {f.name}
                  </div>
                  <div style={{ fontSize: 11, color: "var(--text2)" }}>
                    {f.department} · {f.course}
                  </div>
                  <div style={{ fontSize: 11, color: "var(--text2)", marginTop: 2 }}>
                    <span style={{ color: "var(--accent)", fontWeight: 600 }}>{f.student_count}</span> students assigned
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* ── Student assignment panel ── */}
        <div className="card">
          {!selected ? (
            <div className="empty-state">
              <span className="empty-state-icon">👈</span>
              <span>Select a faculty member on the left</span>
              <span style={{ fontSize: 12 }}>to manage their student assignments</span>
            </div>
          ) : (
            <>
              {/* Header */}
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 16 }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 2 }}>{selected}</div>
                  <div style={{ fontSize: 12, color: "var(--text2)" }}>
                    {selectedFaculty?.department} · {selectedFaculty?.course}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <span style={{
                    padding: "3px 12px", borderRadius: 20, fontSize: 12, fontWeight: 600,
                    background: "var(--accent-dim)", color: "var(--accent)", border: "1px solid var(--accent-mid)",
                  }}>
                    {assigned.length} selected
                  </span>
                  <button className="btn btn-primary" style={{ padding: "7px 18px", fontSize: 13 }}
                    onClick={save} disabled={saving}>
                    {saving ? "Saving…" : "Save Assignments"}
                  </button>
                </div>
              </div>

              {/* Feedback */}
              {msg && (
                <div style={{
                  padding: "9px 14px", borderRadius: 8, marginBottom: 14, fontSize: 13,
                  background: msg.startsWith("✓") ? "rgba(0,229,160,0.08)" : "rgba(239,68,68,0.08)",
                  border: `1px solid ${msg.startsWith("✓") ? "rgba(0,229,160,0.25)" : "rgba(239,68,68,0.25)"}`,
                  color: msg.startsWith("✓") ? "var(--accent)" : "#f87171",
                }}>{msg}</div>
              )}

              {/* Quick actions */}
              <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
                <button className="btn btn-ghost" style={{ fontSize: 11, padding: "4px 10px" }}
                  onClick={() => setAssigned(students.map(s => s.name))}>
                  Select All
                </button>
                <button className="btn btn-ghost" style={{ fontSize: 11, padding: "4px 10px" }}
                  onClick={() => setAssigned([])}>
                  Clear All
                </button>
                <input
                  className="input" placeholder="Search name, roll no, dept…"
                  style={{ flex: 1, padding: "6px 12px", fontSize: 13 }}
                  value={search} onChange={e => setSearch(e.target.value)}
                />
              </div>

              {/* Student checklist */}
              <div style={{ maxHeight: 420, overflowY: "auto" }}>
                {filtered.length === 0 ? (
                  <div className="empty-state" style={{ padding: "24px 0" }}>No students match</div>
                ) : (
                  filtered.map(s => {
                    const isAssigned = assigned.includes(s.name);
                    return (
                      <div key={s.name}
                        onClick={() => toggle(s.name)}
                        style={{
                          display: "flex", alignItems: "center", gap: 12,
                          padding: "10px 12px", borderRadius: 8, cursor: "pointer",
                          background: isAssigned ? "rgba(0,229,160,0.06)" : "transparent",
                          border: `1px solid ${isAssigned ? "rgba(0,229,160,0.2)" : "transparent"}`,
                          marginBottom: 6, transition: "all 0.15s",
                        }}
                        onMouseEnter={e => { if (!isAssigned) e.currentTarget.style.background = "rgba(255,255,255,0.03)"; }}
                        onMouseLeave={e => { if (!isAssigned) e.currentTarget.style.background = "transparent"; }}>

                        {/* Checkbox */}
                        <div style={{
                          width: 20, height: 20, borderRadius: 5, flexShrink: 0,
                          border: `2px solid ${isAssigned ? "var(--accent)" : "rgba(255,255,255,0.2)"}`,
                          background: isAssigned ? "var(--accent)" : "transparent",
                          display: "flex", alignItems: "center", justifyContent: "center",
                          transition: "all 0.15s",
                        }}>
                          {isAssigned && <span style={{ color: "#000", fontSize: 12, fontWeight: 700, lineHeight: 1 }}>✓</span>}
                        </div>

                        {/* Info */}
                        <div style={{ flex: 1 }}>
                          <div style={{ fontSize: 13, fontWeight: 500, color: "var(--text0)" }}>{s.name}</div>
                          <div style={{ fontSize: 11, color: "var(--text2)", marginTop: 2 }}>
                            {s.roll_number || "—"} · {s.department || "—"} · {s.year || "—"}
                          </div>
                        </div>

                        {isAssigned && (
                          <span className="badge present" style={{ fontSize: 10 }}>Assigned</span>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}