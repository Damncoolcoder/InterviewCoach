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
  lang: string;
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
  const [muted, setMuted] = useState(false);
  const [speechRate, setSpeechRate] = useState<number>(strictBrisk ? 1.08 : 1.0);
  const [interimText, setInterimText] = useState("");
  const [speakingSeconds, setSpeakingSeconds] = useState(0);
  const [longPauseCount, setLongPauseCount] = useState(0);
  const [wasInterrupted, setWasInterrupted] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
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

  const stopSpeaking = useCallback(() => {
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
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "en-US";
      utterance.rate = speechRate;
      utterance.onstart = () => setIsSpeaking(true);
      utterance.onend = () => {
        setIsSpeaking(false);
        onDone?.();
      };
      utterance.onerror = () => {
        setIsSpeaking(false);
        onDone?.();
      };
      window.speechSynthesis.speak(utterance);
    },
    [ttsSupported, muted, speechRate]
  );

  const stopListening = useCallback(() => {
    listeningRef.current = false;
    setIsListening(false);
    setInterimText("");
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore already-stopped errors
      }
      recognitionRef.current = null;
    }
  }, []);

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
          "Speech recognition is unavailable in this browser. Open InterviewCoach in Google Chrome or Edge, or type your answer below."
        );
        return;
      }

      stopSpeaking();
      setVoiceError(null);
      interruptedRef.current = false;
      setWasInterrupted(false);

      const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!Ctor) return;

      const recognition = new Ctor();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = "en-US";

      committedTextRef.current = existingDraft.trim();
      startMsRef.current = Date.now();
      lastSpeechMsRef.current = Date.now();
      hasSpokenRef.current = Boolean(existingDraft.trim());
      listeningRef.current = true;
      setIsListening(true);

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        const now = Date.now();
        if (hasSpokenRef.current && now - lastSpeechMsRef.current >= 2000) {
          setLongPauseCount((c) => c + 1);
        }
        lastSpeechMsRef.current = now;
        hasSpokenRef.current = true;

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
        if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
          setVoiceError(
            "Microphone permission was denied. Allow microphone access in Chrome or type your answer."
          );
          stopListening();
        } else {
          setVoiceError(`Voice recognition note: ${ev.error}`);
        }
      };

      recognition.onend = () => {
        // Chrome automatically ends continuous recognition after brief silence; restart cleanly if still active
        if (listeningRef.current && !interruptedRef.current) {
          try {
            recognition.start();
          } catch {
            listeningRef.current = false;
            setIsListening(false);
          }
        } else {
          setIsListening(false);
        }
      };

      recognitionRef.current = recognition;
      try {
        recognition.start();
      } catch (err) {
        setVoiceError(
          err instanceof Error ? err.message : "Could not start microphone recognition."
        );
        listeningRef.current = false;
        setIsListening(false);
      }
    },
    [enabled, maxAnswerWords, sttSupported, stopListening, stopSpeaking, strictBrisk, triggerBriskInterrupt]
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
        triggerBriskInterrupt(
          `Reached ${maxAnswerSeconds}s consulate answer limit.`
        );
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
    muted,
    setMuted,
    speechRate,
    setSpeechRate,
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
