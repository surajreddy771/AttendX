import { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";

const API = "http://localhost:8000";

export default function StudentView() {
  const { user }          = useAuth();
  const [data, setData]   = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch(`${API}/student/my-attendance`, {
      headers: { Authorization: `Bearer ${user.token}` },
    })
      .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(d => { setData(d); setLoading(false); })
      .catch(e => { setError(`Failed to load: ${e.message}`); setLoading(false); });
  }, []);

  const fmtDate = iso => new Date(iso).toLocaleDateString("en-IN", {
    day: "2-digit", month: "short", year: "numeric",
  });
  const fmtTime = iso => new Date(iso).toLocaleTimeString("en-IN", {
    hour: "2-digit", minute: "2-digit",
  });

  const rateColor = r => r < 50 ? "var(--danger)" : r < 75 ? "var(--warn)" : "var(--accent)";

  if (loading) return <div className="loading">Loading your attendance…</div>;
  if (error)   return <div className="error-msg">{error}</div>;
  if (!data)   return null;

  const pct = data.total_days > 0
    ? Math.round((data.present / data.total_days) * 100)
    : 0;

  return (
    <div>
      <div className="page-title">My attendance</div>

      {/* Summary cards */}
      <div className="grid-3" style={{ marginBottom: 24 }}>
        <div className="card">
          <div className="card-title">Attendance rate</div>
          <div className="stat-value" style={{ color: rateColor(data.rate) }}>
            {data.rate}%
          </div>
          <div className="stat-label">{data.present} of {data.total_days} days</div>
        </div>

        <div className="card">
          <div className="card-title">Days present</div>
          <div className="stat-value accent">{data.present}</div>
          <div className="stat-label">sessions attended</div>
        </div>

        <div className="card">
          <div className="card-title">Days absent</div>
          <div className="stat-value" style={{
            color: (data.total_days - data.present) > 0 ? "var(--danger)" : "var(--accent)"
          }}>
            {data.total_days - data.present}
          </div>
          <div className="stat-label">sessions missed</div>
        </div>
      </div>

      {/* Attendance bar */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-title">Overall progress</div>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <div style={{ flex: 1 }}>
            <div className="bar-track" style={{ height: 12, borderRadius: 6 }}>
              <div className="bar-fill" style={{
                width: `${pct}%`,
                background: rateColor(data.rate),
                height: "100%", borderRadius: 6,
              }} />
            </div>
          </div>
          <span style={{
            fontFamily: "var(--font-mono)", fontSize: 14,
            fontWeight: 500, color: rateColor(data.rate), minWidth: 46,
          }}>{pct}%</span>
        </div>
        {data.rate < 75 && (
          <div style={{
            marginTop: 12, padding: "10px 14px",
            background: "rgba(232,64,64,0.1)", border: "1px solid rgba(232,64,64,0.3)",
            borderRadius: "var(--radius)", fontSize: 13, color: "var(--danger)",
          }}>
            ⚠ Your attendance is below 75%. You may receive an SMS alert.
            Please contact your department.
          </div>
        )}
        {data.rate >= 75 && (
          <div style={{
            marginTop: 12, padding: "10px 14px",
            background: "var(--accent-dim)", border: "1px solid var(--accent-mid)",
            borderRadius: "var(--radius)", fontSize: 13, color: "var(--accent)",
          }}>
            ✓ Your attendance is above 75%. Keep it up!
          </div>
        )}
      </div>

      {/* Records table */}
      <div className="card">
        <div className="card-title">Attendance history ({data.records.length} records)</div>
        {data.records.length === 0 ? (
          <div className="empty-state">No attendance records yet.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Date</th><th>Time</th><th>Status</th><th>Confidence</th></tr>
              </thead>
              <tbody>
                {data.records.map((r, i) => (
                  <tr key={i}>
                    <td className="mono">{fmtDate(r.time)}</td>
                    <td className="mono">{fmtTime(r.time)}</td>
                    <td>
                      {r.is_late
                        ? <span className="badge late">Late</span>
                        : <span className="badge present">Present</span>}
                    </td>
                    <td className="mono">
                      {r.confidence != null ? `${r.confidence}%` : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}