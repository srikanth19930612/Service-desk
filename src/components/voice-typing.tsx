"use client";

import { Mic, Square } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui";
import { RICH_TEXT_INSERT } from "@/lib/rich-text/text";
import { heardText, SPOKEN_LANGUAGES, tidySpoken } from "@/lib/voice-typing";

// The browser's own speech recognition; TypeScript's DOM library does not describe it.
type Heard = { results: ArrayLike<{ 0: { transcript: string } }> };
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: Heard) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};
type SpeechWindow = { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
const recognizer = () => (window as unknown as SpeechWindow).SpeechRecognition ?? (window as unknown as SpeechWindow).webkitSpeechRecognition;
const never = () => () => {};

const MIC_ERRORS: Record<string, string> = {
  "not-allowed": "The browser may not use the microphone. Allow it with the icon beside the address, then try again.",
  "service-not-allowed": "This browser does not allow speech here.",
  "audio-capture": "No microphone was found.",
  "no-speech": "Nothing was heard. Try again.",
  network: "The browser's speech service cannot be reached.",
  "language-not-supported": "This browser does not know that language. Choose another one.",
};
const LANGUAGE_KEY = "voice-typing-language";

/**
 * Phase 445: the technician speaks and the words go into the message of the form around it, at the
 * end. A reply that is still empty starts with `greeting`. Nothing is sent until the form is. Its
 * fields carry no name, so they are never posted.
 */
export function VoiceTyping({ target, greeting }: { target: string; greeting: string | null }) {
  const box = useRef<HTMLDivElement>(null);
  const listening = useRef<Recognition | null>(null);
  const [heard, setHeard] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState(false);
  const canListen = useSyncExternalStore(never, () => Boolean(recognizer()), () => false);
  const saved = useSyncExternalStore(never, () => window.localStorage.getItem(LANGUAGE_KEY), () => null);
  const [picked, setPicked] = useState<string | null>(null);
  const language = picked ?? (SPOKEN_LANGUAGES.some((l) => l.id === saved) ? saved! : SPOKEN_LANGUAGES[0].id);

  useEffect(() => {
    if (!canListen) return;
    const form = box.current?.closest("form");
    // Sending while the microphone is on would leave the last words out: stop, and let them be read first.
    const hold = (e: Event) => {
      if (!listening.current) return;
      e.preventDefault();
      e.stopPropagation();
      listening.current.stop();
      setError("The microphone was still on, so nothing was sent. Read your message, then send it.");
    };
    const clear = () => {
      setTyped(false);
      setError(null);
    };
    form?.addEventListener("submit", hold, true);
    form?.addEventListener("reset", clear);
    return () => {
      form?.removeEventListener("submit", hold, true);
      form?.removeEventListener("reset", clear);
      const r = listening.current;
      listening.current = null;
      r?.abort();
    };
  }, [canListen]);

  const type = (said: string) => {
    const text = tidySpoken(said, language);
    const form = box.current?.closest("form");
    if (!text || !form) return;
    const field = (name: string) => form.querySelector<HTMLInputElement>(`[name="${name}"]`)?.value.trim();
    const start = greeting && field("kind") === "REPLY" && !field(target) ? `${greeting}\n\n` : "";
    form.querySelector(`[data-rich-text="${target}"]`)?.dispatchEvent(new CustomEvent(RICH_TEXT_INSERT, { detail: { text: start + text } }));
    setTyped(true);
  };

  const listen = () => {
    const Recognizer = recognizer();
    if (!Recognizer) return;
    const r = new Recognizer();
    let said = "";
    r.lang = language;
    r.continuous = true;
    r.interimResults = true;
    r.onresult = (e) => {
      said = heardText(Array.from(e.results, (x) => x[0].transcript));
      setHeard(said);
    };
    r.onerror = (e) => {
      if (e.error !== "aborted") setError(MIC_ERRORS[e.error] ?? "The browser stopped listening. Try again.");
    };
    // Also when the browser stops by itself after a silence: what was heard is kept.
    r.onend = () => {
      if (listening.current !== r) return;
      listening.current = null;
      setHeard(null);
      type(said);
    };
    setError(null);
    setTyped(false);
    try {
      r.start();
      listening.current = r;
      setHeard("");
    } catch {
      setError("The microphone could not be started. Try again.");
    }
  };

  if (!canListen) return null;
  const on = heard !== null;
  return (
    <div ref={box} className="space-y-1.5" data-voice-typing>
      <div className="flex flex-wrap items-center gap-2">
        {on ? (
          <Button type="button" variant="danger" onClick={() => listening.current?.stop()}>
            <Square className="mr-1.5 h-4 w-4" aria-hidden /> Stop
          </Button>
        ) : (
          <Button type="button" variant="secondary" onClick={listen}>
            <Mic className="mr-1.5 h-4 w-4" aria-hidden /> Speak
          </Button>
        )}
        <label className="flex items-center gap-1.5 text-xs text-slate-600">
          in
          <select
            aria-label="Spoken language"
            value={language}
            disabled={on}
            onChange={(e) => {
              setPicked(e.target.value);
              window.localStorage.setItem(LANGUAGE_KEY, e.target.value);
            }}
            className="rounded-md border border-slate-300 bg-white px-1.5 py-1 text-xs"
          >
            {SPOKEN_LANGUAGES.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
        <span role="status" className="text-xs text-slate-600">
          {on ? "Listening…" : typed ? "Your words are in the message. Read them before you send." : ""}
        </span>
      </div>
      {on ? (
        <p className="rounded-md bg-slate-50 px-3 py-2 text-sm text-sd-text" data-heard>
          {heard || <span className="text-slate-500">{language.startsWith("en") ? "Say “comma”, “full stop”, “next line” or “new paragraph” for the signs." : "Speak now."}</span>}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      ) : null}
    </div>
  );
}
