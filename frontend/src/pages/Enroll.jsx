import { useEffect, useState, useRef } from "react";
const API = "http://localhost:8000";
const CAPTURE_DURATION = 6000;   // 6 seconds of multi-angle capture
const CAPTURE_INTERVAL = 600;    // capture every 600ms = ~10 shots
const MIN_SAMPLES      = 6;      // minimum acceptable captures

// ── Shared modal backdrop ────────────────────────────────────────────────────
function Modal({ onClose, children, width = 440 }) {
  return (
    <div style={{
      position: "fixed", inset: 0, background: "rgba(0,0,0,0.65)",
      display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000,
    }} onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div style={{
        background: "var(--bg1)", border: "1px solid var(--border)",
        borderRadius: "var(--radius)", padding: 24,
        width: `min(${width}px, 95vw)`, maxHeight: "90vh", overflowY: "auto",
      }}>
        {children}
      </div>
    </div>
  );
}

// ── Reusable face capture panel ──────────────────────────────────────────────
const TOTAL_FRAMES  = 6;    // frames to collect and display
const SCAN_SECS     = 6;    // seconds of scanning
const SHOOT_EVERY   = 550;  // ms between captures

function FaceCapture({ samples, previews, onCapture, onRemove, onRetake, label = "Face photos *" }) {
  const [phase, setPhase]         = useState("idle");      // idle | camera | scanning | review
  const [countdown, setCountdown] = useState(SCAN_SECS);
  const [captured, setCaptured]   = useState(0);           // frames captured so far
  const [retaking, setRetaking]   = useState(null);        // index being retaken or null
  const [camError, setCamError]   = useState("");

  const videoRef    = useRef(null);
  const streamRef   = useRef(null);
  const intervalRef = useRef(null);
  const timerRef    = useRef(null);
  const countRef    = useRef(null);
  const localCaps   = useRef([]);
  const fileRef     = useRef(null);

  const allPresent = previews.length === TOTAL_FRAMES &&
    previews.every(p => p !== null && p !== undefined);

  const openCamera = async () => {
    setCamError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" } });
      streamRef.current = stream;
      setPhase("camera"); setCaptured(0); localCaps.current = [];
      // Assign stream after phase change renders the video element
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            videoRef.current.play().catch(() => {});
          }
        });
      });
    } catch (e) { setCamError("Camera access denied: " + e.message); }
  };

  // Also assign stream whenever video element mounts (handles React re-renders)
  useEffect(() => {
    if ((phase === "camera" || phase === "scanning") && videoRef.current && streamRef.current) {
      if (videoRef.current.srcObject !== streamRef.current) {
        videoRef.current.srcObject = streamRef.current;
        videoRef.current.play().catch(() => {});
      }
    }
  }, [phase]);

  const stopStream = () => {
    clearInterval(intervalRef.current);
    clearTimeout(timerRef.current);
    clearInterval(countRef.current);
    streamRef.current?.getTracks().forEach(t => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  };

  const doCapture = () => {
    if (!videoRef.current) return null;
    const canvas = document.createElement("canvas");
    canvas.width  = videoRef.current.videoWidth  || 640;
    canvas.height = videoRef.current.videoHeight || 480;
    const ctx = canvas.getContext("2d");
    ctx.filter = "contrast(1.2) brightness(1.05) saturate(1.1)";
    ctx.drawImage(videoRef.current, 0, 0);
    ctx.filter = "none";
    const url = canvas.toDataURL("image/jpeg", 0.95);
    return { b64: url.split(",")[1], url };
  };

  // ── Single-frame retake ───────────────────────────────────────────────────
  const startRetake = async (idx) => {
    setRetaking(idx); setPhase("camera"); setCamError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" } });
      streamRef.current = stream;
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            videoRef.current.play().catch(() => {});
          }
        });
      });
    } catch { setCamError("Camera access denied."); setRetaking(null); }
  };

  const confirmRetake = () => {
    const cap = doCapture();
    if (!cap) return;
    stopStream();
    onRemove(retaking);
    // Insert at the same index
    setTimeout(() => { onCapture(cap.b64, cap.url, retaking); }, 50);
    setRetaking(null);
    setPhase("review");
  };

  // ── Full burst scan ───────────────────────────────────────────────────────
  const startScan = () => {
    setPhase("scanning"); setCaptured(0);
    localCaps.current = [];
    let elapsed = 0;
    setCountdown(SCAN_SECS);

    countRef.current = setInterval(() => {
      elapsed += 1000;
      setCountdown(Math.max(0, SCAN_SECS - Math.floor(elapsed / 1000)));
    }, 1000);

    intervalRef.current = setInterval(() => {
      const cap = doCapture();
      if (cap) {
        localCaps.current.push(cap);
        setCaptured(localCaps.current.length);
      }
    }, SHOOT_EVERY);

    timerRef.current = setTimeout(() => {
      clearInterval(intervalRef.current);
      clearInterval(countRef.current);
      stopStream();

      const caps = localCaps.current;
      // Pick TOTAL_FRAMES evenly spread across the session
      const step = Math.max(1, Math.floor(caps.length / TOTAL_FRAMES));
      const selected = Array.from({ length: TOTAL_FRAMES },
        (_, i) => caps[Math.min(i * step, caps.length - 1)]).filter(Boolean);

      selected.forEach(c => onCapture(c.b64, c.url));
      setCaptured(selected.length);
      setPhase("review");
    }, SCAN_SECS * 1000);
  };

  const resetAll = () => {
    stopStream(); onRetake();
    setPhase("idle"); setCaptured(0); setCountdown(SCAN_SECS); setRetaking(null);
    localCaps.current = [];
  };

  const ringProgress = phase === "scanning"
    ? Math.min(captured / TOTAL_FRAMES, 1)
    : phase === "review" ? 1 : 0;

  const CAM_SIZE = 220;

  return (
    <div style={{
      border: `2px solid ${allPresent ? "#22c55e" : phase !== "idle" ? "var(--accent)" : "rgba(255,255,255,0.1)"}`,
      borderRadius: 10, padding: 16, marginBottom: 14,
      background: allPresent ? "rgba(34,197,94,0.04)" : "transparent",
      transition: "border-color 0.3s",
    }}>
      {/* Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
        <span style={{ fontWeight: 600, fontSize: 13 }}>
          {label}{" "}
          {phase === "review" && (
            <span style={{ fontWeight: 400, color: allPresent ? "#22c55e" : "var(--text2)", fontSize: 12 }}>
              — review {previews.length}/{TOTAL_FRAMES} angles
            </span>
          )}
        </span>
        <div style={{ display: "flex", gap: 6 }}>
          {phase === "idle" && (
            <>
              <button className="btn btn-primary" style={{ padding: "5px 14px", fontSize: 12 }} onClick={openCamera}>
                📷 Open Camera
              </button>
              <button className="btn btn-ghost" style={{ padding: "5px 12px", fontSize: 12 }}
                onClick={() => fileRef.current?.click()}>⬆ Upload</button>
              <input ref={fileRef} type="file" accept="image/*" multiple style={{ display: "none" }}
                onChange={e => { Array.from(e.target.files).forEach(f => { const r = new FileReader(); r.onload = () => onCapture(r.result.split(",")[1], r.result); r.readAsDataURL(f); }); e.target.value = ""; }} />
            </>
          )}
          {(phase === "camera" || phase === "scanning" || phase === "review") && (
            <button className="btn btn-ghost" style={{ padding: "5px 10px", fontSize: 12 }} onClick={resetAll}>
              ↺ Reset
            </button>
          )}
        </div>
      </div>

      {camError && <div className="error-msg" style={{ marginBottom: 10 }}>{camError}</div>}

      {/* ── Camera / Scanning phase ───────────────────────────────────────── */}
      {(phase === "camera" || phase === "scanning") && (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
          {/* Video + ring — stacked via CSS grid so video is always visible */}
          <div style={{
            position: "relative",
            width: CAM_SIZE, height: CAM_SIZE,
            flexShrink: 0,
          }}>
            {/* Video fills the circle */}
            <video ref={videoRef} autoPlay playsInline muted style={{
              width: CAM_SIZE, height: CAM_SIZE,
              objectFit: "cover", borderRadius: "50%",
              display: "block", background: "#000",
              position: "absolute", top: 0, left: 0,
            }} />

            {/* SVG ring — drawn ON TOP but fill:none so video shows through */}
            <svg width={CAM_SIZE} height={CAM_SIZE}
              style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
              {/* shadow border */}
              <circle cx={CAM_SIZE/2} cy={CAM_SIZE/2} r={(CAM_SIZE-6)/2}
                fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth={6} />
              {/* progress arc */}
              {(() => {
                const r = (CAM_SIZE - 6) / 2;
                const circ = 2 * Math.PI * r;
                const dash = circ * Math.min(ringProgress, 1);
                return (
                  <circle cx={CAM_SIZE/2} cy={CAM_SIZE/2} r={r}
                    fill="none" stroke="#00e5a0" strokeWidth={6}
                    strokeDasharray={`${dash} ${circ}`}
                    strokeLinecap="round"
                    transform={`rotate(-90 ${CAM_SIZE/2} ${CAM_SIZE/2})`}
                    style={{ transition: "stroke-dasharray 0.3s ease", filter: "drop-shadow(0 0 5px #00e5a0)" }}
                  />
                );
              })()}
              {/* frame dot markers */}
              {Array.from({ length: TOTAL_FRAMES }).map((_, i) => {
                const angle = (i / TOTAL_FRAMES) * 2 * Math.PI - Math.PI / 2;
                const r2 = (CAM_SIZE - 6) / 2;
                const x = CAM_SIZE/2 + r2 * Math.cos(angle);
                const y = CAM_SIZE/2 + r2 * Math.sin(angle);
                const filled = ringProgress >= (i + 1) / TOTAL_FRAMES;
                return <circle key={i} cx={x} cy={y} r={5}
                  fill={filled ? "#00e5a0" : "rgba(255,255,255,0.2)"} />;
              })}
            </svg>

            {/* Oval guide inside circle */}
            <div style={{
              position: "absolute",
              top: "14%", left: "24%", width: "52%", height: "70%",
              border: `2px solid ${phase === "scanning" ? "rgba(0,229,160,0.8)" : "rgba(255,255,255,0.35)"}`,
              borderRadius: "50%", pointerEvents: "none",
              boxShadow: phase === "scanning" ? "0 0 12px rgba(0,229,160,0.25)" : "none",
              transition: "border-color 0.3s",
            }} />

            {/* Counter */}
            {phase === "scanning" && (
              <div style={{
                position: "absolute", bottom: 16, left: "50%", transform: "translateX(-50%)",
                background: "rgba(0,0,0,0.7)", padding: "3px 14px",
                borderRadius: 20, fontSize: 12, color: "#fff",
                display: "flex", alignItems: "center", gap: 5, whiteSpace: "nowrap",
              }}>
                <span style={{ color: "#00e5a0", fontWeight: 700 }}>{captured}</span>
                <span style={{ color: "rgba(255,255,255,0.45)" }}>/ {TOTAL_FRAMES}</span>
                <span style={{ marginLeft: 4, color: "rgba(255,255,255,0.4)" }}>{countdown}s</span>
              </div>
            )}
          </div>

          {/* Status text */}
          <div style={{ fontSize: 12, color: phase === "scanning" ? "var(--accent)" : "var(--text2)", fontWeight: 500, textAlign: "center" }}>
            {phase === "camera"   && "Position your face in the oval, then click Start"}
            {phase === "scanning" && "Slowly turn your head left… right… tilt up… down…"}
          </div>

          {/* Retake single frame label */}
          {retaking !== null && phase === "camera" && (
            <div style={{
              padding: "8px 14px", borderRadius: 8, fontSize: 12,
              background: "rgba(245,158,11,0.1)", border: "1px solid rgba(245,158,11,0.3)",
              color: "#f59e0b", textAlign: "center",
            }}>
              Retaking angle #{retaking + 1} — position and click Capture
            </div>
          )}

          {/* Action buttons */}
          <div style={{ display: "flex", gap: 8, width: "100%" }}>
            {phase === "camera" && retaking === null && (
              <button className="btn btn-primary" style={{ flex: 1, padding: "11px", boxShadow: "0 0 14px rgba(0,229,160,0.2)" }}
                onClick={startScan}>
                🔄 Start Scan ({SCAN_SECS}s)
              </button>
            )}
            {phase === "camera" && retaking !== null && (
              <button className="btn btn-primary" style={{ flex: 1, padding: "11px" }}
                onClick={confirmRetake}>
                📸 Capture Angle #{retaking + 1}
              </button>
            )}
            {phase === "scanning" && (
              <button className="btn btn-ghost" style={{ flex: 1 }} onClick={resetAll}>
                ✕ Cancel
              </button>
            )}
          </div>
        </div>
      )}

      {/* ── Review grid ───────────────────────────────────────────────────── */}
      {phase === "review" && (
        <div>
          <div style={{
            padding: "9px 14px", borderRadius: 8, marginBottom: 12, fontSize: 12,
            background: "rgba(0,229,160,0.07)", border: "1px solid rgba(0,229,160,0.2)",
            color: "var(--accent)",
          }}>
            ✅ {previews.length} angles captured. Click any frame to retake just that angle. All frames must be clear before saving.
          </div>

          {/* 2×3 grid */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 8, marginBottom: 12 }}>
            {Array.from({ length: TOTAL_FRAMES }).map((_, i) => {
              const src = previews[i];
              return (
                <div key={i} style={{ position: "relative", aspectRatio: "1", cursor: src ? "pointer" : "default" }}
                  onClick={() => src && startRetake(i)}
                  title={src ? "Click to retake this angle" : "Missing"}>
                  {src ? (
                    <>
                      <img src={src} alt={`angle ${i+1}`} style={{
                        width: "100%", height: "100%", objectFit: "cover",
                        borderRadius: 8, display: "block",
                        border: "2px solid var(--accent)",
                        transition: "filter 0.2s",
                      }}
                      onMouseEnter={e => { e.target.style.filter = "brightness(0.65)"; }}
                      onMouseLeave={e => { e.target.style.filter = "none"; }}
                      />
                      {/* Frame label */}
                      <div style={{
                        position: "absolute", bottom: 5, left: 5,
                        background: "rgba(0,0,0,0.6)", borderRadius: 4,
                        fontSize: 10, color: "#fff", padding: "1px 6px",
                      }}>Angle {i+1}</div>
                      {/* Retake icon on hover */}
                      <div style={{
                        position: "absolute", inset: 0, borderRadius: 8,
                        display: "flex", alignItems: "center", justifyContent: "center",
                        fontSize: 20, opacity: 0, transition: "opacity 0.2s",
                        pointerEvents: "none",
                      }}
                      className="retake-hover">
                        🔄
                      </div>
                    </>
                  ) : (
                    <div style={{
                      width: "100%", height: "100%", borderRadius: 8,
                      background: "rgba(255,255,255,0.04)",
                      border: "2px dashed rgba(255,255,255,0.15)",
                      display: "flex", alignItems: "center", justifyContent: "center",
                      color: "var(--text2)", fontSize: 20,
                    }}>+</div>
                  )}
                </div>
              );
            })}
          </div>

          <div style={{ fontSize: 11, color: "var(--text2)", textAlign: "center" }}>
            Hover over a frame and click to retake that specific angle only
          </div>
        </div>
      )}

      {/* ── Idle empty state ─────────────────────────────────────────────── */}
      {phase === "idle" && (
        <div style={{ textAlign: "center", color: "var(--text2)", fontSize: 12, padding: "16px 0" }}>
          Open camera to auto-capture {TOTAL_FRAMES} face angles in {SCAN_SECS} seconds.
        </div>
      )}
    </div>
  );
}


