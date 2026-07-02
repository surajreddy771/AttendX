import { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";

const API = "http://localhost:8000";

export default function StudentProfile({ currentUser }) {
  const { user, authFetch }   = useAuth();
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState("");

  useEffect(() => {
    authFetch(`${API}/student/profile`)
      .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(d => { setProfile(d); setLoading(false); })
      .catch(e => { setError(`Failed to load profile: ${e.message}`); setLoading(false); });
  }, []);

  if (loading) return <div className="loading">Loading profile…</div>;
  if (error)   return <div className="error-msg">{error}</div>;
  if (!profile) return null;

  const Field = ({ label, value }) => (
    <div style={{
      padding: "14px 0",
      borderBottom: "1px solid var(--border)",
      display: "flex", justifyContent: "space-between", alignItems: "center",
    }}>
      <span style={{ fontSize: 12, color: "var(--text2)", fontWeight: 500 }}>{label}</span>
      <span style={{ fontSize: 13, color: "var(--text0)", fontWeight: 500 }}>
        {value || <span style={{ color: "var(--text2)", fontStyle: "italic" }}>Not set</span>}
      </span>
    </div>
  );

  // Avatar initials
  const initials = profile.name.split(" ").map(w => w[0]).join("").slice(0, 2).toUpperCase();

  return (
    <div style={{ maxWidth: 520, margin: "0 auto" }}>
      <div className="page-title">My Profile</div>

      <div className="card" style={{ marginBottom: 16 }}>
        {/* Avatar */}
        <div style={{ display: "flex", alignItems: "center", gap: 20, marginBottom: 24 }}>
          <div style={{
            width: 72, height: 72, borderRadius: "50%",
            background: "var(--accent)", display: "flex",
            alignItems: "center", justifyContent: "center",
            fontSize: 26, fontWeight: 700, color: "#000",
            flexShrink: 0,
          }}>
            {initials}
          </div>
          <div>
            <div style={{ fontSize: 20, fontWeight: 700, color: "var(--text0)" }}>{profile.name}</div>
            <div style={{ fontSize: 12, color: "var(--text2)", marginTop: 4 }}>
              {profile.course || "Student"}
            </div>
            {profile.department && (
              <div style={{ fontSize: 12, color: "var(--text2)" }}>{profile.department}</div>
            )}
          </div>
        </div>

        <Field label="Roll Number"  value={profile.roll_number} />
        <Field label="Email"        value={profile.email} />
        <Field label="Phone"        value={profile.phone} />
        <Field label="Department"   value={profile.department} />
        <Field label="Year"         value={profile.year} />
        <Field label="Semester"     value={profile.semester ? profile.semester + " Semester" : null} />
      </div>

      <p style={{ fontSize: 11, color: "var(--text2)", textAlign: "center" }}>
        To update your details, contact your administrator.
      </p>
    </div>
  );
}