import { useRef, useState, useEffect } from "react";
import { useAuth } from "../context/AuthContext";

const API = "http://localhost:8000";

export default function GiveAttendance() {
  const { user }              = useAuth();
  const [status, setStatus]   = useState("idle"); // idle | streaming | processing | success | error | no_face
  const [message, setMessage] = useState("");
  const [result, setResult]   = useState(null);

  const videoRef  = useRef(null);
  const streamRef = useRef(null);
  const timerRef  = useRef(null);

  useEffect(() => () => stopCamera(), []);

  const startCamera = async () => {
    setStatus("streaming");
    setMessage("");
    setResult(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      streamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;
      // Auto-capture after 2.5s so the camera fully initialises
      timerRef.current = setTimeout(captureAndSubmit, 2500);
    } catch {
      setStatus("error");
      setMessage("Camera access denied. Please allow camera access in your browser settings.");
    }
  };

  const stopCamera = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
  };

  const captureAndSubmit = async () => {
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
    setStatus("processing");
    setMessage("Recognising face…");

    try {
      const res  = await fetch(`${API}/face/recognize-frame`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image_b64: b64 }),
      });
      const data = await res.json();

      // Response: { faces: [{ name, matched, confidence, box }] }
      const faces = data.faces || [];

      if (faces.length === 0) {
        setStatus("no_face");
        setMessage("No face detected. Make sure your face is clearly visible and well-lit.");
        return;
      }

      // Find a face that matches the logged-in user
      const myFace = faces.find(
        f => f.matched && f.name.toLowerCase() === user.name.toLowerCase()
      );

      if (myFace) {
        // Already marked by recognize-frame — just show success
        setStatus("success");
        setResult({
          name:       myFace.name,

          time:       new Date().toLocaleTimeString(),
        });
      } else if (faces.some(f => f.matched)) {
        // A face was detected and matched — but it's a different person
        setStatus("error");
        setMessage(`Face recognised as someone else. Please ensure you are facing the camera directly.`);
      } else {
        // Face detected but no match in known_faces.json
        setStatus("error");
        setMessage(
          "Face not recognised. " +
          (user.role === "student"
            ? "Please ask your admin to enroll your face first."
            : "Ensure your face is enrolled in the system.")
        );
      }
    } catch {
      setStatus("error");
      setMessage("Cannot reach the server. Please check your connection.");
    }
  };

  const reset = () => {
    setStatus("idle");
    setMessage("");
    setResult(null);
  };

  const statusColor = {
    success:    "#22c55e",
    error:      "#ef4444",
    no_face:    "#f59e0b",
    processing: "var(--accent)",
    streaming:  "var(--accent)",
    idle:       "var(--text2)",
  }[status] || "var(--text2)";

  return (
    <div style={{ maxWidth: 500, margin: "0 auto" }}>
      <div className="page-title">Give Attendance</div>

      <div className="card" style={{ textAlign: "center" }}>
        {/* Info row */}
        <div style={{ marginBottom: 20 }}>
          <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 6 }}>
            Marking attendance for:{" "}
            <span style={{ color: "var(--accent)" }}>{user.name}</span>
          </div>
          <div style={{ fontSize: 12, color: "var(--text2)" }}>
            {new Date().toLocaleDateString("en-IN", {
              weekday: "long", day: "numeric", month: "long", year: "numeric",
            })}
          </div>
        </div>

        {/* Camera view */}
        {status === "streaming" && (
          <div style={{ marginBottom: 20, position: "relative" }}>
            <video ref={videoRef} autoPlay playsInline muted
              style={{ width: "100%", maxHeight: 320, borderRadius: 8, background: "#000", display: "block" }} />
            {/* Oval face guide */}
            <div style={{
              position: "absolute", top: "50%", left: "50%",
              transform: "translate(-50%,-50%)",
              width: "42%", height: "62%",
              border: "3px solid var(--accent)", borderRadius: "50%",
              pointerEvents: "none", opacity: 0.75,
            }} />
            <div style={{
              position: "absolute", bottom: 10, left: 0, right: 0,
              textAlign: "center", fontSize: 12, color: "#fff",
              textShadow: "0 1px 4px #000",
            }}>
              Position your face in the oval — capturing shortly…
            </div>
          </div>
        )}

        {/* Processing spinner */}
        {status === "processing" && (
          <div style={{ padding: "32px 0", color: "var(--accent)", fontSize: 13 }}>
            <div style={{
              width: 40, height: 40, border: "3px solid var(--accent)",
              borderTopColor: "transparent", borderRadius: "50%",
              margin: "0 auto 16px",
              animation: "spin 0.8s linear infinite",
            }} />
            <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
            {message}
          </div>
        )}

        {/* Success */}
        {status === "success" && result && (
          <div style={{
            marginBottom: 20, padding: 28,
            background: "rgba(34,197,94,0.08)", border: "2px solid #22c55e",
            borderRadius: 12,
          }}>
            <div style={{ fontSize: 52, marginBottom: 10 }}>✅</div>
            <div style={{ fontSize: 20, fontWeight: 700, color: "#22c55e", marginBottom: 6 }}>
              Attendance Marked!
            </div>
            <div style={{ fontSize: 13, color: "var(--text2)" }}>
              Recorded at {result.time}
  
            </div>
          </div>
        )}

        {/* No face detected */}
        {status === "no_face" && (
          <div style={{
            marginBottom: 20, padding: 20,
            background: "rgba(245,158,11,0.08)", border: "1px solid rgba(245,158,11,0.4)",
            borderRadius: 8,
          }}>
            <div style={{ fontSize: 32, marginBottom: 8 }}>😶</div>
            <div style={{ color: "#f59e0b", fontSize: 13 }}>{message}</div>
          </div>
        )}

        {/* Error */}
        {status === "error" && (
          <div style={{
            marginBottom: 20, padding: 20,
            background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.3)",
            borderRadius: 8,
          }}>
            <div style={{ fontSize: 32, marginBottom: 8 }}>⚠</div>
            <div style={{ color: "#ef4444", fontSize: 13 }}>{message}</div>
            {message.includes("enroll") && (
              <div style={{ fontSize: 11, color: "var(--text2)", marginTop: 8 }}>
                Contact your administrator to enroll your face in the system.
              </div>
            )}
          </div>
        )}

        {/* Idle */}
        {status === "idle" && (
          <div style={{
            marginBottom: 20, padding: 20,
            background: "var(--bg0)", borderRadius: 8,
            color: "var(--text2)", fontSize: 13,
          }}>
            Click the button below to open your camera and mark attendance using face recognition.
          </div>
        )}

        {/* Action buttons */}
        {status === "idle" && (
          <button className="btn btn-primary"
            style={{ width: "100%", padding: "13px", fontSize: 14 }}
            onClick={startCamera}>
            📷 Open Camera &amp; Mark Attendance
          </button>
        )}

        {status === "streaming" && (
          <button className="btn btn-ghost" style={{ width: "100%" }}
            onClick={() => { stopCamera(); reset(); }}>
            Cancel
          </button>
        )}

        {(status === "success" || status === "error" || status === "no_face") && (
          <button className="btn btn-ghost" style={{ width: "100%", marginTop: 8 }}
            onClick={reset}>
            ↺ Try Again
          </button>
        )}
      </div>
    </div>
  );
}