// ── Face cell helper ─────────────────────────────────────────────────────────
function FaceCell({ user, onAddFace }) {
  if (user.has_face) {
    return <span style={{ color: "#22c55e", fontSize: 12, fontWeight: 600 }}>Exists</span>;
  }
  return (
    <button onClick={() => onAddFace(user)} style={{
      background: "none", border: "1px solid #f59e0b",
      borderRadius: 4, cursor: "pointer", padding: "2px 7px",
      fontSize: 11, color: "#f59e0b", whiteSpace: "nowrap",
    }}>Add face</button>
  );
}

// ── Add Face modal ───────────────────────────────────────────────────────────
function AddFaceModal({ user, onClose, onDone }) {
  const [samples, setSamples]   = useState([]);
  const [previews, setPreviews] = useState([]);
  const [saving, setSaving]     = useState(false);
  const [error, setError]       = useState("");

  const faceReady = samples.filter(Boolean).length >= TOTAL_FRAMES;

  const handleSave = async () => {
    setError(""); setSaving(true);
    try {
      for (let i = 0; i < samples.length; i++) {
        const r = await fetch(`${API}/face/enroll-frame`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: user.name, image_b64: samples[i], finalize: i === samples.length - 1 }),
        });
        const d = await r.json();
        if (d.status === "error") {
          setError(`Photo ${i + 1}: ${d.message || "No face detected — retake this photo."}`);
          setSaving(false); return;
        }
      }
      onDone();
    } catch { setError("Cannot reach the API."); }
    setSaving(false);
  };

  return (
    <Modal onClose={onClose}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
        <div style={{ fontWeight: 700, fontSize: 15 }}>
          Add face — <span style={{ color: "var(--accent)" }}>{user.name}</span>
        </div>
        <button className="btn btn-ghost" style={{ padding: "2px 10px", fontSize: 12 }} onClick={onClose}>✕</button>
      </div>
      <p style={{ fontSize: 12, color: "var(--text2)", marginBottom: 16 }}>
        Capture or upload {TOTAL_FRAMES} photos. All must clearly show the face.
      </p>
      {error && <div className="error-msg" style={{ marginBottom: 12 }}>{error}</div>}
      <FaceCapture
        samples={samples} previews={previews} label="Face photos"
        onCapture={(b64, url, idx) => { if (idx != null) { setSamples(p => { const n=[...p]; n[idx]=b64; return n; }); setPreviews(p => { const n=[...p]; n[idx]=url; return n; }); } else { setSamples(p => [...p, b64]); setPreviews(p => [...p, url]); } }}
        onRemove={i => { setSamples(p => { const n=[...p]; n[i]=null; return n; }); setPreviews(p => { const n=[...p]; n[i]=null; return n; }); }}
        onRetake={() => { setSamples([]); setPreviews([]); }}
      />
      <div style={{ display: "flex", gap: 10 }}>
        <button className="btn btn-ghost" style={{ flex: 1 }} onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" style={{ flex: 1, opacity: faceReady && !saving ? 1 : 0.55 }}
          disabled={!faceReady || saving} onClick={handleSave}>
          {saving ? "Saving…" : "Save face"}
        </button>
      </div>
    </Modal>
  );
}

