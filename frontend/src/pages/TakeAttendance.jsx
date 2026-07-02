import { useRef, useState, useEffect, useCallback } from "react";
import { useAuth } from "../context/AuthContext";

const API          = "http://localhost:8000";
const POLL_MS      = 2500;   // how often to send a frame
const COOLDOWN_MS  = 55 * 60 * 1000; // 55 min cooldown — one mark per hour slot

export default function TakeAttendance() {
  const { user }                  = useAuth();
  const [running, setRunning]     = useState(false);
  const [marked, setMarked]       = useState([]);
  const [lastSeen, setLastSeen]   = useState(null);
  const [scanning, setScanning]   = useState(false);
  const [boxes, setBoxes]         = useState([]);
  const [error, setError]         = useState("");
  const [subject, setSubject]     = useState("");      // current subject being taught
  const [subjects, setSubjects]   = useState([]);      // faculty's subjects list

  const videoRef    = useRef(null);
  const canvasRef   = useRef(null);  // overlay canvas for bounding boxes
  const streamRef   = useRef(null);
  const intervalRef = useRef(null);
  const cooldowns   = useRef({});    // name → timestamp when cooldown expires

  const today = new Date().toLocaleDateString("en-IN", {
    weekday: "long", day: "numeric", month: "long", year: "numeric",
  });

  // ── Draw bounding boxes on overlay canvas ─────────────────────────────────
  const drawBoxes = useCallback((boxList) => {
    const canvas = canvasRef.current;
    const video  = videoRef.current;
    if (!canvas || !video) return;
    canvas.width  = video.videoWidth  || video.clientWidth;
    canvas.height = video.videoHeight || video.clientHeight;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const scaleX = canvas.width  / (video.videoWidth  || canvas.width);
    const scaleY = canvas.height / (video.videoHeight || canvas.height);

    boxList.forEach(b => {
      const x = b.x * scaleX, y = b.y * scaleY;
      const w = b.w * scaleX, h = b.h * scaleY;
      const color = b.matched ? "#00e5a0" : b.detecting ? "#f59e0b" : "rgba(255,255,255,0.5)";

      ctx.strokeStyle = color;
      ctx.lineWidth   = 2;

      // Corner brackets instead of full box
      const cs = Math.min(w, h) * 0.22; // corner size
      ctx.beginPath();
      // Top-left
      ctx.moveTo(x, y + cs); ctx.lineTo(x, y); ctx.lineTo(x + cs, y);
      // Top-right
      ctx.moveTo(x + w - cs, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + cs);
      // Bottom-right
      ctx.moveTo(x + w, y + h - cs); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w - cs, y + h);
      // Bottom-left
      ctx.moveTo(x + cs, y + h); ctx.lineTo(x, y + h); ctx.lineTo(x, y + h - cs);
      ctx.stroke();

      // Label
      if (b.name && b.name !== "Unknown") {
        ctx.font      = "bold 13px sans-serif";
        ctx.fillStyle = color;
        ctx.fillRect(x, y - 22, ctx.measureText(b.name).width + 12, 20);
        ctx.fillStyle = "#000";
        ctx.fillText(b.name, x + 6, y - 6);
      } else if (!b.matched && !b.detecting) {
        ctx.font      = "12px sans-serif";
        ctx.fillStyle = "rgba(255,255,255,0.7)";
        ctx.fillText("No match", x + 4, y - 6);
      }

      // Glow effect on match
      if (b.matched) {
        ctx.shadowColor = "#00e5a0";
        ctx.shadowBlur  = 14;
        ctx.strokeStyle = "#00e5a0";
        ctx.lineWidth   = 2;
        ctx.strokeRect(x, y, w, h);
        ctx.shadowBlur  = 0;
      }
    });
  }, []);

  // ── Capture and POST frame ────────────────────────────────────────────────
  const captureFrame = useCallback(async () => {
    if (!videoRef.current || scanning) return;
    const video = videoRef.current;

    // Draw detecting boxes (yellow) before sending
    setBoxes(prev => prev.map(b => ({ ...b, detecting: true, matched: false })));
    setScanning(true);

    const canvas = document.createElement("canvas");
    canvas.width  = video.videoWidth  || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext("2d");
    ctx.filter = "contrast(1.15) brightness(1.05) saturate(1.1)";
    ctx.drawImage(video, 0, 0);
    ctx.filter = "none";
    const b64 = canvas.toDataURL("image/jpeg", 0.9).split(",")[1];

    try {
      const res  = await fetch(`${API}/face/recognize-frame`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${user.token}` },
        body: JSON.stringify({ image_b64: b64, subject: subject || null }),
      });
      const data = await res.json();
      const faces = data.faces || [];

      // Update bounding boxes with server result
      setBoxes(faces.map(f => ({ ...f.box, matched: f.matched, name: f.name, detecting: false })));
      drawBoxes(faces.map(f => ({ ...f.box, matched: f.matched, name: f.name })));

      const now = Date.now();
      for (const face of faces) {
        if (!face.matched) continue;
        const name = face.name;

        // Client-side cooldown check
        if (cooldowns.current[name] && now < cooldowns.current[name]) continue;
        cooldowns.current[name] = now + COOLDOWN_MS;

        const time = new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
        setMarked(prev => [{ name, time }, ...prev]);
        setLastSeen(name);
        setTimeout(() => setLastSeen(null), 2500);
      }
    } catch {
      // silent — keep scanning
    } finally {
      setScanning(false);
    }
  }, [scanning, drawBoxes, user.token]);

  // ── Camera control ────────────────────────────────────────────────────────
  const startCamera = async () => {
    setError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      streamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;
      setRunning(true);
      intervalRef.current = setInterval(captureFrame, POLL_MS);
    } catch {
      setError("Camera access denied. Please allow camera in browser settings.");
    }
  };

  const stopCamera = () => {
    clearInterval(intervalRef.current);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setRunning(false); setScanning(false); setBoxes([]);
    cooldowns.current = {};
  };

  useEffect(() => () => stopCamera(), []);

  // Load subjects from assigned students (use first student's year/dept as reference)
  useEffect(() => {
    fetch(`${API}/users/merged?faculty_name=${encodeURIComponent(user.name)}`)
      .then(r => r.json())
      .then(students => {
        if (!Array.isArray(students) || students.length === 0) return;
        // Use the most common year in the group
        const s = students.find(s => s.year && s.department) || students[0];
        if (s?.year && s?.department) {
          const subj = getSubjects(s.year, s.department).map(x => x.name);
          setSubjects(subj);
          if (subj.length > 0) setSubject(subj[0]);
        }
      })
      .catch(() => {});
  }, []);

  // Redraw boxes whenever they change
  useEffect(() => { if (boxes.length) drawBoxes(boxes); }, [boxes, drawBoxes]);

  return (
    <div>
      <div className="page-title">Take Attendance</div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>

        {/* ── Camera panel ─────────────────────────────────────────────────── */}
        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
            <div style={{ fontWeight: 600, fontSize: 15 }}>Live Camera</div>
            {running && (
              <button onClick={stopCamera} style={{
                padding: "5px 14px", borderRadius: 6, fontSize: 12,
                background: "transparent", border: "1px solid rgba(255,255,255,0.2)",
                color: "rgba(255,255,255,0.6)", cursor: "pointer",
                transition: "all 0.2s",
              }}
                onMouseEnter={e => { e.target.style.borderColor = "rgba(255,255,255,0.5)"; e.target.style.color = "#fff"; }}
                onMouseLeave={e => { e.target.style.borderColor = "rgba(255,255,255,0.2)"; e.target.style.color = "rgba(255,255,255,0.6)"; }}>
                Stop Camera
              </button>
            )}
          </div>
          <div style={{ fontSize: 12, color: "var(--text2)", marginBottom: 14 }}>{today}</div>

          {error && <div className="error-msg" style={{ marginBottom: 12 }}>{error}</div>}

          {/* Video + overlay */}
          <div style={{ position: "relative", marginBottom: 14, borderRadius: 10, overflow: "hidden", background: "#000", minHeight: 220 }}>
            <video ref={videoRef} autoPlay playsInline muted style={{
              width: "100%", display: "block", borderRadius: 10,
              border: running ? "2px solid var(--accent)" : "2px solid var(--border)",
              transition: "border-color 0.3s",
            }} />

            {/* Bounding box overlay canvas */}
            <canvas ref={canvasRef} style={{
              position: "absolute", inset: 0,
              width: "100%", height: "100%",
              pointerEvents: "none",
            }} />

            {/* Corner scanner brackets when running but no boxes */}
            {running && boxes.length === 0 && (
              <div style={{ position: "absolute", inset: 16, pointerEvents: "none" }}>
                {[["0 auto auto 0","top left"],["0 0 auto auto","top right"],["auto auto 0 0","bottom left"],["auto 0 0 auto","bottom right"]].map(([pos, label]) => {
                  const [t,r,b,l] = pos.split(" ");
                  return (
                    <div key={label} style={{
                      position: "absolute", top: t, right: r, bottom: b, left: l,
                      width: 22, height: 22,
                      borderTop:    (t === "0") ? "2px solid rgba(0,229,160,0.5)" : "none",
                      borderBottom: (b === "0") ? "2px solid rgba(0,229,160,0.5)" : "none",
                      borderLeft:   (l === "0") ? "2px solid rgba(0,229,160,0.5)" : "none",
                      borderRight:  (r === "0") ? "2px solid rgba(0,229,160,0.5)" : "none",
                    }} />
                  );
                })}
              </div>
            )}

            {/* Radar sweep line */}
            {running && (
              <div style={{
                position: "absolute", left: 0, right: 0, height: 2,
                background: "linear-gradient(90deg, transparent, rgba(0,229,160,0.6), transparent)",
                animation: "radarSweep 2.5s linear infinite",
                pointerEvents: "none",
              }} />
            )}

            {/* Pulse badge — glows brighter during POST */}
            {running && (
              <div style={{
                position: "absolute", top: 10, left: 10,
                display: "flex", alignItems: "center", gap: 6,
                background: "rgba(0,0,0,0.65)", padding: "4px 10px", borderRadius: 20, fontSize: 11,
              }}>
                <span style={{
                  width: 7, height: 7, borderRadius: "50%",
                  background: scanning ? "#fff" : "#ef4444",
                  boxShadow: scanning ? "0 0 10px #fff, 0 0 20px #fff" : "0 0 4px #ef4444",
                  display: "inline-block",
                  animation: scanning ? "none" : "blink 1s infinite",
                  transition: "all 0.1s",
                }} />
                <span style={{ color: "#fff" }}>{scanning ? "Processing…" : "Scanning"}</span>
              </div>
            )}

            {/* Last-seen banner */}
            {lastSeen && (
              <div style={{
                position: "absolute", bottom: 10, left: 10, right: 10,
                background: "rgba(0,229,160,0.92)", padding: "7px 14px",
                borderRadius: 8, fontSize: 13, fontWeight: 700, color: "#000",
                textAlign: "center", animation: "fadeInUp 0.3s ease",
              }}>
                ✓ {lastSeen} marked present
              </div>
            )}

            {!running && (
              <div style={{
                position: "absolute", inset: 0,
                display: "flex", alignItems: "center", justifyContent: "center",
                color: "var(--text2)", fontSize: 13,
              }}>
                Camera off
              </div>
            )}
          </div>

          <style>{`
            @keyframes radarSweep { 0%{top:0} 100%{top:100%} }
            @keyframes blink      { 0%,100%{opacity:1} 50%{opacity:0.2} }
            @keyframes fadeInUp   { from{opacity:0;transform:translateY(6px)} to{opacity:1;transform:translateY(0)} }
          `}</style>

          {!running && (
            <button className="btn btn-primary" style={{ width: "100%", padding: "12px", fontSize: 14 }}
              onClick={startCamera}>
              📷 Start Camera
            </button>
          )}

          {running && (
            <div style={{ fontSize: 11, color: "var(--text2)", textAlign: "center", marginTop: 8 }}>
              Scanning every {POLL_MS / 1000}s · marked once per hour slot · resets next class
            </div>
          )}
        </div>

        {/* ── Marked Present list ───────────────────────────────────────────── */}
        <div className="card" style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
            <div style={{ fontWeight: 600, fontSize: 15 }}>Marked Present</div>
            <span style={{
              background: "var(--accent-dim)", color: "var(--accent)",
              border: "1px solid var(--accent-mid)", borderRadius: 20,
              padding: "2px 12px", fontSize: 12, fontWeight: 600,
            }}>
              {marked.length} students
            </span>
          </div>

          {marked.length === 0 ? (
            <div className="empty-state" style={{ flex: 1 }}>
              <span className="empty-state-icon">👤</span>
              <span>No students recognised yet.</span>
              <span style={{ fontSize: 12 }}>Students appear here as they are detected.</span>
            </div>
          ) : (
            <div style={{ flex: 1, overflowY: "auto" }}>
              {marked.map((m, i) => (
                <div key={i} style={{
                  display: "flex", justifyContent: "space-between", alignItems: "center",
                  padding: "10px 0",
                  borderBottom: i < marked.length - 1 ? "1px solid var(--border)" : "none",
                  animation: i === 0 ? "fadeInUp 0.3s ease" : "none",
                }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <div style={{
                      width: 34, height: 34, borderRadius: "50%",
                      background: "var(--accent-dim)", border: "1px solid var(--accent-mid)",
                      display: "flex", alignItems: "center", justifyContent: "center",
                      fontSize: 12, fontWeight: 700, color: "var(--accent)", flexShrink: 0,
                    }}>
                      {m.name.split(" ").map(w => w[0]).join("").slice(0, 2)}
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 600, color: "var(--text0)" }}>{m.name}</div>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontSize: 11, color: "var(--text2)", fontFamily: "var(--font-mono)" }}>{m.time}</span>
                    <span className="badge present">Present</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}