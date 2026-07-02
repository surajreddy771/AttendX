import { useEffect, useState } from "react";

const API = "http://localhost:8000";

export default function Alerts({ currentUser }) {
  const [rates, setRates]         = useState([]);
  const [loading, setLoading]     = useState(true);
  const [fetchError, setFetchError] = useState("");
  const [threshold, setThreshold] = useState(75);
  const [dateFrom, setDateFrom]   = useState("");
  const [dateTo, setDateTo]       = useState("");
  const [sending, setSending]     = useState(false);
  const [result, setResult]       = useState(null);
  const [error, setError]         = useState("");
  const [roleFilter, setRoleFilter] = useState(currentUser?.role === "faculty" ? "student" : "all");

  const loadRates = () => {
    setLoading(true);
    setFetchError("");
    const p = new URLSearchParams();
    if (dateFrom) p.set("date_from", dateFrom);
    if (dateTo)   p.set("date_to",   dateTo);
    if (currentUser?.role === "faculty") p.set("faculty_name", currentUser.name);
    fetch(`${API}/stats/rates?${p}`)
      .then(r => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then(d => {
        setRates(Array.isArray(d) ? d : []);
        setLoading(false);
      })
      .catch(e => {
        setFetchError(`Failed to load: ${e.message}. Is the backend running?`);
        setLoading(false);
      });
  };

  useEffect(() => { loadRates(); }, []);

  // Apply role + threshold filters for display
  const filtered = rates.filter(r =>
    (roleFilter === "all" || r.role === roleFilter)
  );
  const below    = filtered.filter(r => r.rate < threshold);
  const noPhone  = below.filter(r => !r.phone);

  const handleSend = async (dry) => {
    setSending(true); setError(""); setResult(null);
    try {
      const res = await fetch(`${API}/sms/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          threshold,
          date_from: dateFrom || null,
          date_to:   dateTo   || null,
          dry_run:   dry,
          faculty_name: currentUser?.role === "faculty" ? currentUser.name : null,
        }),
      });
      const d = await res.json();
      if (!res.ok) setError(d.detail || "Failed.");
      else setResult({ ...d, dry });
    } catch { setError("Cannot reach API."); }
    setSending(false);
  };

  const rateColor = r =>
    r === null || r === undefined ? "var(--text2)"
    : r < 50  ? "var(--danger)"
    : r < 75  ? "var(--warn)"
    : "var(--accent)";

  return (
    <div>
      <div className="page-title">SMS attendance alerts</div>

      {/* Filters */}
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-title">Filters</div>
        <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "flex-end" }}>
          <div className="field" style={{ marginBottom: 0 }}>
            <label className="input-label">Alert threshold (%)</label>
            <input type="number" className="input" style={{ width: 100 }}
              min={0} max={100} value={threshold}
              onChange={e => setThreshold(Number(e.target.value))} />
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label className="input-label">From date</label>
            <input type="date" className="input" style={{ width: 150 }}
              value={dateFrom} onChange={e => setDateFrom(e.target.value)} />
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label className="input-label">To date</label>
            <input type="date" className="input" style={{ width: 150 }}
              value={dateTo} onChange={e => setDateTo(e.target.value)} />
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label className="input-label">Role</label>
            <select className="input" style={{ width: 120 }}
              value={roleFilter} onChange={e => setRoleFilter(e.target.value)}>
              <option value="all">All</option>
              <option value="student">Student</option>
              <option value="staff">Staff</option>
            </select>
          </div>
          <button className="btn btn-primary" onClick={loadRates}>Apply</button>
        </div>
      </div>

      {/* Stats row */}
      <div className="grid-3" style={{ marginBottom: 16 }}>
        <div className="card">
          <div className="card-title">Total people</div>
          <div className="stat-value">{filtered.length}</div>
          <div className="stat-label">in selected filter</div>
        </div>
        <div className="card">
          <div className="card-title">Below {threshold}%</div>
          <div className="stat-value warn">{below.length}</div>
          <div className="stat-label">will receive SMS</div>
        </div>
        <div className="card">
          <div className="card-title">No phone number</div>
          <div className="stat-value danger">{noPhone.length}</div>
          <div className="stat-label">will be skipped</div>
        </div>
      </div>

      {/* Twilio notice */}
      <div style={{
        background: "rgba(77,166,255,0.07)", border: "1px solid rgba(77,166,255,0.2)",
        borderRadius: "var(--radius)", padding: "12px 16px", marginBottom: 16,
        fontSize: 12, color: "var(--text1)", lineHeight: 1.8,
      }}>
        <strong style={{ color: "var(--blue)" }}>Twilio required for real SMS.</strong>{" "}
        Set env vars before starting backend:
        <br />
        <code style={{ fontFamily: "var(--font-mono)", color: "var(--accent)", fontSize: 11 }}>
          $env:TWILIO_SID="ACxxxx" &nbsp;
          $env:TWILIO_TOKEN="xxxx" &nbsp;
          $env:TWILIO_FROM="+1xxxxxxxxxx"
        </code>
        <br />
        Then: <code style={{ fontFamily: "var(--font-mono)", color: "var(--accent)" }}>pip install twilio</code>
        {" — "}Use <strong>Preview</strong> to test without sending.
      </div>

      {fetchError && <div className="error-msg">{fetchError}</div>}
      {error      && <div className="error-msg">{error}</div>}

      {result && (
        <div className="success-msg" style={{ marginBottom: 16 }}>
          {result.dry
            ? `Preview: ${result.total} student(s) would receive SMS.${noPhone.length > 0 ? ` ${noPhone.length} skipped (no phone).` : ""}`
            : `Sent: ${result.total_sent} | Failed: ${result.failed?.length ?? 0} | Skipped: ${result.skipped?.length ?? 0}`}
        </div>
      )}

      {/* Action buttons */}
      <div style={{ display: "flex", gap: 10, marginBottom: 20 }}>
        <button className="btn btn-ghost"
          disabled={sending || below.length === 0}
          onClick={() => handleSend(true)}>
          Preview ({below.length} students)
        </button>
        <button className="btn btn-primary"
          disabled={sending || below.length === 0}
          onClick={() => handleSend(false)}>
          {sending ? "Sending…" : `Send SMS to ${below.length} student(s)`}
        </button>
      </div>

      {/* Rates table */}
      <div className="card">
        <div className="card-title">
          Attendance rates — {filtered.length} people
          {rates.length > 0 && filtered.length < rates.length &&
            <span style={{ color: "var(--text2)", marginLeft: 8 }}>
              ({rates.length - filtered.length} hidden by filter)
            </span>}
        </div>

        {loading ? (
          <div className="loading">Loading…</div>
        ) : fetchError ? (
          <div className="empty-state">Could not load data — check backend</div>
        ) : filtered.length === 0 ? (
          <div className="empty-state">
            {rates.length === 0
              ? "No attendance records yet. Start the Live Feed to mark attendance."
              : "No people match the current filter."}
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Role</th>
                  <th>Phone</th>
                  <th>Present</th>
                  <th>Total days</th>
                  <th>Rate</th>
                  <th>Alert</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(r => (
                  <tr key={r.name}>
                    <td className="name">{r.name}</td>
                    <td><span className={`badge ${r.role}`}>{r.role}</span></td>
                    <td className="mono">
                      {r.phone || <span style={{ color: "var(--text2)" }}>—</span>}
                    </td>
                    <td className="mono">{r.present}</td>
                    <td className="mono">{r.total_days}</td>
                    <td>
                      <span style={{
                        fontFamily: "var(--font-mono)", fontSize: 13,
                        fontWeight: 500, color: rateColor(r.rate),
                      }}>
                        {r.total_days === 0 ? "N/A" : `${r.rate}%`}
                      </span>
                    </td>
                    <td>
                      {r.rate < threshold
                        ? <span className="badge late">Alert</span>
                        : <span className="badge present">OK</span>}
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