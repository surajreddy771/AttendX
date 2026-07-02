import { useState, useEffect } from "react";
import { AuthProvider, useAuth } from "./context/AuthContext";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import Attendance from "./pages/Attendance";
import Enroll from "./pages/Enroll";
import Alerts from "./pages/Alerts";
import LiveFeed from "./pages/LiveFeed";
import StudentDetails from "./pages/StudentDetails";
import FacultyAssign from "./pages/FacultyAssign";
import StudentHome from "./pages/StudentHome";
import StudentProfile from "./pages/StudentProfile";
import TakeAttendance from "./pages/TakeAttendance";
import TodayLog from "./pages/TodayLog";
import SubjectAttendance from "./pages/SubjectAttendance";
import "./index.css";

// ── Nav per role ──────────────────────────────────────────────────────────────
const ROLE_NAV = {
  admin: [
    { id: "dashboard",       label: "Overview" },
    { id: "attendance",      label: "Attendance" },
    { id: "enroll",          label: "Enroll" },
    { id: "student-details", label: "Student Details" },
    { id: "faculty-assign",  label: "Assign Faculty" },
  ],
  faculty: [
    { id: "dashboard",        label: "Overview" },
    { id: "attendance",       label: "Attendance" },
    { id: "take-attendance",  label: "Take Attendance" },
    { id: "student-details",  label: "Student Details" },
    { id: "alerts",           label: "SMS Alerts" },
  ],
  student: [
    { id: "home",             label: "Home" },
    { id: "today-log",        label: "Today's Log" },
    { id: "subject-wise",     label: "Subject-wise" },
    { id: "profile",          label: "My Profile" },
  ],
};

const ROLE_COLOR = {
  admin:   "#f59e0b",
  faculty: "#4da6ff",
  student: "#00e5a0",
};

function AppInner() {
  const { user, logout, ready }     = useAuth();
  const [page, setPage]             = useState(null);
  const [online, setOnline]         = useState(false);
  const [recRunning, setRecRunning] = useState(false);

  useEffect(() => {
    if (user) {
      const nav = ROLE_NAV[user.role] || ROLE_NAV.student;
      setPage(nav[0].id);
    }
  }, [user?.role]);

  useEffect(() => {
    if (!user) return;
    const check = () => {
      fetch("http://localhost:8000/health").then(() => setOnline(true)).catch(() => setOnline(false));
      fetch("http://localhost:8000/face/stream/status")
        .then(r => r.json()).then(d => setRecRunning(d.active)).catch(() => {});
    };
    check();
    const id = setInterval(check, 8000);
    return () => clearInterval(id);
  }, [user]);

  if (!ready) return null;
  if (!user)  return <Login />;

  const nav         = ROLE_NAV[user.role] || ROLE_NAV.student;
  const roleColor   = ROLE_COLOR[user.role] || "#aaa";
  const currentPage = page || nav[0].id;

  return (
    <div className="app">
      <header className="header" style={{ display: "flex", alignItems: "center", gap: 0, padding: "0 16px" }}>
        {/* Icon only — top left */}
        <img src="/favicon.png" alt="AttendX"
          style={{ height: 38, objectFit: "contain", marginRight: 16, flexShrink: 0 }} />

        <nav className="header-nav" style={{ flex: 1 }}>
          {nav.map(n => (
            <button key={n.id}
              className={`nav-btn${currentPage === n.id ? " active" : ""}`}
              onClick={() => setPage(n.id)}>
              {n.label}
            </button>
          ))}
        </nav>

        <div className="header-status">
          {recRunning && (
            <><span className="live-dot" />
            <span className="status-label" style={{ color: "var(--accent)" }}>REC</span>
            <span style={{ margin: "0 10px", color: "var(--border-hi)" }}>|</span></>
          )}

          <div style={{
            display: "flex", alignItems: "center", gap: 7,
            background: "var(--bg2)", border: "1px solid var(--border)",
            borderRadius: "var(--radius)", padding: "4px 10px",
          }}>
            <span style={{ width: 7, height: 7, borderRadius: "50%", background: roleColor, flexShrink: 0 }} />
            <span style={{ fontSize: 12, color: "var(--text0)", fontWeight: 500 }}>{user.name}</span>
            <span style={{ fontSize: 10, color: roleColor, fontFamily: "var(--font-mono)", letterSpacing: "0.05em" }}>
              {user.role}
            </span>
          </div>

          <span style={{ margin: "0 6px", color: "var(--border-hi)" }}>|</span>
          <button className="btn btn-ghost" style={{ padding: "4px 10px", fontSize: 11 }} onClick={logout}>
            Sign out
          </button>
          <span style={{ margin: "0 6px", color: "var(--border-hi)" }}>|</span>
          <span className={`status-dot ${online ? "online" : "offline"}`} />
          <span className="status-label">{online ? "Online" : "Offline"}</span>
        </div>
      </header>

      <main className="main">
        {/* Admin pages */}
        {currentPage === "dashboard"       && <Dashboard currentUser={user} />}
        {currentPage === "attendance"      && <Attendance currentUser={user} />}
        {currentPage === "enroll"          && <Enroll currentUser={user} setRecRunning={setRecRunning} recRunning={recRunning} />}
        {currentPage === "student-details" && <StudentDetails currentUser={user} />}
        {currentPage === "faculty-assign"  && <FacultyAssign />}
        {currentPage === "alerts"          && <Alerts currentUser={user} />}

        {/* Faculty pages */}
        {currentPage === "take-attendance" && <TakeAttendance currentUser={user} />}

        {/* Student pages */}
        {currentPage === "home"         && <StudentHome currentUser={user} />}
        {currentPage === "today-log"    && <TodayLog />}
        {currentPage === "subject-wise" && <SubjectAttendance />}
        {currentPage === "profile"      && <StudentProfile currentUser={user} />}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppInner />
    </AuthProvider>
  );
}