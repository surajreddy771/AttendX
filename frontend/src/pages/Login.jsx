import { useState, useRef, useEffect } from "react";
import { useAuth } from "../context/AuthContext";

const API = "http://localhost:8000";

const ROLES = [
  { key: "admin",   label: "Admin",   color: "#f59e0b", icon: "⚙",  hint: "admin" },
  { key: "faculty", label: "Faculty", color: "#4da6ff", icon: "🎓", hint: "FACXXX" },
  { key: "student", label: "Student", color: "#00e5a0", icon: "📚", hint: "22CSXXX" },
];

export default function Login() {
  const { login } = useAuth();

  const [username, setUsername]     = useState("");
  const [password, setPassword]     = useState("");
  const [showPw, setShowPw]         = useState(false);
  const [activeRole, setActiveRole] = useState(null);
  const [error, setError]           = useState("");
  const [loading, setLoading]       = useState(false);

  const [faceMode, setFaceMode] = useState(false);
  const [faceStep, setFaceStep] = useState("idle");
  const [faceMsg,  setFaceMsg]  = useState("");
  const videoRef  = useRef(null);
  const streamRef = useRef(null);
  const timerRef  = useRef(null);

  useEffect(() => () => stopCamera(), []);

  const handleLogin = async (e) => {
    e.preventDefault();
    if (!username.trim() || !password.trim()) { setError("Please enter your credentials."); return; }
    setLoading(true); setError("");
    try {
      const res = await fetch(`${API}/auth/login`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const d = await res.json();
      if (!res.ok) setError(d.detail || "Invalid credentials.");
      else login({ name: d.name, role: d.role, token: d.access_token });
    } catch { setError("Cannot reach server."); }
    setLoading(false);
  };

  const startFaceScan = async () => {
    setFaceStep("scanning"); setFaceMsg("Position your face in the frame…");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      streamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;
      timerRef.current = setTimeout(captureAndLogin, 3500);
    } catch {
      setFaceStep("error");
      setFaceMsg("Camera access denied. Please allow camera access.");
    }
  };

  const stopCamera = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (streamRef.current) { streamRef.current.getTracks().forEach(t => t.stop()); streamRef.current = null; }
    if (videoRef.current) videoRef.current.srcObject = null;
  };

  const captureAndLogin = async () => {
    if (!videoRef.current) return;
    const canvas = document.createElement("canvas");
    canvas.width  = videoRef.current.videoWidth  || 640;
    canvas.height = videoRef.current.videoHeight || 480;
    const ctx = canvas.getContext("2d");
    ctx.filter = "contrast(1.15) brightness(1.05) saturate(1.1)";
    ctx.drawImage(videoRef.current, 0, 0);
    ctx.filter = "none";
    const b64 = canvas.toDataURL("image/jpeg", 0.95).split(",")[1];
    stopCamera();
    setFaceStep("processing"); setFaceMsg("Recognising face…");
    try {
      const res = await fetch(`${API}/auth/face-login`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image_b64: b64 }),
      });
      const d = await res.json();
      if (!res.ok) { setFaceStep("error"); setFaceMsg(d.detail || "Face not recognised."); }
      else {
        setFaceStep("success"); setFaceMsg(`Welcome, ${d.name}!`);
        setTimeout(() => login({ name: d.name, role: d.role, token: d.access_token }), 900);
      }
    } catch { setFaceStep("error"); setFaceMsg("Cannot reach server."); }
  };

  const resetFace = () => { stopCamera(); setFaceStep("idle"); setFaceMsg(""); };
  const exitFace  = () => { resetFace(); setFaceMode(false); };

  const placeholder = activeRole === "admin" ? "admin"
    : activeRole === "faculty" ? "FACXXX"
    : activeRole === "student" ? "22CSXXX"
    : "Username / Roll No.";

  const isAdmin = activeRole === "admin";

  const faceStatusColor = {
    idle: "var(--accent)", scanning: "var(--accent)",
    processing: "#4da6ff", success: "#22c55e", error: "#ef4444",
  }[faceStep];
  const faceStatusIcon = {
    idle: "🪪", scanning: "👁", processing: "⏳", success: "✅", error: "⚠",
  }[faceStep];

  return (
    <div style={{ display: "flex", minHeight: "100vh" }}>
      <style>{`
        @keyframes fadeIn    { from{opacity:0;transform:translateY(10px)} to{opacity:1;transform:translateY(0)} }
        @keyframes scanPulse { 0%,100%{box-shadow:0 0 0 0 rgba(0,229,160,0.4)} 70%{box-shadow:0 0 0 12px rgba(0,229,160,0)} }
        @keyframes spin      { to{transform:rotate(360deg)} }
        @keyframes blink     { 0%,100%{opacity:1} 50%{opacity:0.2} }
        .li { width:100%; padding:12px 15px; background:rgba(255,255,255,0.07); border:1.5px solid rgba(255,255,255,0.13); border-radius:8px; color:#e8eaf0; font-size:14px; outline:none; transition:all 0.2s; font-family:inherit; }
        .li:focus { border-color:#00e5a0; background:rgba(255,255,255,0.10); }
        .li::placeholder { color:rgba(255,255,255,0.35); }
        .role-tab { flex:1; padding:0; border:none; cursor:pointer; background:transparent; transition:all 0.25s; position:relative; overflow:hidden; }
        .role-tab:hover .tab-inner { background:rgba(255,255,255,0.06); }
      `}</style>

      {/* LEFT SIDEBAR */}
      <div style={{
        width: "36%", minWidth: 280,
        background: "linear-gradient(160deg, #07101a 0%, #0a180f 100%)",
        display: "flex", flexDirection: "column", padding: "44px 36px",
        borderRight: "1px solid rgba(0,229,160,0.07)", position: "relative", overflow: "hidden",
      }}>
        <img src="/login-bg.png" alt="" style={{
          position: "absolute", inset: 0, width: "100%", height: "100%",
          objectFit: "cover", opacity: 0.05, pointerEvents: "none", filter: "blur(2px)",
        }} />
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 52, position: "relative" }}>
          <img src="/login.png" alt="AttendX" style={{ height: 145, objectFit: "contain" }} />
        </div>
        <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", position: "relative" }}>
          <div style={{ fontSize: 28, fontWeight: 700, color: "#fff", lineHeight: 1.3, marginBottom: 14 }}>
            Smart attendance,<br /><span style={{ color: "#00e5a0" }}>zero effort.</span>
          </div>
          <div style={{ fontSize: 13, color: "rgba(255,255,255,0.38)", lineHeight: 1.8, marginBottom: 44 }}>
            Automated face recognition marks attendance in real-time. No manual registers, no errors.
          </div>
          {[["📷","Live face recognition"],["📱","SMS alerts below 75%"],["📊","Subject-wise analytics"],["🔒","Role-based access"]].map(([icon, text]) => (
            <div key={text} style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
              <div style={{ width: 34, height: 34, borderRadius: 9, background: "rgba(0,229,160,0.08)", border: "1px solid rgba(0,229,160,0.18)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15 }}>
                {icon}
              </div>
              <span style={{ fontSize: 13, color: "rgba(255,255,255,0.5)" }}>{text}</span>
            </div>
          ))}
        </div>
        <div style={{ fontSize: 11, color: "rgba(255,255,255,0.18)", position: "relative" }}>© 2026 AttendX Software</div>
      </div>

      {/* RIGHT PANE */}
      <div style={{ flex: 1, background: "#0b1120", display: "flex", alignItems: "center", justifyContent: "center", padding: 48 }}>
        <div style={{ width: "100%", maxWidth: 700, animation: "fadeIn 0.4s ease" }}>

          <div style={{ marginBottom: 32 }}>
            <div style={{ fontSize: 24, fontWeight: 700, color: "#fff", marginBottom: 4 }}>Sign in</div>
            <div style={{ fontSize: 13, color: "rgba(255,255,255,0.4)" }}>Select your role to continue</div>
          </div>

          {/* Role tabs */}
          <div style={{
            display: "flex", marginBottom: 0,
            background: "rgba(255,255,255,0.03)",
            border: "1px solid rgba(255,255,255,0.08)",
            borderBottom: "none", borderRadius: "12px 12px 0 0", overflow: "hidden",
          }}>
            {ROLES.map((r, i) => {
              const active = activeRole === r.key;
              return (
                <button key={r.key} className="role-tab"
                  onClick={() => { setActiveRole(r.key); setError(""); exitFace(); }}
                  style={{ borderRight: i < ROLES.length - 1 ? "1px solid rgba(255,255,255,0.07)" : "none" }}>
                  <div className="tab-inner" style={{
                    padding: "16px 8px", textAlign: "center",
                    background: active ? r.color + "12" : "transparent",
                    borderBottom: active ? `3px solid ${r.color}` : "3px solid transparent",
                    transition: "background 0.2s",
                  }}>
                    <div style={{
                      width: 44, height: 44, borderRadius: "50%", margin: "0 auto 10px",
                      background: active ? r.color + "25" : r.color + "0f",
                      border: `2px solid ${active ? r.color : r.color + "40"}`,
                      display: "flex", alignItems: "center", justifyContent: "center",
                      fontSize: 19, transition: "all 0.25s",
                      boxShadow: active ? `0 0 18px ${r.color}55` : `0 0 6px ${r.color}15`,
                    }}>{r.icon}</div>
                    <div style={{
                      fontSize: 11, fontWeight: active ? 700 : 500,
                      letterSpacing: "0.08em", textTransform: "uppercase",
                      fontFamily: "var(--font-mono)",
                      color: active ? r.color : r.color + "88",
                    }}>{r.label}</div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Card */}
          <div style={{
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: "0 0 14px 14px",
            background: "rgba(255,255,255,0.025)",
            padding: "32px",
          }}>
            {/* No role selected */}
            {!activeRole && (
              <div style={{ textAlign: "center", padding: "32px 0" }}>
                <div style={{ fontSize: 36, marginBottom: 14 }}>👆</div>
                <div style={{ fontSize: 15, fontWeight: 600, color: "rgba(255,255,255,0.7)", marginBottom: 8 }}>
                  Select your role above to continue
                </div>
                <div style={{ fontSize: 13, color: "rgba(255,255,255,0.3)" }}>
                  Choose Admin, Faculty, or Student to see sign-in options
                </div>
              </div>
            )}

            {/* Role selected */}
            {activeRole && (
              <div>
                {error && (
                  <div style={{ padding: "10px 14px", marginBottom: 18, borderRadius: 8, background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.3)", color: "#f87171", fontSize: 13 }}>
                    {error}
                  </div>
                )}

                <div style={{
                  display: "grid",
                  gridTemplateColumns: isAdmin ? "1fr" : "1fr 1px 1fr",
                  gap: 0,
                }}>

                  {/* Password login */}
                  <div style={{ paddingRight: isAdmin ? 0 : 28 }}>
                    <div style={{ fontSize: 11, color: "rgba(255,255,255,0.4)", marginBottom: 20, letterSpacing: "0.08em", textTransform: "uppercase", fontFamily: "var(--font-mono)", display: "flex", alignItems: "center", gap: 8 }}>
                      <span>🔑</span> Password Login
                    </div>
                    <form onSubmit={handleLogin}>
                      <div style={{ marginBottom: 14 }}>
                        <label style={{ display: "block", fontSize: 11, color: "rgba(255,255,255,0.45)", marginBottom: 7, textTransform: "uppercase", letterSpacing: "0.09em", fontFamily: "var(--font-mono)" }}>Username</label>
                        <input className="li" value={username} onChange={e => setUsername(e.target.value)} placeholder={placeholder} autoFocus autoComplete="username" />
                      </div>
                      <div style={{ marginBottom: 22 }}>
                        <label style={{ display: "block", fontSize: 11, color: "rgba(255,255,255,0.45)", marginBottom: 7, textTransform: "uppercase", letterSpacing: "0.09em", fontFamily: "var(--font-mono)" }}>Password</label>
                        <div style={{ position: "relative" }}>
                          <input className="li" type={showPw ? "text" : "password"} value={password} onChange={e => setPassword(e.target.value)} placeholder="••••••••" autoComplete="current-password" style={{ paddingRight: 44 }} />
                          <button type="button" onClick={() => setShowPw(p => !p)} style={{ position: "absolute", right: 13, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", cursor: "pointer", color: "rgba(255,255,255,0.4)", fontSize: 15 }}>
                            {showPw ? "🙈" : "👁"}
                          </button>
                        </div>
                      </div>
                      <button type="submit" disabled={loading} style={{
                        width: "100%", padding: "12px",
                        background: loading ? "rgba(0,229,160,0.4)" : "#00e5a0",
                        color: "#000", border: "none", borderRadius: 9,
                        fontSize: 14, fontWeight: 700,
                        cursor: loading ? "not-allowed" : "pointer",
                        boxShadow: loading ? "none" : "0 0 18px rgba(0,229,160,0.22)",
                        transition: "all 0.2s",
                      }}
                        onMouseEnter={e => { if (!loading) { e.target.style.background = "#00c98f"; e.target.style.boxShadow = "0 0 28px rgba(0,229,160,0.4)"; }}}
                        onMouseLeave={e => { if (!loading) { e.target.style.background = "#00e5a0"; e.target.style.boxShadow = "0 0 18px rgba(0,229,160,0.22)"; }}}>
                        {loading ? "Signing in…" : "Sign in →"}
                      </button>
                    </form>
                  </div>

                  {/* Divider + Face — only for non-admin */}
                  {!isAdmin && (
                    <>
                      <div style={{ background: "rgba(255,255,255,0.07)" }} />

                      <div style={{ paddingLeft: 28 }}>
                        <div style={{ fontSize: 11, color: "rgba(255,255,255,0.4)", marginBottom: 20, letterSpacing: "0.08em", textTransform: "uppercase", fontFamily: "var(--font-mono)", display: "flex", alignItems: "center", gap: 8 }}>
                          <span>📷</span> Face Recognition
                        </div>

                        {!faceMode ? (
                          <div style={{
                            border: "1.5px dashed rgba(0,229,160,0.2)", borderRadius: 12,
                            padding: "28px 18px", textAlign: "center",
                            background: "rgba(0,229,160,0.03)", cursor: "pointer", transition: "all 0.25s",
                          }}
                            onClick={() => setFaceMode(true)}
                            onMouseEnter={e => { e.currentTarget.style.borderColor = "rgba(0,229,160,0.5)"; e.currentTarget.style.background = "rgba(0,229,160,0.07)"; }}
                            onMouseLeave={e => { e.currentTarget.style.borderColor = "rgba(0,229,160,0.2)"; e.currentTarget.style.background = "rgba(0,229,160,0.03)"; }}>
                            <div style={{ fontSize: 38, marginBottom: 10 }}>🪪</div>
                            <div style={{ fontSize: 14, fontWeight: 600, color: "#00e5a0", marginBottom: 8 }}>Sign in with Face ID</div>
                            <div style={{ fontSize: 12, color: "rgba(255,255,255,0.35)", lineHeight: 1.7 }}>
                              Look into the camera to authenticate instantly. No password needed.
                            </div>
                            <div style={{ marginTop: 16, padding: "6px 16px", borderRadius: 20, display: "inline-block", background: "rgba(0,229,160,0.1)", border: "1px solid rgba(0,229,160,0.25)", fontSize: 11, color: "#00e5a0" }}>
                              Click to open camera
                            </div>
                          </div>
                        ) : (
                          <div>
                            <div style={{ position: "relative", marginBottom: 14, borderRadius: 10, overflow: "hidden", background: "#000", minHeight: 160 }}>
                              <video ref={videoRef} autoPlay playsInline muted style={{
                                width: "100%", display: "block", borderRadius: 10,
                                border: `2px solid ${faceStatusColor}`,
                                opacity: faceStep === "processing" ? 0.5 : 1,
                                transition: "border-color 0.3s",
                              }} />
                              {faceStep === "scanning" && (
                                <div style={{
                                  position: "absolute", top: "50%", left: "50%",
                                  transform: "translate(-50%,-50%)",
                                  width: "50%", height: "72%",
                                  border: "2px solid #00e5a0", borderRadius: "50%",
                                  pointerEvents: "none", animation: "scanPulse 1.5s infinite",
                                }} />
                              )}
                              {faceStep === "processing" && (
                                <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,0.55)" }}>
                                  <div style={{ width: 36, height: 36, border: "3px solid #4da6ff", borderTopColor: "transparent", borderRadius: "50%", animation: "spin 0.8s linear infinite" }} />
                                </div>
                              )}
                              {(faceStep === "success" || faceStep === "error") && (
                                <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,0.7)" }}>
                                  <div style={{ fontSize: 40, marginBottom: 8 }}>{faceStatusIcon}</div>
                                  <div style={{ fontSize: 14, fontWeight: 600, color: faceStatusColor, textAlign: "center", padding: "0 16px" }}>{faceMsg}</div>
                                </div>
                              )}
                              {faceStep === "scanning" && (
                                <div style={{ position: "absolute", top: 8, left: 8, display: "flex", alignItems: "center", gap: 6, background: "rgba(0,0,0,0.65)", padding: "4px 10px", borderRadius: 20, fontSize: 11 }}>
                                  <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#ef4444", display: "inline-block", animation: "blink 1s infinite" }} />
                                  <span style={{ color: "#fff" }}>Scanning…</span>
                                </div>
                              )}
                            </div>

                            <div style={{ fontSize: 12, color: "rgba(255,255,255,0.45)", textAlign: "center", marginBottom: 12, minHeight: 18 }}>
                              {faceStep === "idle" && "Click below to start face recognition"}
                              {faceStep === "scanning" && "Position your face in the oval — capturing shortly…"}
                              {faceStep === "processing" && "Recognising face…"}
                            </div>

                            <div style={{ display: "flex", gap: 8 }}>
                              {faceStep === "idle" && (
                                <button onClick={startFaceScan} style={{ flex: 1, padding: "11px", background: "rgba(0,229,160,0.1)", color: "#00e5a0", border: "1px solid rgba(0,229,160,0.35)", borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
                                  📷 Start Scan
                                </button>
                              )}
                              {faceStep === "error" && (
                                <button onClick={() => { resetFace(); setTimeout(startFaceScan, 100); }} style={{ flex: 1, padding: "10px", background: "rgba(0,229,160,0.08)", color: "#00e5a0", border: "1px solid rgba(0,229,160,0.25)", borderRadius: 8, fontSize: 13, cursor: "pointer" }}>
                                  ↺ Try Again
                                </button>
                              )}
                              <button onClick={exitFace} style={{ padding: "10px 14px", background: "rgba(255,255,255,0.05)", color: "rgba(255,255,255,0.5)", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 8, fontSize: 12, cursor: "pointer" }}>
                                ← Back
                              </button>
                            </div>
                          </div>
                        )}

                        <div style={{ marginTop: 14, fontSize: 11, color: "rgba(255,255,255,0.2)", textAlign: "center" }}>
                          Requires face enrollment by admin
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}