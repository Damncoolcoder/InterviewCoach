import { useCallback, useEffect, useRef, useState } from "react";
import {
  FaceLandmarker,
  FilesetResolver,
  PoseLandmarker,
} from "@mediapipe/tasks-vision";
import type { BodyLanguageSummary } from "../types";

// Bundled locally in frontend/public/mediapipe/ to guarantee exact 0.10.35 WASM match & offline reliability
const LOCAL_WASM_ROOT = "/mediapipe/wasm";
const LOCAL_FACE_MODEL = "/mediapipe/models/face_landmarker.task";
const LOCAL_POSE_MODEL = "/mediapipe/models/pose_landmarker_lite.task";
const CDN_FACE_MODEL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
const CDN_POSE_MODEL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";

export const BODY_LANGUAGE_DISCLAIMER =
  "Rough practice signals estimated locally in your browser — not a judgement of confidence. Video never leaves your device.";

export type TrackingStatus = "off" | "loading" | "tracking" | "no_face" | "camera_only";

interface RunningStats {
  samples: number;
  eyeContactFrames: number;
  headMoveSum: number;
  headMoveCount: number;
  postureUprightFrames: number;
  postureFrames: number;
  fidgetEvents: number;
  lastFidgetMs: number;
  prevNose: { x: number; y: number } | null;
  prevLeftWrist: { x: number; y: number } | null;
  prevRightWrist: { x: number; y: number } | null;
}

function emptyStats(): RunningStats {
  return {
    samples: 0,
    eyeContactFrames: 0,
    headMoveSum: 0,
    headMoveCount: 0,
    postureUprightFrames: 0,
    postureFrames: 0,
    fidgetEvents: 0,
    lastFidgetMs: 0,
    prevNose: null,
    prevLeftWrist: null,
    prevRightWrist: null,
  };
}

function buildSummary(s: RunningStats): BodyLanguageSummary {
  const eyePct = s.samples > 0 ? Number(((s.eyeContactFrames / s.samples) * 100).toFixed(1)) : 0;
  const avgHeadMove =
    s.headMoveCount > 0 ? Number((s.headMoveSum / s.headMoveCount).toFixed(3)) : 0;
  const headLabel =
    s.headMoveCount === 0
      ? "Not measured"
      : avgHeadMove < 0.08
      ? "Steady"
      : avgHeadMove < 0.18
      ? "Moderate"
      : "Frequent movement";

  const posturePct =
    s.postureFrames > 0
      ? Number(((s.postureUprightFrames / s.postureFrames) * 100).toFixed(1))
      : 0;
  const postureLabel =
    s.postureFrames === 0
      ? "Not measured"
      : posturePct >= 75
      ? "Mostly upright"
      : posturePct >= 50
      ? "Slight lean / tilt"
      : "Frequent slouch / tilt";

  const fidgetLabel =
    s.samples === 0
      ? "Not measured"
      : s.fidgetEvents <= 2
      ? "Calm"
      : s.fidgetEvents <= 6
      ? "Occasional"
      : "Frequent";

  return {
    samples_count: s.samples,
    eye_contact_pct: eyePct,
    head_movement_score: avgHeadMove,
    head_movement_label: headLabel,
    posture_upright_pct: posturePct,
    posture_label: postureLabel,
    hand_fidget_events: s.fidgetEvents,
    hand_fidget_label: fidgetLabel,
    disclaimer: BODY_LANGUAGE_DISCLAIMER,
  };
}

async function resolveModelPath(localUrl: string, cdnUrl: string): Promise<string> {
  try {
    const res = await fetch(localUrl, { method: "HEAD" });
    if (res.ok) return localUrl;
  } catch {
    // Fallback to CDN
  }
  return cdnUrl;
}

async function createFaceLandmarkerSafe(
  vision: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>,
  modelPath: string
): Promise<{ instance: FaceLandmarker; delegate: "GPU" | "CPU" }> {
  try {
    const instance = await FaceLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: modelPath, delegate: "GPU" },
      runningMode: "VIDEO",
      numFaces: 1,
      outputFaceBlendshapes: true,
    });
    return { instance, delegate: "GPU" };
  } catch {
    const instance = await FaceLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: modelPath, delegate: "CPU" },
      runningMode: "VIDEO",
      numFaces: 1,
      outputFaceBlendshapes: true,
    });
    return { instance, delegate: "CPU" };
  }
}

