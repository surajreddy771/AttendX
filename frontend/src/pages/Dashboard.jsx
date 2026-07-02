import { useEffect, useState } from "react";

const API = "http://localhost:8000";
function fmt(n) { return n ?? "—"; }

export default function Dashboard({ currentUser }) {
  const [stats,   setStats]   = useState(null);
  const [summary, setSummary] = useState(null);
  const [prev,    setPrev]    = useState(null);
  const [loading, setLoading] = useState(true);
  const [tick,    setTick]    = useState(0);

  const today     = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);

  useEffect(() => {
    const id = setInterval(() => setTick(t => t + 1), 15000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    setLoading(true);
    // Faculty sees only their assigned students
    const fq = currentUser?.role === "faculty"
      ? `?faculty_name=${encodeURIComponent(currentUser.name)}`
      : "";

    Promise.all([
      fetch(`${API}/stats/overview${fq}`).then(r => r.json()).catch(() => null),
      fetch(`${API}/attendance/summary/${today}${fq}`).then(r => r.json()).catch(() => null),
      fetch(`${API}/attendance/summary/${yesterday}${fq}`).then(r => r.json()).catch(() => null),
    ]).then(([s, sum, p]) => {
      setStats(s); setSummary(sum); setPrev(p); setLoading(false);
    });
  }, [tick]);

  const maxCount = stats?.daily_counts
    ? Math.max(...stats.daily_counts.map(d => d.count), 1)
    : 1;

  const todayPct = stats?.total_enrolled
    ? Math.round((stats.today_present / stats.total_enrolled) * 100) : 0;
  const prevPresent = prev?.total_present ?? prev?.late_count ?? null;
  const prevPct = prevPresent != null && stats?.total_enrolled
    ? Math.round((prevPresent / stats.total_enrolled) * 100) : null;
  const trend = prevPct != null ? todayPct - prevPct : null;

  const TrendBadge = ({ val, suffix = "% vs yesterday" }) => {
    if (val == null) return null;
    const up = val >= 0;
    return (
      <span style={{
        marginLeft: 8, fontSize: 11, fontWeight: 700,
        color: up ? "#00e5a0" : "#ff6b6b",
      }}>
        {up ? "↑" : "↓"} {up ? "+" : ""}{val}{suffix}
      </span>
    );
  };

  return (
    <div>
      <div className="page-title">
        <span className="live-dot" />
        Live overview — {today}
      </div>

      {loading && <div className="loading">Loading…</div>}

      {!loading && (
        <>
          {/* ── Stat cards ── */}
          <div className="grid-3">
            {[
              {
                title: "Present today",
                value: fmt(stats?.today_present),
                sub: `of ${fmt(stats?.total_enrolled)} enrolled`,
                color: "var(--accent)",
                extra: <TrendBadge val={trend} />,
              },
              {
                title: "Late arrivals",
                value: fmt(summary?.late_count),
                sub: "marked late today",
                color: (summary?.late_count ?? 0) > 0 ? "var(--warn)" : "var(--text0)",
              },
              {
                title: "7-day avg rate",
                value: `${fmt(stats?.avg_weekly_rate)}%`,
                sub: "attendance rate",
                color: "var(--text0)",
              },
            ].map(c => (
              <div key={c.title} className="card">
                <div className="card-title">{c.title}</div>
                <div className="stat-value" style={{ color: c.color }}>{c.value}</div>
                <div className="stat-label">{c.sub}{c.extra}</div>
              </div>
            ))}
          </div>

          <div className="grid-2">
            {/* ── Bar chart ── */}
            <div className="card">
              <div className="card-title">Daily attendance — last 7 days</div>
              {stats?.daily_counts?.length ? (() => {
                const yLabels = [0, Math.round(maxCount / 2), maxCount];
                return (
                  <div>
                    {/* Y-axis labels */}
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6, paddingLeft: 52 }}>
                      {yLabels.map(v => (
                        <span key={v} style={{ fontSize: 10, color: "var(--text2)", fontFamily: "var(--font-mono)" }}>{v}</span>
                      ))}
                    </div>

                    {/* Bars */}
                    {stats.daily_counts.map(d => {
                      const pct = (d.count / maxCount) * 100;
                      const isToday = d.date === today;
                      return (
                        <div key={d.date} className="bar-row">
                          <span className="bar-date">{d.date.slice(5)}</span>
                          <div className="bar-track" style={{ position: "relative" }}>
                            {/* Grid lines */}
                            {[25, 50, 75].map(g => (
                              <div key={g} style={{
                                position: "absolute", left: `${g}%`, top: 0, bottom: 0,
                                width: 1, background: "rgba(255,255,255,0.05)",
                              }} />
                            ))}
                            <div className="bar-fill" style={{
                              width: `${pct}%`,
                              background: isToday ? "var(--accent)" : "rgba(0,229,160,0.45)",
                              boxShadow: isToday ? "0 0 8px rgba(0,229,160,0.5)" : "none",
                            }} />
                          </div>
                          <span className="bar-count">{d.count}</span>
                        </div>
                      );
                    })}
                  </div>
                );
              })() : (
                <div className="empty-state">
                  <span className="empty-state-icon">📊</span>
                  No attendance data yet
                </div>
              )}
            </div>

            {/* ── Absent list ── */}
            <div className="card">
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
                <div className="card-title" style={{ margin: 0 }}>Absent today</div>
                {(summary?.absent_names?.length ?? 0) > 0 && (
                  <span style={{
                    padding: "2px 10px", borderRadius: 20, fontSize: 12, fontWeight: 700,
                    background: "rgba(220,38,38,0.2)",
                    color: "#ff4444",
                    border: "1px solid rgba(255,68,68,0.6)",
                  }}>
                    {summary.absent_names.length}
                  </span>
                )}
              </div>

              {summary?.absent_names?.length ? (
                <div className="table-wrap">
                  <table>
                    <tbody>
                      {summary.absent_names.map(name => (
                        <tr key={name}>
                          <td style={{ fontWeight: 500, color: "var(--text0)" }}>{name}</td>
                          <td>
                            <span style={{
                              padding: "3px 12px", borderRadius: 20, fontSize: 11, fontWeight: 700,
                              background: "rgba(220,38,38,0.18)",
                              color: "#ff4444",
                              border: "1px solid rgba(255,68,68,0.6)",
                              whiteSpace: "nowrap",
                            }}>
                              Absent
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="empty-state">
                  <span className="empty-state-icon">{stats?.today_present > 0 ? "✅" : "📋"}</span>
                  <span>{stats?.today_present > 0 ? "Everyone is present!" : "No data yet for today"}</span>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}