import { useCallback, useEffect, useRef, useState } from "react";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives?: number;
  lang: string;
  onaudiostart?: (() => void) | null;
  onspeechstart?: (() => void) | null;
  onspeechend?: (() => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  }
}

export type SpeechStatus = "idle" | "starting" | "audio_ready" | "hearing_speech";

export interface VoiceHookOptions {
  enabled: boolean;
  strictBrisk: boolean;
  maxAnswerSeconds: number;
  maxAnswerWords: number;
  interruptMessage: string;
  onTranscriptUpdate: (fullText: string) => void;
  onInterrupted?: (reason: string) => void;
}

export function useVoiceInterview({
  enabled,
  strictBrisk,
  maxAnswerSeconds,
  maxAnswerWords,
  interruptMessage,
  onTranscriptUpdate,
  onInterrupted,
}: VoiceHookOptions) {
  const ttsSupported = typeof window !== "undefined" && "speechSynthesis" in window;
  const sttSupported =
    typeof window !== "undefined" &&
    Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [speechStatus, setSpeechStatus] = useState<SpeechStatus>("idle");
  const [muted, setMuted] = useState(false);
  const [speechRate, setSpeechRate] = useState<number>(strictBrisk ? 1.08 : 1.0);
  const [recognitionLang, setRecognitionLang] = useState<string>("en-IN");
  const [interimText, setInterimText] = useState("");
  const [speakingSeconds, setSpeakingSeconds] = useState(0);
  const [longPauseCount, setLongPauseCount] = useState(0);
  const [wasInterrupted, setWasInterrupted] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const restartTimerRef = useRef<number | null>(null);
  const speakFallbackTimerRef = useRef<number | null>(null);
  const committedTextRef = useRef<string>("");
  const listeningRef = useRef<boolean>(false);
  const startMsRef = useRef<number>(0);
  const lastSpeechMsRef = useRef<number>(0);
  const hasSpokenRef = useRef<boolean>(false);
  const interruptedRef = useRef<boolean>(false);
  const onTranscriptRef = useRef(onTranscriptUpdate);
  const onInterruptedRef = useRef(onInterrupted);

  onTranscriptRef.current = onTranscriptUpdate;
  onInterruptedRef.current = onInterrupted;

  const clearRestartTimer = useCallback(() => {
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  }, []);

  const stopSpeaking = useCallback(() => {
    if (speakFallbackTimerRef.current !== null) {
      window.clearTimeout(speakFallbackTimerRef.current);
      speakFallbackTimerRef.current = null;
    }
    if (!ttsSupported) return;
    window.speechSynthesis.cancel();
    setIsSpeaking(false);
  }, [ttsSupported]);

  const speakText = useCallback(
    (text: string, onDone?: () => void) => {
      if (!ttsSupported || muted || !text.trim()) {
        onDone?.();
        return;
      }
      stopSpeaking();
      let doneCalled = false;
      const finish = () => {
        if (doneCalled) return;
        doneCalled = true;
        if (speakFallbackTimerRef.current !== null) {
          window.clearTimeout(speakFallbackTimerRef.current);
          speakFallbackTimerRef.current = null;
        }
        setIsSpeaking(false);
        onDone?.();
      };

      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "en-US";
      utterance.rate = speechRate;
      utterance.onstart = () => setIsSpeaking(true);
      utterance.onend = finish;
      utterance.onerror = finish;

      // Chrome sometimes drops SpeechSynthesisUtterance.onend — add generous safety fallback
      const estimatedMs = Math.max(4000, Math.min(20000, (text.length / 10) * 1000));
      speakFallbackTimerRef.current = window.setTimeout(finish, estimatedMs);

      window.speechSynthesis.speak(utterance);
    },
    [ttsSupported, muted, speechRate, stopSpeaking]
  );

  const stopListening = useCallback(() => {
    clearRestartTimer();
    listeningRef.current = false;
    setIsListening(false);
    setSpeechStatus("idle");
    setInterimText("");
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      rec.onend = null;
      rec.onerror = null;
      rec.onresult = null;
      try {
        rec.stop();
      } catch {
        try {
          rec.abort();
        } catch {
          // Ignore already-stopped errors
        }
      }
    }
  }, [clearRestartTimer]);

  const triggerBriskInterrupt = useCallback(
    (reason: string) => {
      if (interruptedRef.current) return;
      interruptedRef.current = true;
      setWasInterrupted(true);
      stopListening();
      speakText(interruptMessage);
      onInterruptedRef.current?.(reason);
    },
    [interruptMessage, speakText, stopListening]
  );

  const startListening = useCallback(
    (existingDraft = "") => {
      if (!enabled) return;
      if (!sttSupported) {
        setVoiceError(
          "Live speech-to-text is unavailable in this browser. Open this URL in regular Google Chrome or Microsoft Edge, or type your answer below."
        );
        return;
      }

      stopSpeaking();
      stopListening();
      setVoiceError(null);
      interruptedRef.current = false;
      setWasInterrupted(false);

      const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!Ctor) return;

      committedTextRef.current = existingDraft.trim();
      startMsRef.current = Date.now();
      lastSpeechMsRef.current = Date.now();
      hasSpokenRef.current = Boolean(existingDraft.trim());
      listeningRef.current = true;
      setIsListening(true);
      setSpeechStatus("starting");

      const createAndRun = () => {
        if (!listeningRef.current || interruptedRef.current) return;
        const recognition = new Ctor();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.maxAlternatives = 1;
        recognition.lang = recognitionLang;

        recognition.onaudiostart = () => {
          setSpeechStatus("audio_ready");
        };

        recognition.onspeechstart = () => {
          setSpeechStatus("hearing_speech");
        };

        recognition.onspeechend = () => {
          if (listeningRef.current) setSpeechStatus("audio_ready");
        };

        recognition.onresult = (event: SpeechRecognitionEventLike) => {
          const now = Date.now();
          if (hasSpokenRef.current && now - lastSpeechMsRef.current >= 2000) {
            setLongPauseCount((c) => c + 1);
          }
          lastSpeechMsRef.current = now;
          hasSpokenRef.current = true;
          setSpeechStatus("hearing_speech");

          let finalChunk = "";
          let interimChunk = "";
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const result = event.results[i];
            const text = result[0]?.transcript || "";
            if (result.isFinal) {
              finalChunk += text + " ";
            } else {
              interimChunk += text;
            }
          }

          if (finalChunk.trim()) {
            committedTextRef.current = [committedTextRef.current, finalChunk.trim()]
              .filter(Boolean)
              .join(" ");
          }

          const combined = [committedTextRef.current, interimChunk.trim()]
            .filter(Boolean)
            .join(" ");

          setInterimText(interimChunk.trim());
          onTranscriptRef.current(combined);

          if (strictBrisk && combined) {
            const words = combined.trim().split(/\s+/).length;
            if (words > maxAnswerWords) {
              triggerBriskInterrupt(
                `Exceeded ${maxAnswerWords}-word consulate brevity limit (${words} words).`
              );
            }
          }
        };

        recognition.onerror = (ev: SpeechRecognitionErrorEventLike) => {
          if (ev.error === "no-speech" || ev.error === "aborted") {
            return;
          }
          if (ev.error === "network") {
            setVoiceError(
              "Speech recognition blocked ('network' error). Embedded/IDE preview browsers do not support Chrome's Speech API — open this URL directly in regular Google Chrome or Microsoft Edge."
            );
            stopListening();
            return;
          }
          if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
            setVoiceError(
              "Microphone permission was denied. Click the lock/mic icon in Chrome's address bar to Allow microphone access, then click Start Voice Answer."
            );
            stopListening();
            return;
          }
          if (ev.error === "audio-capture") {
            setVoiceError(
              "No working microphone detected (audio-capture). Check Windows mic input or close other apps holding your mic."
            );
            stopListening();
            return;
          }
          setVoiceError(`Voice recognition error: ${ev.error}`);
        };

        recognition.onend = () => {
          if (listeningRef.current && !interruptedRef.current) {
            // Defer restart by 150ms so Chrome finishes tearing down the prior recognition session cleanly
            clearRestartTimer();
            restartTimerRef.current = window.setTimeout(() => {
              createAndRun();
            }, 150);
          } else {
            setIsListening(false);
            setSpeechStatus("idle");
          }
        };

        recognitionRef.current = recognition;
        try {
          recognition.start();
        } catch (err) {
          setVoiceError(
            err instanceof Error ? err.message : "Could not start microphone recognition."
          );
          stopListening();
        }
      };

      createAndRun();
    },
    [
      clearRestartTimer,
      enabled,
      maxAnswerWords,
      recognitionLang,
      sttSupported,
      stopListening,
      stopSpeaking,
      strictBrisk,
      triggerBriskInterrupt,
    ]
  );

  const resetTurnVoiceMetrics = useCallback(() => {
    stopListening();
    committedTextRef.current = "";
    hasSpokenRef.current = false;
    interruptedRef.current = false;
    setInterimText("");
    setSpeakingSeconds(0);
    setLongPauseCount(0);
    setWasInterrupted(false);
    setVoiceError(null);
  }, [stopListening]);

  // Live timer & F-1 Visa max-duration interruption while listening
  useEffect(() => {
    if (!isListening) return;
    const interval = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - startMsRef.current) / 1000);
      setSpeakingSeconds(elapsed);

      if (strictBrisk && elapsed >= maxAnswerSeconds) {
        triggerBriskInterrupt(`Reached ${maxAnswerSeconds}s consulate answer limit.`);
      }
    }, 500);
    return () => window.clearInterval(interval);
  }, [isListening, strictBrisk, maxAnswerSeconds, triggerBriskInterrupt]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopListening();
      stopSpeaking();
    };
  }, [stopListening, stopSpeaking]);

  return {
    ttsSupported,
    sttSupported,
    isSpeaking,
    isListening,
    speechStatus,
    muted,
    setMuted,
    speechRate,
    setSpeechRate,
    recognitionLang,
    setRecognitionLang,
    interimText,
    speakingSeconds,
    longPauseCount,
    wasInterrupted,
    voiceError,
    speakText,
    stopSpeaking,
    startListening,
    stopListening,
    resetTurnVoiceMetrics,
  };
}
