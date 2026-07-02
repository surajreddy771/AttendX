import { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import getSubjects from "./subjects.js";

const API    = "http://localhost:8000";
const TARGET = 75;

export default function StudentHome({ currentUser }) {
  const { user, authFetch } = useAuth();
  const [data,    setData]    = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      authFetch(`${API}/student/my-attendance`).then(r => r.json()).catch(() => null),
      authFetch(`${API}/student/profile`).then(r => r.json()).catch(() => null),
    ]).then(([att, prof]) => {
      setData(att);
      setProfile(prof);
      setLoading(false);
    });
  }, []);

  // ── Raw data ───────────────────────────────────────────────────────────────
  const allRecords     = data?.records || [];
  const totalDays      = data?.total_days || 1;
  const uniqueDaysPresent = new Set(allRecords.map(r => r.date)).size;

  // ── Subject map from real records ─────────────────────────────────────────
  const subjectDefs = getSubjects(profile?.year, profile?.department);

  const subjectMap = {};
  allRecords.forEach(r => {
    if (!r.subject) return; // skip null/general records for subject map
    if (!subjectMap[r.subject]) subjectMap[r.subject] = { attended: 0, lates: 0 };
    subjectMap[r.subject].attended += 1;
    if (r.is_late) subjectMap[r.subject].lates += 1;
  });

  // True only if at least one defined subject has real tagged data
  const hasSubjectData = subjectDefs.some(s => subjectMap[s.name]?.attended > 0);

  // Build subjects array — fall back to uniqueDaysPresent when no subject tags
  const subjects = subjectDefs.map(s => {
    const real = subjectMap[s.name];
    if (real) {
      const attended = real.attended;
      const total    = Math.max(attended + Math.round(attended * 0.2), s.total || 40);
      return { ...s, attended, total };
    }
    // No subject-tagged record — use unique days present as best estimate
    const attended = hasSubjectData ? 0 : uniqueDaysPresent;
    const total    = Math.max(attended + Math.round(attended * 0.2), s.total || 40);
    return { ...s, attended, total };
  });

  // ── Overall stats ─────────────────────────────────────────────────────────
  const totalAttended = subjects.reduce((s, x) => s + x.attended, 0);
  const totalClasses  = subjects.reduce((s, x) => s + x.total, 0);
  const overallPct    = totalDays > 0
    ? Math.min(100, Math.round((uniqueDaysPresent / totalDays) * 100))
    : 0;
  const totalAbsent   = Math.max(0, totalDays - uniqueDaysPresent);

  const rateColor = p => p >= TARGET ? "#22c55e" : "#ef4444";

  // ── Alerts ────────────────────────────────────────────────────────────────
  const subjectsWithPct = subjects.map(s => ({
    ...s, pct: s.total > 0 ? Math.round((s.attended / s.total) * 100) : 0,
  }));

  const alerts = hasSubjectData
    ? subjectsWithPct.filter(s => s.pct < TARGET && s.total > 0)
    : (overallPct < TARGET ? [{ name: "Overall Attendance", pct: overallPct }] : []);

  // ── Calendar data from real records ───────────────────────────────────────
  const calMap = {};
  allRecords.forEach(r => {
    if (!calMap[r.date] || r.is_late) calMap[r.date] = r.is_late ? "late" : "present";
  });

  const today     = new Date();
  const monthKey  = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
  const daysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  const firstDay   = new Date(today.getFullYear(), today.getMonth(), 1).getDay();

  return (
    <div>
      <div className="page-title">
        Welcome, {(profile?.name || user?.name || "").split(" ")[0]} 👋
        {profile?.year && (
          <span style={{ fontSize: 13, color: "var(--text2)", marginLeft: 10, fontWeight: 400 }}>
            · {profile.year}
          </span>
        )}
      </div>

      {loading ? <div className="loading">Loading…</div> : (
        <>
          {/* ── Stat cards ── */}
          <div className="grid-4" style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 14, marginBottom: 16 }}>
            {[
              { label: "Overall Attendance", value: `${overallPct}%`,      sub: `Target: ${TARGET}%`,         color: rateColor(overallPct) },
              { label: "Days Present",       value: uniqueDaysPresent,       sub: `of ${totalDays} school days`, color: "var(--text0)" },
              { label: "Attended",           value: totalAttended,            sub: hasSubjectData ? "Subject sessions" : "Sessions", color: "#22c55e" },
              { label: "Days Absent",        value: totalAbsent,              sub: "school days",                 color: "#ef4444" },
            ].map(c => (
              <div key={c.label} className="card">
                <div className="card-title">{c.label}</div>
                <div className="stat-value" style={{ color: c.color }}>{c.value}</div>
                <div className="stat-label">{c.sub}</div>
              </div>
            ))}
          </div>

          <div className="grid-2">
            {/* ── Attendance Progress ── */}
            <div className="card">
              <div className="card-title">Attendance Progress</div>
              {subjects.length === 0 ? (
                <div className="empty-state">
                  <span className="empty-state-icon">📚</span>
                  <span>No subjects found.</span>
                  {!profile?.year && <span style={{ fontSize: 12, color: "#f59e0b" }}>Ask admin to set your Year & Department.</span>}
                </div>
              ) : subjectsWithPct.map(s => (
                <div key={s.name} style={{ marginBottom: 16 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                    <span style={{ fontSize: 13, fontWeight: 500, color: "var(--text0)" }}>{s.name}</span>
                    <span style={{ fontSize: 13, fontWeight: 700, color: rateColor(s.pct) }}>{s.pct}%</span>
                  </div>
                  <div style={{ height: 7, background: "var(--bg3)", borderRadius: 4, overflow: "hidden" }}>
                    <div style={{ width: `${s.pct}%`, height: "100%", borderRadius: 4, background: rateColor(s.pct), transition: "width 0.5s ease" }} />
                  </div>
                  <div style={{ fontSize: 11, color: "var(--text2)", marginTop: 4 }}>
                    {s.attended}/{s.total} classes
                  </div>
                </div>
              ))}
            </div>

            {/* ── Recent Alerts ── */}
            <div className="card">
              <div className="card-title">Recent Alerts</div>
              {alerts.length === 0 ? (
                <div style={{ padding: "14px 18px", borderRadius: 10, background: "rgba(0,229,160,0.08)", border: "1px solid rgba(0,229,160,0.25)", color: "var(--accent)", fontSize: 13, fontWeight: 500 }}>
                  ✓ All subjects above {TARGET}% — no alerts
                </div>
              ) : alerts.map(a => (
                <div key={a.name} style={{ padding: "12px 16px", marginBottom: 10, borderRadius: 10, background: "rgba(239,68,68,0.07)", border: "1px solid rgba(239,68,68,0.25)" }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: "#ff6b6b" }}>
                    ⚠ {a.name} attendance critical — {a.pct}%
                  </div>
                  <div style={{ fontSize: 11, color: "var(--text2)", marginTop: 4 }}>
                    Alert sent via email &amp; SMS · Just now
                  </div>
                </div>
              ))}
              <div style={{ fontSize: 12, color: "var(--text2)", marginTop: 8 }}>
                Alerts sent automatically when attendance falls below {TARGET}%.
              </div>
            </div>
          </div>

          {/* ── Attendance Calendar ── */}
          <div className="card" style={{ marginTop: 16 }}>
            <div className="card-title">Attendance Calendar</div>
            <div style={{ display: "flex", gap: 18, marginBottom: 14, fontSize: 12 }}>
              {[["#22c55e","Present"],["#f59e0b","Late"],["#ef4444","Absent"]].map(([c,l]) => (
                <div key={l} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <div style={{ width: 12, height: 12, borderRadius: 3, background: c }} />
                  <span style={{ color: "var(--text1)" }}>{l}</span>
                </div>
              ))}
            </div>
            <div style={{ fontSize: 12, color: "var(--text2)", fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: 10 }}>
              {today.toLocaleString("en-IN", { month: "long", year: "numeric" }).toUpperCase()}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: 4 }}>
              {["Su","Mo","Tu","We","Th","Fr","Sa"].map(d => (
                <div key={d} style={{ textAlign: "center", fontSize: 10, color: "var(--text2)", paddingBottom: 4, fontWeight: 600 }}>{d}</div>
              ))}
              {Array.from({ length: firstDay }).map((_, i) => <div key={`e${i}`} />)}
              {Array.from({ length: daysInMonth }).map((_, i) => {
                const d    = i + 1;
                const key  = `${monthKey}-${String(d).padStart(2, "0")}`;
                const st   = calMap[key];
                const isToday = d === today.getDate();
                const bg   = st === "present" ? "#22c55e" : st === "late" ? "#f59e0b" : st === "absent" ? "#ef4444" : "transparent";
                return (
                  <div key={d} style={{
                    textAlign: "center", padding: "5px 0", borderRadius: 6, fontSize: 12,
                    background: isToday ? (bg || "var(--accent-dim)") : bg,
                    border: isToday ? "2px solid var(--accent)" : "2px solid transparent",
                    color: st ? "#fff" : isToday ? "var(--accent)" : "var(--text1)",
                    fontWeight: isToday ? 700 : 400,
                  }}>
                    {d}
                    {isToday && <div style={{ fontSize: 8, lineHeight: 1 }}>Tue</div>}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}