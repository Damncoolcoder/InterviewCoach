import { useState } from "react";
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  Mic,
  ShieldCheck,
} from "lucide-react";
import { useBodyLanguage } from "../hooks/useBodyLanguage";
import { useMicLevel } from "../hooks/useMicLevel";

export function PreFlightCheck() {
  const [open, setOpen] = useState(false);
  const [micTesting, setMicTesting] = useState(false);
  const bodyLang = useBodyLanguage(open);
  const micLevel = useMicLevel(open && micTesting);

  const handleToggleOpen = () => {
    if (open) {
      bodyLang.stopCamera();
      setMicTesting(false);
    }
    setOpen((o) => !o);
  };

  const handleStartBoth = async () => {
    setMicTesting(true);
    await bodyLang.startCamera();
  };

  const handleStopBoth = () => {
    bodyLang.stopCamera();
    setMicTesting(false);
  };

  return (
    <div className="card">
      <div
        className="row-between"
        style={{ cursor: "pointer" }}
        onClick={handleToggleOpen}
      >
        <div className="row-gap">
          <Camera size={18} color="#2563eb" />
          <div>
            <div style={{ fontWeight: 700, fontSize: "0.94rem" }}>
              Pre-Flight Camera & Microphone Check
            </div>
            <div className="subtle">
              Verify framing, lighting, eye-contact tracking & mic volume before starting · 0 API
              calls
            </div>
          </div>
        </div>
        <div className="row-gap">
          <span className="badge badge-success">
            <ShieldCheck size={12} /> 100% On-Device
          </span>
          {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </div>
      </div>

      {open && (
        <div className="stack" style={{ marginTop: 14 }}>
          <div className="row-between">
            <div className="row-gap">
              {bodyLang.cameraActive || micTesting ? (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleStopBoth}
                >
                  <CameraOff size={14} /> Stop Test
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={handleStartBoth}
                  disabled={bodyLang.loadingModels}
                >
                  <Camera size={14} />{" "}
                  {bodyLang.loadingModels ? "Starting..." : "Test Camera & Mic"}
                </button>
              )}

              {bodyLang.trackingStatus === "tracking" && (
                <span className="badge badge-success">
                  <CheckCircle2 size={12} /> Tracking live ({bodyLang.delegateUsed || "Local"})
                </span>
              )}
              {bodyLang.trackingStatus === "no_face" && (
                <span className="badge badge-warn">Center face in camera</span>
              )}
            </div>

            <div className="row-gap">
              <Mic size={14} color="#2563eb" />
              <span className="subtle">Mic level:</span>
              <span className="mic-meter-track">
                <span className="mic-meter-fill" style={{ width: `${micLevel}%` }} />
              </span>
              <span className="subtle" style={{ minWidth: 80 }}>
                {!micTesting
                  ? "Off"
                  : micLevel > 12
                  ? "Good voice!"
                  : "Speak to test"}
              </span>
            </div>
          </div>

          {bodyLang.cameraError && (
            <div className="alert alert-warn" style={{ marginBottom: 0 }}>
              <AlertTriangle size={15} />
              <span>{bodyLang.cameraError}</span>
            </div>
          )}

          <div className="grid-2" style={{ alignItems: "center" }}>
            <div className="video-preview-wrap">
              <video ref={bodyLang.videoRef} autoPlay playsInline muted />
              <canvas ref={bodyLang.canvasRef} />
              {!bodyLang.cameraActive && (
                <div
                  style={{
                    position: "absolute",
                    inset: 0,
                    display: "grid",
                    placeItems: "center",
                    color: "#cbd5e1",
                    fontSize: "0.84rem",
                    textAlign: "center",
                    padding: 16,
                  }}
                >
                  Click &quot;Test Camera &amp; Mic&quot; to check your camera framing, MediaPipe
                  eye-contact dots, and mic level. Video never leaves your device.
                </div>
              )}
            </div>

            <div className="stack" style={{ gap: 10 }}>
              <div className="grid-2" style={{ gap: 8 }}>
                <div className="card-muted">
                  <div className="subtle row-gap" style={{ gap: 4 }}>
                    <Eye size={13} /> Eye Contact
                  </div>
                  <div style={{ fontSize: "1.1rem", fontWeight: 700 }}>
                    {bodyLang.summary.samples_count > 0
                      ? `${bodyLang.summary.eye_contact_pct.toFixed(0)}%`
                      : "—"}
                  </div>
                </div>
                <div className="card-muted">
                  <div className="subtle">Posture</div>
                  <div style={{ fontSize: "1rem", fontWeight: 700 }}>
                    {bodyLang.summary.posture_label}
                  </div>
                </div>
              </div>
              <div className="subtle">
                Green dots on your eyes/nose + green shoulder line mean centered eye contact and
                level posture. Stop the test before starting your session (or it stops
                automatically).
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
