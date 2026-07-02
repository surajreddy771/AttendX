import { useEffect, useState, useRef, useCallback } from "react";

const API = "http://localhost:8000";

export default function LiveFeed() {
  const [active, setActive]       = useState(false);
  const [camera, setCamera]       = useState(0);
  const [todayLog, setTodayLog]   = useState([]);
  const [camError, setCamError]   = useState("");
  const [fps, setFps]             = useState(0);
  const [lastSeen, setLastSeen]   = useState([]);   // [{name, conf, color}]

  const videoRef   = useRef(null);
  const canvasRef  = useRef(null);
  const streamRef  = useRef(null);
  const activeRef  = useRef(false);
  const pollRef    = useRef(null);
  const fpsRef     = useRef({ count: 0, last: Date.now() });

  // ── Attendance log polling ──────────────────────────────────────────────────
  useEffect(() => {
    if (active) {
      loadToday();
      pollRef.current = setInterval(loadToday, 5000);
    } else {
      clearInterval(pollRef.current);
    }
    return () => clearInterval(pollRef.current);
  }, [active]);

  const loadToday = () => {
    fetch(`${API}/attendance/today`)
      .then(r => r.json())
      .then(d => setTodayLog(Array.isArray(d) ? d : []))
      .catch(() => {});
  };

  // ── Recognition loop ────────────────────────────────────────────────────────
  const recognitionLoop = useCallback(async () => {
    const video  = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;

    const ctx = canvas.getContext("2d");

    while (activeRef.current) {
      if (video.readyState < 2) {
        await new Promise(r => setTimeout(r, 100));
        continue;
      }

      canvas.width  = video.videoWidth  || 640;
      canvas.height = video.videoHeight || 480;

      // Draw current video frame onto canvas
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      // Capture frame as base64 JPEG
      const b64 = canvas.toDataURL("image/jpeg", 0.7).split(",")[1];

      try {
        const res = await fetch(`${API}/face/recognize-frame`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ image_b64: b64 }),
          signal: AbortSignal.timeout(3000),
        });

        if (res.ok) {
          const data = await res.json();

          // Redraw video frame cleanly
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

          // Draw detections
          const faces = data.faces || [];
          setLastSeen(faces.map(f => ({ name: f.name, conf: f.confidence, color: f.matched ? "#00e5a0" : "#4da6ff" })));

          for (const f of faces) {
            const color = f.matched ? "#00e5a0" : "#4da6ff";
            const { x, y, w, h } = f.box;

            // Box
            ctx.strokeStyle = color;
            ctx.lineWidth   = 2;
            ctx.strokeRect(x, y, w, h);

            // Label background
            const label = f.matched ? `${f.name}  ${f.confidence}%` : "Unknown";
            ctx.font      = "13px IBM Plex Mono, monospace";
            const tw      = ctx.measureText(label).width;
            ctx.fillStyle = color;
            ctx.fillRect(x, y + h - 26, tw + 16, 26);

            // Label text
            ctx.fillStyle = "#000";
            ctx.fillText(label, x + 8, y + h - 9);
          }

          // FPS counter
          fpsRef.current.count++;
          const now = Date.now();
          if (now - fpsRef.current.last >= 1000) {
            setFps(fpsRef.current.count);
            fpsRef.current = { count: 0, last: now };
          }
        }
      } catch { /* timeout or network error — skip frame */ }

      // Wait before next frame (~3 fps to not overload backend)
      await new Promise(r => setTimeout(r, 340));
    }
  }, []);

  // ── Start / stop ────────────────────────────────────────────────────────────
  const startFeed = async () => {
    setCamError("");
    try {
      const constraints = {
        video: {
          deviceId: camera > 0 ? { exact: String(camera) } : undefined,
          width: { ideal: 640 },
          height: { ideal: 480 },
        }
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      activeRef.current = true;
      setActive(true);
      recognitionLoop();
    } catch (e) {
      setCamError("Camera access denied or not available. Check browser permissions.");
    }
  };

  const stopFeed = () => {
    activeRef.current = false;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    setActive(false);
    setLastSeen([]);
    setFps(0);
    // Clear canvas
    const canvas = canvasRef.current;
    if (canvas) canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
  };

  useEffect(() => () => stopFeed(), []);

  const fmtTime = iso => new Date(iso).toLocaleTimeString("en-IN", {
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });

  return (
    <div>
      <div className="page-title">
        {active && <span className="live-dot" />}
        Live recognition feed
      </div>

      <div className="grid-2" style={{ marginBottom: 20, alignItems: "start" }}>

        {/* Camera panel */}
        <div className="card" style={{ padding: 0, overflow: "hidden" }}>

          {/* Controls */}
          <div style={{
            display: "flex", alignItems: "center", gap: 10,
            padding: "12px 16px", borderBottom: "1px solid var(--border)", flexWrap: "wrap",
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flex: 1 }}>
              <label className="input-label" style={{ marginBottom: 0, whiteSpace: "nowrap" }}>
                Camera
              </label>
              <select className="input" style={{ width: 90 }} value={camera}
                onChange={e => setCamera(Number(e.target.value))} disabled={active}>
                <option value={0}>0 — default</option>
                <option value={1}>1</option>
                <option value={2}>2</option>
              </select>
            </div>
            {active ? (
              <button className="btn btn-danger" onClick={stopFeed}>■ Stop</button>
            ) : (
              <button className="btn btn-primary" onClick={startFeed}>▶ Start</button>
            )}
          </div>

          {camError && <div className="error-msg" style={{ margin: "10px 14px" }}>{camError}</div>}

          {/* Video + canvas overlay */}
          <div style={{ position: "relative", background: "#000", minHeight: 340 }}>
            {/* Hidden video element — feeds canvas */}
            <video ref={videoRef} muted playsInline
              style={{ position: "absolute", opacity: 0, width: 1, height: 1, pointerEvents: "none" }} />

            {/* Canvas — shows annotated frames */}
            <canvas ref={canvasRef}
              style={{ width: "100%", display: "block", maxHeight: 480,
                       background: "#000", minHeight: active ? 0 : 340 }} />

            {/* Placeholder when off */}
            {!active && (
              <div style={{
                position: "absolute", inset: 0,
                display: "flex", flexDirection: "column",
                alignItems: "center", justifyContent: "center",
                color: "var(--text2)", fontFamily: "var(--font-mono)", fontSize: 12,
              }}>
                <div style={{
                  width: 64, height: 64, borderRadius: "50%",
                  border: "2px solid var(--border)",
                  display: "flex", alignItems: "center", justifyContent: "center",
                  fontSize: 28, marginBottom: 16,
                }}>📷</div>
                Press Start to begin
              </div>
            )}

            {/* Live badge */}
            {active && (
              <div style={{
                position: "absolute", top: 10, left: 10,
                background: "rgba(0,0,0,0.65)", borderRadius: 4,
                padding: "3px 10px", display: "flex", alignItems: "center", gap: 7,
                fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--accent)",
              }}>
                <span className="live-dot" style={{ width: 5, height: 5 }} />
                LIVE · CAM {camera} · {fps} fps
              </div>
            )}

            {/* Detected names badge */}
            {active && lastSeen.length > 0 && (
              <div style={{
                position: "absolute", bottom: 10, left: 10, right: 10,
                display: "flex", gap: 6, flexWrap: "wrap",
              }}>
                {lastSeen.map((f, i) => (
                  <span key={i} style={{
                    background: "rgba(0,0,0,0.7)", border: `1px solid ${f.color}`,
                    borderRadius: 4, padding: "2px 10px",
                    fontFamily: "var(--font-mono)", fontSize: 11, color: f.color,
                  }}>
                    {f.name}{f.conf ? ` ${f.conf}%` : ""}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div style={{
            padding: "9px 16px", fontSize: 11,
            color: "var(--text2)", borderTop: "1px solid var(--border)",
          }}>
            Green = recognized · Blue = unknown · Attendance logged automatically
          </div>
        </div>

        {/* Today's log */}
        <div className="card">
          <div className="card-title">
            Marked present today ({todayLog.length})
          </div>
          {todayLog.length === 0 ? (
            <div className="empty-state" style={{ padding: "32px 0" }}>
              {active ? "Watching for faces…" : "Start the feed to log attendance"}
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Name</th><th>Time</th><th>Conf.</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {todayLog.map(r => (
                    <tr key={r.id}>
                      <td className="name">{r.user_name}</td>
                      <td className="mono">{fmtTime(r.timestamp)}</td>
                      <td className="mono">{r.confidence != null ? `${r.confidence}%` : "—"}</td>
                      <td>{r.is_late
                        ? <span className="badge late">Late</span>
                        : <span className="badge present">On time</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}