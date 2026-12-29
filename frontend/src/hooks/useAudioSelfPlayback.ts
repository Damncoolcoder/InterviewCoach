import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Records local-only voice answer playback in browser memory using MediaRecorder.
 * Audio never leaves the device and Blob URLs are revoked automatically on unmount.
 */
export function useAudioSelfPlayback() {
  const supported = typeof window !== "undefined" && "MediaRecorder" in window;
  const [recordingAudio, setRecordingAudio] = useState(false);
  const [recordingsByTurn, setRecordingsByTurn] = useState<Record<number, string>>({});

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const urlsRef = useRef<string[]>([]);
  const turnRef = useRef<number>(1);

  const stopRecordingAudio = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      try {
        recorderRef.current.stop();
      } catch {
        // Ignore stop errors
      }
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setRecordingAudio(false);
  }, []);

  const startRecordingAudio = useCallback(
    async (turnIndex: number) => {
      if (!supported || !navigator.mediaDevices?.getUserMedia) return;
      stopRecordingAudio();
      turnRef.current = turnIndex;
      chunksRef.current = [];
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        streamRef.current = stream;
        const recorder = new MediaRecorder(stream);
        recorderRef.current = recorder;

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            chunksRef.current.push(ev.data);
          }
        };

        recorder.onstop = () => {
          if (chunksRef.current.length > 0) {
            const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
            const url = URL.createObjectURL(blob);
            urlsRef.current.push(url);
            const tIdx = turnRef.current;
            setRecordingsByTurn((prev) => ({ ...prev, [tIdx]: url }));
          }
          chunksRef.current = [];
        };

        recorder.start();
        setRecordingAudio(true);
      } catch {
        setRecordingAudio(false);
      }
    },
    [stopRecordingAudio, supported]
  );

  useEffect(() => {
    return () => {
      stopRecordingAudio();
      urlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      urlsRef.current = [];
    };
  }, [stopRecordingAudio]);

  return {
    supported,
    recordingAudio,
    recordingsByTurn,
    startRecordingAudio,
    stopRecordingAudio,
  };
}