// ── Edit Student modal ───────────────────────────────────────────────────────
function EditStudentModal({ user, onClose, onDone }) {
  const [name, setName]             = useState(user.name);
  const [rollNumber, setRollNumber] = useState(user.roll_number || "");
  const [email, setEmail]           = useState(user.email || "");
  const [phone, setPhone]           = useState(user.phone || "");
  const [role, setRole]             = useState(user.role);
  const [password, setPassword]     = useState("");
  const [department, setDepartment] = useState("");
  const [course, setCourse]         = useState("");
  const [saving, setSaving]         = useState(false);
  const [error, setError]           = useState("");

  const handleSave = async () => {
    setError(""); setSaving(true);
    try {
      const body = {
        name: name.trim(),
        roll_number: rollNumber.trim() || null,
        email: email.trim() || null,
        phone: phone.trim() || null,
        role,
      };
      if (password.trim()) body.password = password.trim();

      const res = await fetch(`${API}/users/${encodeURIComponent(user.name)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.detail || "Update failed."); }
      else { onDone(); }
    } catch { setError("Cannot reach the API."); }
    setSaving(false);
  };

  return (
    <Modal onClose={onClose}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <div style={{ fontWeight: 700, fontSize: 15 }}>
          Edit — <span style={{ color: "var(--accent)" }}>{user.name}</span>
        </div>
        <button className="btn btn-ghost" style={{ padding: "2px 10px", fontSize: 12 }} onClick={onClose}>✕</button>
      </div>
      {error && <div className="error-msg" style={{ marginBottom: 12 }}>{error}</div>}
      <div className="field">
        <label className="input-label">Full name</label>
        <input className="input" value={name} onChange={e => setName(e.target.value)} />
      </div>
      <div className="field">
        <label className="input-label">{user.role === "faculty" ? "Faculty ID" : "Roll Number"}</label>
        <input className="input" placeholder={user.role === "faculty" ? "e.g. FAC001" : "e.g. 22CS101"} value={rollNumber} onChange={e => setRollNumber(e.target.value)} />
      </div>
      <div className="field">
        <label className="input-label">Phone</label>
        <input className="input" placeholder="+919876543210" value={phone} onChange={e => setPhone(e.target.value)} />
      </div>
      <div className="field">
        <label className="input-label">Email</label>
        <input className="input" type="email" value={email} onChange={e => setEmail(e.target.value)} />
      </div>
      <div className="field">
        <label className="input-label">Role</label>
        <select className="input" value={role} onChange={e => setRole(e.target.value)}>
          <option value="student">Student</option>
          <option value="faculty">Faculty</option>
          
        </select>
      </div>
      <div className="field">
        <label className="input-label">
          New password{" "}
          <span style={{ color: "var(--text2)", fontWeight: 400 }}>(leave blank to keep current)</span>
        </label>
        <input className="input" type="password" placeholder="••••••••"
          value={password} onChange={e => setPassword(e.target.value)} />
      </div>
      <div style={{ display: "flex", gap: 10, marginTop: 4 }}>
        <button className="btn btn-ghost" style={{ flex: 1 }} onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" style={{ flex: 1, opacity: !saving ? 1 : 0.55 }}
          disabled={saving} onClick={handleSave}>
          {saving ? "Saving…" : "Save changes"}
        </button>
      </div>
    </Modal>
  );
}

// ── Main Enroll page ─────────────────────────────────────────────────────────
export default function Enroll({ currentUser }) {
  const isAdmin = currentUser?.role === "admin";

  const [users, setUsers]     = useState([]);
  const [loading, setLoading] = useState(true);

  // New enroll form
  const [name, setName]             = useState("");
  const [rollNumber, setRollNumber] = useState("");
  const [email, setEmail]           = useState("");
  const [phone, setPhone]           = useState("");
  const [role, setRole]             = useState("student");
  const [password, setPassword]     = useState("");
  const [department, setDepartment] = useState("");
  const [course, setCourse]         = useState("");
  const [semester, setSemester]     = useState("");
  const [year, setYear]             = useState("");
  const [samples, setSamples]       = useState([]);
  const [previews, setPreviews]     = useState([]);
  const [saving, setSaving]         = useState(false);
  const [error, setError]           = useState("");
  const [success, setSuccess]       = useState("");

  // Modals
  const [addFaceUser, setAddFaceUser]           = useState(null);
  const [editUser, setEditUser]                 = useState(null);

  // Student data filters

  const loadUsers = () => {
    setLoading(true);
    fetch(`${API}/users?active_only=false`)
      .then(r => r.json())
      .then(d => { setUsers(Array.isArray(d) ? d.filter(u => u.role !== 'admin') : []); setLoading(false); })
      .catch(() => setLoading(false));
  };

  useEffect(() => { loadUsers(); }, []);

  const resetForm = () => {
    setName(""); setRollNumber(""); setEmail(""); setPhone("");
    setRole("student"); setPassword(""); setDepartment(""); setCourse(""); setSemester(""); setYear("");
    setSamples([]); setPreviews([]);
    setError(""); setSuccess("");
  };

  const handleSubmit = async () => {
    setError(""); setSuccess("");
    if (!name.trim()) { setError("Full name is required."); return; }
    if (samples.filter(Boolean).length < TOTAL_FRAMES) {
      setError(`Please capture all ${TOTAL_FRAMES} face angles before enrolling.`);
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`${API}/users/enroll-atomic`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          roll_number: rollNumber.trim() || null,
          department: department.trim() || null,
          course: course.trim() || null,
          semester: semester.trim() || null,
          year: year.trim() || null,
          email: email.trim() || null,
          phone: phone.trim() || null,
          role,
          password: password.trim() || null,
          face_images: samples.filter(Boolean),
        }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.detail || "Enrollment failed. Please try again."); }
      else { setSuccess(`✓ '${data.name}' enrolled successfully!`); resetForm(); loadUsers(); }
    } catch { setError("Cannot reach the API."); }
    setSaving(false);
  };

  const handleDeactivate = async (userName) => {
    if (!confirm(`Deactivate '${userName}'?`)) return;
    await fetch(`${API}/users/${encodeURIComponent(userName)}`, { method: "DELETE" });
    loadUsers();
  };

  const faceReady = samples.filter(Boolean).length >= TOTAL_FRAMES;
  const canSubmit = name.trim() && faceReady && !saving;


  return (
    <div>
      <div className="page-title">Enroll &amp; manage</div>

      <div className="grid-2" style={{ marginBottom: 20, alignItems: "stretch" }}>

        {/* ── Enroll form ── */}
        <div className="card">
          <div className="card-title">Enroll new person</div>
          <div className="info-callout">
            ℹ <strong>Name and face capture are required.</strong> The camera will auto-capture multiple angles over 6 seconds. Nothing is saved unless a face is detected in each photo.
          </div>

          {error   && <div className="error-msg"  style={{ marginBottom: 12 }}>{error}</div>}
          {success && <div className="success-msg" style={{ marginBottom: 12 }}>{success}</div>}

          <div className="section-label">Personal Details</div>
          <div className="field">
            <label className="input-label">Full name *</label>
            <input className="input" placeholder="e.g. Priya Sharma"
              value={name} onChange={e => setName(e.target.value)} />
          </div>
          <div className="field">
            <label className="input-label">{role === "faculty" ? "Faculty ID" : "Roll Number"}</label>
            <input className="input" placeholder={role === "faculty" ? "e.g. FAC001" : "e.g. 22CS101"}
              value={rollNumber} onChange={e => setRollNumber(e.target.value)} />
          </div>
          <div className="field">
            <label className="input-label">Phone (for SMS alerts)</label>
            <input className="input" placeholder="+919876543210"
              value={phone} onChange={e => setPhone(e.target.value)} />
          </div>
          <div className="field">
            <label className="input-label">Email (optional)</label>
            <input className="input" type="email" placeholder="priya@college.edu"
              value={email} onChange={e => setEmail(e.target.value)} />
          </div>
          <div className="section-label" style={{ marginTop: 8 }}>Academic Details</div>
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
              <option value="">— Select department —</option>
              <option value="CSE">CSE</option>
              <option value="ECE">ECE</option>
              <option value="EEE">EEE</option>
              <option value="Mechanical">Mechanical</option>
              <option value="Civil">Civil</option>
              <option value="IT">IT</option>
              <option value="AIML">AIML</option>
              <option value="CSM">CSM</option>
              <option value="CET">CET</option>
              <option value="AIDS">AIDS</option>
              <option value="Chemical">Chemical</option>
            </select>
          </div>
          {role === "faculty" && (
            <div className="field">
              <label className="input-label">Subject / Course taught</label>
              <input className="input" placeholder="e.g. Data Structures & Algorithms"
                value={course} onChange={e => setCourse(e.target.value)} />
            </div>
          )}
          {role === "student" && (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0 16px" }}>
              <div className="field">
                <label className="input-label">Year</label>
                <select className="input" value={year} onChange={e => setYear(e.target.value)}>
                  <option value="">— Select —</option>
                  <option value="1st Year">1st Year</option>
                  <option value="2nd Year">2nd Year</option>
                  <option value="3rd Year">3rd Year</option>
                  <option value="4th Year">4th Year</option>
                </select>
              </div>
              <div className="field">
                <label className="input-label">Semester</label>
                <select className="input" value={semester} onChange={e => setSemester(e.target.value)}>
                  <option value="">— Select —</option>
                  {["1st","2nd","3rd","4th","5th","6th","7th","8th"].map(s => (
                    <option key={s} value={s}>{s} Semester</option>
                  ))}
                </select>
              </div>
            </div>
          )}
          <div className="field">
            <label className="input-label">Password (for login)</label>
            <input className="input" type="password" placeholder="Set a login password"
              value={password} onChange={e => setPassword(e.target.value)} />
          </div>

          <FaceCapture
            samples={samples} previews={previews}
            onCapture={(b64, url, idx) => { if (idx != null) { setSamples(p => { const n=[...p]; n[idx]=b64; return n; }); setPreviews(p => { const n=[...p]; n[idx]=url; return n; }); } else { setSamples(p => [...p, b64]); setPreviews(p => [...p, url]); } }}
            onRemove={i => { setSamples(p => { const n=[...p]; n[i]=null; return n; }); setPreviews(p => { const n=[...p]; n[i]=null; return n; }); }}
            onRetake={() => { setSamples([]); setPreviews([]); }}
          />

          <button className="btn btn-primary" style={{ width: "100%", opacity: canSubmit ? 1 : 0.55 }}
            onClick={handleSubmit} disabled={!canSubmit}>
            {saving ? "Enrolling…" : `Enroll ${name.trim() ? `'${name.trim()}'` : "person"}`}
          </button>
          {!faceReady && name.trim() && (
            <p style={{ fontSize: 11, color: "var(--text2)", marginTop: 6, textAlign: "center" }}>
              {MIN_SAMPLES - samples.length} more face angle{MIN_SAMPLES - samples.length !== 1 ? "s" : ""} needed
            </p>
          )}
          {name.trim() && faceReady && (
            <p style={{ fontSize: 11, color: "#22c55e", marginTop: 6, textAlign: "center" }}>
              Ready — click Enroll to save details and face together
            </p>
          )}
        </div>

        {/* ── Quick enrolled list ── */}
        <div className="card" style={{ display: "flex", flexDirection: "column" }}>
          <div className="card-title">Enrolled ({users.filter(u => u.is_active).length} active)</div>
          {loading ? <div className="loading">Loading…</div> :
           users.length === 0 ? <div className="empty-state">No users enrolled yet</div> : (
            <div style={{ flex: 1, overflow: "auto", maxHeight: "none" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr><th style={{ position: "sticky", top: 0, background: "var(--bg1)", zIndex: 1 }}>Name</th><th style={{ position: "sticky", top: 0, background: "var(--bg1)", zIndex: 1 }}>Roll No.</th><th style={{ position: "sticky", top: 0, background: "var(--bg1)", zIndex: 1 }}>Face</th></tr>
                </thead>
                <tbody>
                  {users.map(u => (
                    <tr key={u.id} style={{ opacity: u.is_active ? 1 : 0.4 }}>
                      <td className="name">{u.name}</td>
                      <td className="mono">{u.roll_number || "—"}</td>
                      <td><FaceCell user={u} onAddFace={setAddFaceUser} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>


      {/* ── Modals ── */}
      {addFaceUser && (
        <AddFaceModal
          user={addFaceUser}
          onClose={() => setAddFaceUser(null)}
          onDone={() => { setAddFaceUser(null); loadUsers(); }}
        />
      )}
      {editUser && (
        <EditStudentModal
          user={editUser}
          onClose={() => setEditUser(null)}
          onDone={() => { setEditUser(null); loadUsers(); }}
        />
      )}
    </div>
  );
}