async function createPoseLandmarkerSafe(
  vision: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>,
  modelPath: string
): Promise<PoseLandmarker> {
  try {
    return await PoseLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: modelPath, delegate: "GPU" },
      runningMode: "VIDEO",
      numPoses: 1,
    });
  } catch {
    return await PoseLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: modelPath, delegate: "CPU" },
      runningMode: "VIDEO",
      numPoses: 1,
    });
  }
}

export function useBodyLanguage(enabled: boolean) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [loadingModels, setLoadingModels] = useState(false);
  const [trackingStatus, setTrackingStatus] = useState<TrackingStatus>("off");
  const [delegateUsed, setDelegateUsed] = useState<"GPU" | "CPU" | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [showOverlay, setShowOverlay] = useState(true);
  const [summary, setSummary] = useState<BodyLanguageSummary>(() =>
    buildSummary(emptyStats())
  );

  const statsRef = useRef<RunningStats>(emptyStats());
  const streamRef = useRef<MediaStream | null>(null);
  const faceLandmarkerRef = useRef<FaceLandmarker | null>(null);
  const poseLandmarkerRef = useRef<PoseLandmarker | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastSampleMsRef = useRef<number>(0);
  const lastTimestampMsRef = useRef<number>(0);
  const lastVideoTimeRef = useRef<number>(-1);
  const activeRef = useRef<boolean>(false);
  const overlayRef = useRef<boolean>(true);

  overlayRef.current = showOverlay;

  const stopCamera = useCallback(() => {
    activeRef.current = false;
    setCameraActive(false);
    setLoadingModels(false);
    setTrackingStatus("off");
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    if (canvasRef.current) {
      const ctx = canvasRef.current.getContext("2d");
      ctx?.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    }
  }, []);

  const startCamera = useCallback(async () => {
    if (!enabled) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        "Webcam API is unavailable in this browser context. Open http://localhost:5173 in Google Chrome."
      );
      return;
    }

    setCameraError(null);
    setLoadingModels(true);
    setTrackingStatus("loading");

    // 1. Open local webcam stream first (with fallback constraints so any USB/laptop cam works)
    let stream: MediaStream;
    try {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 400 }, facingMode: "user" },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
    } catch (err) {
      setLoadingModels(false);
      setTrackingStatus("off");
      const msg = err instanceof Error ? err.message : "Permission denied";
      setCameraError(
        `Could not open webcam (${msg}). Allow camera permission in Chrome (and close other apps using the camera), then click Enable Webcam.`
      );
      return;
    }

    streamRef.current = stream;

    // Attach to <video> element and wait until frames are ready
    const videoEl = videoRef.current;
    if (videoEl) {
      videoEl.srcObject = stream;
      videoEl.muted = true;
      videoEl.playsInline = true;
      try {
        if (videoEl.readyState < 2) {
          await new Promise<void>((resolve) => {
            const onLoaded = () => {
              videoEl.removeEventListener("loadedmetadata", onLoaded);
              resolve();
            };
            videoEl.addEventListener("loadedmetadata", onLoaded);
            window.setTimeout(resolve, 1500);
          });
        }
        await videoEl.play();
      } catch {
        // Ignore autoplay promise interruption; user already clicked Enable Webcam
      }
    }

    activeRef.current = true;
    setCameraActive(true);

    // 2. Load local MediaPipe Face & Pose landmarkers (GPU with automatic CPU fallback)
    try {
      if (!faceLandmarkerRef.current || !poseLandmarkerRef.current) {
        const vision = await FilesetResolver.forVisionTasks(LOCAL_WASM_ROOT);
        const [facePath, posePath] = await Promise.all([
          resolveModelPath(LOCAL_FACE_MODEL, CDN_FACE_MODEL),
          resolveModelPath(LOCAL_POSE_MODEL, CDN_POSE_MODEL),
        ]);

        if (!faceLandmarkerRef.current) {
          const faceRes = await createFaceLandmarkerSafe(vision, facePath);
          faceLandmarkerRef.current = faceRes.instance;
          setDelegateUsed(faceRes.delegate);
        }
        if (!poseLandmarkerRef.current) {
          try {
            poseLandmarkerRef.current = await createPoseLandmarkerSafe(vision, posePath);
          } catch (poseErr) {
            console.warn("PoseLandmarker unavailable; continuing with Face tracking:", poseErr);
          }
        }
      }
    } catch (err) {
      // Keep the camera preview alive even if MediaPipe fails to load
      setLoadingModels(false);
      setTrackingStatus("camera_only");
      setCameraError(
        `Camera is ON, but MediaPipe tracking could not start (${
          err instanceof Error ? err.message : "init failed"
        }). Refresh the page or try Google Chrome.`
      );
      return;
    }

    setLoadingModels(false);
    setTrackingStatus("no_face");
    lastVideoTimeRef.current = -1;

    const processLoop = () => {
      if (!activeRef.current) return;
      const now = performance.now();

      // Sample at ~6 FPS (~160ms) to keep CPU cool alongside voice recognition
      if (now - lastSampleMsRef.current >= 160) {
        const video = videoRef.current;
        const canvas = canvasRef.current;

        if (
          video &&
          video.readyState >= 2 &&
          video.videoWidth > 0 &&
          video.videoHeight > 0 &&
          video.currentTime !== lastVideoTimeRef.current
        ) {
          lastSampleMsRef.current = now;
          lastVideoTimeRef.current = video.currentTime;

          // Strictly monotonic integer timestamp required by MediaPipe VIDEO mode
          const ts = Math.max(Math.floor(now), lastTimestampMsRef.current + 1);
          lastTimestampMsRef.current = ts;

          const s = statsRef.current;
          let faceResult = null;
          let poseResult = null;

          try {
            faceResult = faceLandmarkerRef.current?.detectForVideo(video, ts);
          } catch (e) {
            console.warn("Face detectForVideo frame skipped:", e);
          }
          try {
            poseResult = poseLandmarkerRef.current?.detectForVideo(video, ts);
          } catch (e) {
            console.warn("Pose detectForVideo frame skipped:", e);
          }

          const ctx = canvas?.getContext("2d");
          if (canvas && ctx) {
            if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
              canvas.width = video.videoWidth;
              canvas.height = video.videoHeight;
            }
            ctx.clearRect(0, 0, canvas.width, canvas.height);
          }

          // Face landmarks -> Eye contact + Head movement
          const faceLm = faceResult?.faceLandmarks?.[0];
          if (faceLm && faceLm.length > 454) {
            s.samples += 1;
            setTrackingStatus("tracking");

            const nose = faceLm[1];
            const leftCheek = faceLm[234];
            const rightCheek = faceLm[454];
            const forehead = faceLm[10];
            const chin = faceLm[152];
            const leftEye = faceLm[33];
            const rightEye = faceLm[263];

            const faceWidth = Math.max(0.01, Math.abs(rightCheek.x - leftCheek.x));
            const faceHeight = Math.max(0.01, Math.abs(chin.y - forehead.y));
            const midX = (leftCheek.x + rightCheek.x) / 2;
            const midY = (forehead.y + chin.y) / 2;

            const yawOffset = Math.abs(nose.x - midX) / faceWidth;
            const pitchOffset = Math.abs(nose.y - midY) / faceHeight;

            let gazeCentered = true;
            const blendCategories = faceResult?.faceBlendshapes?.[0]?.categories;
            if (blendCategories && blendCategories.length > 0) {
              const lookup = new Map(blendCategories.map((c) => [c.categoryName, c.score]));
              const maxLookAway = Math.max(
                lookup.get("eyeLookOutLeft") ?? 0,
                lookup.get("eyeLookOutRight") ?? 0,
                lookup.get("eyeLookInLeft") ?? 0,
                lookup.get("eyeLookInRight") ?? 0,
                lookup.get("eyeLookDownLeft") ?? 0,
                lookup.get("eyeLookDownRight") ?? 0,
                lookup.get("eyeLookUpLeft") ?? 0,
                lookup.get("eyeLookUpRight") ?? 0
              );
              gazeCentered = maxLookAway < 0.5;
            }

            const lookingAtCamera = yawOffset < 0.18 && pitchOffset < 0.24 && gazeCentered;
            if (lookingAtCamera) {
              s.eyeContactFrames += 1;
            }

            const eyeDist = Math.max(
              0.01,
              Math.hypot(rightEye.x - leftEye.x, rightEye.y - leftEye.y)
            );
            if (s.prevNose) {
              const dist = Math.hypot(nose.x - s.prevNose.x, nose.y - s.prevNose.y) / eyeDist;
              s.headMoveSum += Math.min(dist, 1.5);
              s.headMoveCount += 1;
            }
            s.prevNose = { x: nose.x, y: nose.y };

            if (ctx && canvas && overlayRef.current) {
              ctx.fillStyle = lookingAtCamera ? "#10b981" : "#f59e0b";
              for (const pt of [nose, leftEye, rightEye]) {
                ctx.beginPath();
                ctx.arc(pt.x * canvas.width, pt.y * canvas.height, 4.5, 0, Math.PI * 2);
                ctx.fill();
              }
            }
          } else {
            setTrackingStatus("no_face");
          }

          // Pose landmarks -> Posture alignment + Hand fidgeting
          const poseLm = poseResult?.landmarks?.[0];
          if (poseLm && poseLm.length > 16) {
            const pNose = poseLm[0];
            const lShoulder = poseLm[11];
            const rShoulder = poseLm[12];
            const lWrist = poseLm[15];
            const rWrist = poseLm[16];

            const shouldersVisible =
              (lShoulder.visibility ?? 1) > 0.4 && (rShoulder.visibility ?? 1) > 0.4;
            if (shouldersVisible) {
              s.postureFrames += 1;
              const shoulderWidth = Math.max(
                0.05,
                Math.hypot(rShoulder.x - lShoulder.x, rShoulder.y - lShoulder.y)
              );
              const tiltRatio = Math.abs(lShoulder.y - rShoulder.y) / shoulderWidth;
              const shoulderMidY = (lShoulder.y + rShoulder.y) / 2;
              const neckClearance = (shoulderMidY - pNose.y) / shoulderWidth;

              const upright = tiltRatio < 0.15 && neckClearance > 0.25;
              if (upright) {
                s.postureUprightFrames += 1;
              }

              if (ctx && canvas && overlayRef.current) {
                ctx.strokeStyle = upright ? "#10b981" : "#f59e0b";
                ctx.lineWidth = 3;
                ctx.beginPath();
                ctx.moveTo(lShoulder.x * canvas.width, lShoulder.y * canvas.height);
                ctx.lineTo(rShoulder.x * canvas.width, rShoulder.y * canvas.height);
                ctx.stroke();
              }
            }

            const nowWall = Date.now();
            let fidgetDetected = false;
            const checkWrist = (
              wrist: { x: number; y: number; visibility?: number },
              prev: { x: number; y: number } | null
            ): { x: number; y: number } | null => {
              if ((wrist.visibility ?? 0) < 0.5) return null;
              if (ctx && canvas && overlayRef.current) {
                ctx.fillStyle = "#3b82f6";
                ctx.beginPath();
                ctx.arc(wrist.x * canvas.width, wrist.y * canvas.height, 5, 0, Math.PI * 2);
                ctx.fill();
              }
              const nearFace = Math.hypot(wrist.x - pNose.x, wrist.y - pNose.y) < 0.18;
              const fastMove =
                prev !== null && Math.hypot(wrist.x - prev.x, wrist.y - prev.y) > 0.11;
              if (nearFace || fastMove) {
                fidgetDetected = true;
              }
              return { x: wrist.x, y: wrist.y };
            };

            s.prevLeftWrist = checkWrist(lWrist, s.prevLeftWrist);
            s.prevRightWrist = checkWrist(rWrist, s.prevRightWrist);

            if (fidgetDetected && nowWall - s.lastFidgetMs >= 1600) {
              s.fidgetEvents += 1;
              s.lastFidgetMs = nowWall;
            }
          }

          if (s.samples > 0 && (s.samples % 2 === 0 || s.samples === 1)) {
            setSummary(buildSummary(s));
          }
        }
      }

      rafRef.current = requestAnimationFrame(processLoop);
    };

    rafRef.current = requestAnimationFrame(processLoop);
  }, [enabled]);

  const getLatestSummary = useCallback((): BodyLanguageSummary | null => {
    if (statsRef.current.samples === 0) return null;
    return buildSummary(statsRef.current);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
      faceLandmarkerRef.current?.close();
      poseLandmarkerRef.current?.close();
      faceLandmarkerRef.current = null;
      poseLandmarkerRef.current = null;
    };
  }, [stopCamera]);

  return {
    videoRef,
    canvasRef,
    cameraActive,
    loadingModels,
    trackingStatus,
    delegateUsed,
    cameraError,
    showOverlay,
    setShowOverlay,
    summary,
    startCamera,
    stopCamera,
    getLatestSummary,
  };
}
