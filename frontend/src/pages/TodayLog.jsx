import { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import getSubjects, { getCurrentSemester } from "./subjects.js";

const API = "http://localhost:8000";

// Two subjects per day, rotating by weekday (matches seed_demo.py logic)
const SLOT_TIMES = ["9:00 AM", "10:00 AM", "11:00 AM", "12:00 PM", "2:00 PM"];

function nowMins() {
  const n = new Date();
  return n.getHours() * 60 + n.getMinutes();
}
function slotMins(t) {
  const [h, rest] = t.split(":");
  const pm = rest.includes("PM");
  let hr = parseInt(h);
  if (pm && hr !== 12) hr += 12;
  if (!pm && hr === 12) hr = 0;
  return hr * 60 + parseInt(rest);
}

export default function TodayLog() {
  const { authFetch } = useAuth();
  const [profile, setProfile] = useState(null);
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);

  const today    = new Date().toISOString().slice(0, 10);
  const todayFmt = new Date().toLocaleDateString("en-IN", {
    weekday: "long", day: "numeric", month: "long", year: "numeric",
  });
  const dayOfWeek = new Date().getDay(); // 0=Sun … 6=Sat

  useEffect(() => {
    Promise.all([
      authFetch(`${API}/student/profile`).then(r => r.json()).catch(() => null),
      authFetch(`${API}/student/my-attendance`).then(r => r.json()).catch(() => null),
    ]).then(([prof, att]) => {
      setProfile(prof);
      setRecords(Array.isArray(att?.records) ? att.records.filter(r => r.date === today) : []);
      setLoading(false);
    });
  }, []);

  // Build today's schedule
  const allSubjects = getSubjects(profile?.year, profile?.department);
  const semester    = getCurrentSemester(profile?.year);

  // Two subjects per day based on day-of-week rotation (mirrors seed_demo.py)
  const weekday = dayOfWeek === 0 ? 4 : dayOfWeek - 1; // 0=Mon … 4=Fri
  const todaySubjects = allSubjects.length >= 2
    ? [allSubjects[weekday % allSubjects.length],
       allSubjects[(weekday + 2) % allSubjects.length]]
    : allSubjects.slice(0, 2);

  const schedule = todaySubjects.map((s, i) => ({
    ...s,
    time: SLOT_TIMES[i] || SLOT_TIMES[0],
  }));

  // Check which subjects are marked present in real records
  const markedSubjects = new Set(records.map(r => r.subject).filter(Boolean));
  const hasAnyPresent  = records.length > 0;

  const nm = nowMins();

  // Build a map of mark times for quick lookup
  const markTimes = records.map(r => ({
    subject: r.subject,
    mins: (() => {
      const d = new Date(r.time);
      return d.getHours() * 60 + d.getMinutes();
    })(),
  }));

  const statusFor = (slot) => {
    const sm = slotMins(slot.time);
    // Subject-tagged record matches this slot exactly → present
    if (markedSubjects.has(slot.name)) return "present";
    // Check if any mark falls within ±90 mins of this slot (covers the class window)
    const withinWindow = markTimes.some(m => Math.abs(m.mins - sm) <= 10);
    if (!markedSubjects.size && withinWindow) return "present";
    if (nm < sm)      return "upcoming";
    if (nm < sm + 60) return "ongoing";
    return "absent";
  };

  const STATUS = {
    present:  { bg: "rgba(0,229,160,0.10)",  border: "rgba(0,229,160,0.35)",  color: "#00e5a0", label: "Present",  icon: "✓" },
    absent:   { bg: "rgba(239,68,68,0.10)",  border: "rgba(239,68,68,0.35)",  color: "#ff6b6b", label: "Absent",   icon: "✗" },
    upcoming: { bg: "rgba(77,166,255,0.08)", border: "rgba(77,166,255,0.25)", color: "#4da6ff", label: "Upcoming", icon: "○" },
    ongoing:  { bg: "rgba(245,158,11,0.10)", border: "rgba(245,158,11,0.35)", color: "#f59e0b", label: "Ongoing",  icon: "●" },
  };

  const presentCount  = schedule.filter(s => statusFor(s) === "present").length;
  const absentCount   = schedule.filter(s => statusFor(s) === "absent").length;

  return (
    <div style={{ maxWidth: 600, margin: "0 auto" }}>
      <div className="page-title">Today's Schedule</div>

      {/* Date + profile header */}
      <div className="card" style={{ marginBottom: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
          <div>
            <div style={{ fontSize: 15, fontWeight: 600, color: "var(--text0)", marginBottom: 4 }}>{todayFmt}</div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {profile?.year && (
                <span style={{ padding: "2px 10px", borderRadius: 20, fontSize: 11, fontWeight: 600, background: "var(--accent-dim)", color: "var(--accent)", border: "1px solid var(--accent-mid)" }}>
                  {profile.year}
                </span>
              )}
              {semester && (
                <span style={{ padding: "2px 10px", borderRadius: 20, fontSize: 11, background: "rgba(77,166,255,0.1)", color: "#4da6ff", border: "1px solid rgba(77,166,255,0.3)" }}>
                  {semester} Semester
                </span>
              )}
              {profile?.department && (
                <span style={{ padding: "2px 10px", borderRadius: 20, fontSize: 11, background: "rgba(255,255,255,0.06)", color: "var(--text2)", border: "1px solid var(--border)" }}>
                  {profile.department}
                </span>
              )}
            </div>
          </div>
          {!loading && schedule.length > 0 && (
            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: 22, fontWeight: 700, color: presentCount === schedule.length ? "#00e5a0" : "var(--text0)" }}>
                {presentCount}/{schedule.length}
              </div>
              <div style={{ fontSize: 11, color: "var(--text2)" }}>classes today</div>
            </div>
          )}
        </div>
      </div>

      {/* Schedule */}
      <div className="card">
        {loading ? (
          <div className="loading">Loading…</div>
        ) : schedule.length === 0 ? (
          <div className="empty-state">
            <span className="empty-state-icon">📅</span>
            <span>{dayOfWeek === 0 || dayOfWeek === 6 ? "No classes on weekends 🎉" : "No subjects found for your profile."}</span>
            {!profile?.year && (
              <span style={{ fontSize: 12, color: "#f59e0b" }}>⚠ Ask admin to set your Year and Department.</span>
            )}
          </div>
        ) : (
          <>
            {schedule.map((slot, i) => {
              const status = statusFor(slot);
              const st     = STATUS[status];
              const sm     = slotMins(slot.time);
              const isNow  = nm >= sm && nm < sm + 60;

              return (
                <div key={`${slot.name}-${i}`} style={{
                  display: "flex", alignItems: "center", gap: 16,
                  padding: "16px 0",
                  borderBottom: i < schedule.length - 1 ? "1px solid var(--border)" : "none",
                  opacity: status === "absent" ? 0.75 : 1,
                }}>
                  {/* Time column */}
                  <div style={{ minWidth: 70, textAlign: "right" }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: isNow ? "#f59e0b" : "var(--text2)", fontFamily: "var(--font-mono)" }}>
                      {slot.time}
                    </div>
                    {isNow && (
                      <div style={{ fontSize: 10, color: "#f59e0b", marginTop: 2 }}>Now</div>
                    )}
                  </div>

                  {/* Vertical line */}
                  <div style={{
                    width: 3, alignSelf: "stretch", minHeight: 36, borderRadius: 2,
                    background: st.border, flexShrink: 0,
                  }} />

                  {/* Subject info */}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 600, color: "var(--text0)", marginBottom: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {slot.name}
                    </div>
                    {slot.code && slot.code !== "—" && (
                      <div style={{ fontSize: 11, color: "var(--text2)", fontFamily: "var(--font-mono)" }}>{slot.code}</div>
                    )}
                  </div>

                  {/* Status badge */}
                  <span style={{
                    padding: "4px 14px", borderRadius: 20, fontSize: 12, fontWeight: 600,
                    background: st.bg, border: `1px solid ${st.border}`, color: st.color,
                    whiteSpace: "nowrap", flexShrink: 0,
                  }}>
                    {st.icon} {st.label}
                  </span>
                </div>
              );
            })}

            {/* Summary row */}
            <div style={{ marginTop: 16, paddingTop: 14, borderTop: "1px solid var(--border)", display: "flex", gap: 20 }}>
              {[
                { label: "Present", value: presentCount, color: "#00e5a0" },
                { label: "Absent",  value: absentCount,  color: "#ff6b6b" },
                { label: "Upcoming/Ongoing", value: schedule.length - presentCount - absentCount, color: "#4da6ff" },
              ].map(c => (
                <div key={c.label}>
                  <div style={{ fontSize: 18, fontWeight: 700, color: c.color }}>{c.value}</div>
                  <div style={{ fontSize: 11, color: "var(--text2)" }}>{c.label}</div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Recent attendance records today */}
      {!loading && records.length > 0 && (
        <div className="card" style={{ marginTop: 14 }}>
          <div className="card-title">Marked today</div>
          {records.map((r, i) => (
            <div key={i} style={{
              display: "flex", justifyContent: "space-between", alignItems: "center",
              padding: "8px 0", borderBottom: i < records.length - 1 ? "1px solid var(--border)" : "none",
              fontSize: 13,
            }}>
              <div>
                <span style={{ color: "var(--text0)", fontWeight: 500 }}>
                  {r.subject || "General"}
                </span>
                {r.is_late && (
                  <span className="badge late" style={{ marginLeft: 8, fontSize: 10 }}>Late</span>
                )}
              </div>
              <span style={{ color: "var(--text2)", fontFamily: "var(--font-mono)", fontSize: 12 }}>
                {new Date(r.time).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}