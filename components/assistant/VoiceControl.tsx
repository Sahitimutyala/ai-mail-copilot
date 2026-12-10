"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useAgent, useCopilotKit } from "@copilotkit/react-core/v2";

/**
 * Voice input + spoken replies for the assistant, using the browser's
 * built-in Web Speech API (free, no API key — works in Chrome and Edge).
 *
 * Flow: click the mic → speak → when you pause, the transcript is sent to
 * the assistant exactly as if you had typed it. If "Speak replies" is on,
 * the assistant's answer to a voice request is read aloud.
 */

// Minimal typings — the Web Speech recognition API isn't in TS's DOM lib.
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: { transcript: string };
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const ERROR_MESSAGES: Record<string, string> = {
  "not-allowed": "Microphone access was blocked. Allow it in the browser's address bar.",
  "service-not-allowed": "Speech recognition isn't allowed in this browser.",
  "no-speech": "Didn't hear anything — try again.",
  "audio-capture": "No microphone found.",
  network: "Speech recognition needs an internet connection.",
};

/** Pulls plain text out of an assistant message's content. */
function messageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) =>
        part && typeof part === "object" && "text" in part
          ? String((part as { text: unknown }).text ?? "")
          : ""
      )
      .join(" ");
  }
  return "";
}

/** Strips markdown so the speech engine doesn't read out symbols. */
function forSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[*_`#>~]/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

const noopSubscribe = () => () => {};

export function VoiceControl() {
  const { agent } = useAgent();
  const { copilotkit } = useCopilotKit();

  // Server snapshot is false; the client re-checks after hydration, so the
  // server and first client render match (no hydration mismatch).
  const supported = useSyncExternalStore(
    noopSubscribe,
    () => getRecognitionCtor() !== null,
    () => false
  );
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [speakReplies, setSpeakReplies] = useState(true);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const speakRepliesRef = useRef(speakReplies);
  useEffect(() => {
    speakRepliesRef.current = speakReplies;
    if (!speakReplies) window.speechSynthesis?.cancel();
  }, [speakReplies]);

  // Stop listening / speaking if the panel unmounts.
  useEffect(() => {
    return () => {
      recognitionRef.current?.abort();
      window.speechSynthesis?.cancel();
    };
  }, []);

  const speak = useCallback((text: string) => {
    const synth = window.speechSynthesis;
    const clean = forSpeech(text);
    if (!synth || !clean) return;
    synth.cancel();
    synth.speak(new SpeechSynthesisUtterance(clean));
  }, []);

  const send = useCallback(
    async (text: string) => {
      const before = agent.messages.length;
      agent.addMessage({ id: crypto.randomUUID(), role: "user", content: text });
      try {
        await copilotkit.runAgent({ agent });
      } catch (err) {
        console.error("VoiceControl: runAgent failed", err);
        return;
      }
      if (!speakRepliesRef.current) return;
      // Read out the assistant's text produced by this run (skip tool calls).
      const reply = agent.messages
        .slice(before)
        .filter((m) => m.role === "assistant")
        .map((m) => messageText(m.content))
        .filter(Boolean)
        .join(" ");
      speak(reply);
    },
    [agent, copilotkit, speak]
  );

  const stop = useCallback(() => {
    recognitionRef.current?.stop();
  }, []);

  const start = useCallback(() => {
    const Ctor = getRecognitionCtor();
    if (!Ctor) return;
    window.speechSynthesis?.cancel(); // don't transcribe our own voice
    setError(null);
    setInterim("");

    const rec = new Ctor();
    rec.lang = navigator.language || "en-US";
    rec.interimResults = true;
    rec.continuous = false; // stop automatically when the user pauses

    let finalText = "";
    rec.onresult = (e) => {
      let partial = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript;
        else partial += r[0].transcript;
      }
      setInterim((finalText + partial).trim());
    };
    rec.onerror = (e) => {
      if (e.error !== "aborted") {
        setError(ERROR_MESSAGES[e.error] ?? `Voice error: ${e.error}`);
      }
    };
    rec.onend = () => {
      setListening(false);
      setInterim("");
      recognitionRef.current = null;
      const text = finalText.trim();
      if (text) void send(text);
    };

    recognitionRef.current = rec;
    rec.start();
    setListening(true);
  }, [send]);

  if (!supported) {
    return (
      <div className="border-b border-zinc-200 px-4 py-2 text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
        🎤 Voice needs Chrome or Edge.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5 border-b border-zinc-200 px-4 py-2 dark:border-zinc-800">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={listening ? stop : start}
          className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium transition ${
            listening
              ? "animate-pulse bg-red-600 text-white"
              : "bg-indigo-600 text-white hover:bg-indigo-700"
          }`}
          title={listening ? "Stop listening" : "Speak to the assistant"}
          aria-pressed={listening}
        >
          🎤 {listening ? "Listening… (click to stop)" : "Speak"}
        </button>
        <label className="flex cursor-pointer items-center gap-1.5 text-xs text-zinc-600 select-none dark:text-zinc-400">
          <input
            type="checkbox"
            checked={speakReplies}
            onChange={(e) => setSpeakReplies(e.target.checked)}
          />
          Speak replies
        </label>
      </div>
      {interim && (
        <p className="text-sm text-zinc-600 italic dark:text-zinc-300">
          “{interim}”
        </p>
      )}
      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}
