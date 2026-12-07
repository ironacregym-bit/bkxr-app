import { useEffect, useRef, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const DISMISS_KEY = "iron_acre_a2hs_dismissed_until";

function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function isIOS() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function dismissed() {
  try { return Number(localStorage.getItem(DISMISS_KEY) || 0) > Date.now(); }
  catch (error) { console.warn("[install] Could not read prompt preference", error); return false; }
}

function rememberDismissal(days: number) {
  try { localStorage.setItem(DISMISS_KEY, String(Date.now() + days * 86400000)); }
  catch (error) { console.warn("[install] Could not save prompt preference", error); }
}

export default function AddToHomeScreen({ enabled, onVisibilityChange }: { enabled: boolean; onVisibilityChange: (visible: boolean) => void }) {
  const [prompt, setPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [android, setAndroid] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [show, setShow] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [error, setError] = useState("");
  const [manual, setManual] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setIos(isIOS());
    setAndroid(/android/i.test(navigator.userAgent));
    setInstalled(isStandalone());
    const beforeInstall = (event: Event) => {
      event.preventDefault();
      setPrompt(event as BeforeInstallPromptEvent);
    };
    const appInstalled = () => {
      setInstalled(true); setShow(false); setPrompt(null);
    };
    window.addEventListener("beforeinstallprompt", beforeInstall);
    window.addEventListener("appinstalled", appInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", beforeInstall);
      window.removeEventListener("appinstalled", appInstalled);
    };
  }, []);

  useEffect(() => {
    if (!enabled || installed || dismissed() || (!ios && !android && !prompt && !manual)) {
      setShow(false);
      return;
    }
    const timer = window.setTimeout(() => setShow(true), 500);
    return () => window.clearTimeout(timer);
  }, [enabled, installed, ios, android, prompt, manual]);

  useEffect(() => {
    onVisibilityChange(show);
    return () => onVisibilityChange(false);
  }, [show, onVisibilityChange]);

  useEffect(() => {
    if (!show) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !installing) {
        event.preventDefault();
        setShow(false);
        rememberDismissal(14);
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const buttons = Array.from(dialogRef.current.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
      if (!buttons.length) return;
      if (event.shiftKey && document.activeElement === buttons[0]) { event.preventDefault(); buttons[buttons.length - 1].focus(); }
      else if (!event.shiftKey && document.activeElement === buttons[buttons.length - 1]) { event.preventDefault(); buttons[0].focus(); }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => { document.removeEventListener("keydown", onKeyDown); previous?.focus(); };
  }, [show, installing]);

  function close() {
    setShow(false);
    rememberDismissal(14);
  }

  async function install() {
    if (!prompt || installing) return;
    setInstalling(true);
    setError("");
    try {
      await prompt.prompt();
      await prompt.userChoice;
      setPrompt(null);
      setShow(false);
      rememberDismissal(14);
    } catch (err) {
      console.error("[install] Failed to open install prompt", err);
      setError("Could not open the install prompt. Use your browser's install menu instead.");
      setManual(true);
      setPrompt(null);
    } finally {
      setInstalling(false);
    }
  }

  if (!show || installed || !enabled) return null;
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="install-title" style={{ position: "fixed", inset: 0, zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center", padding: 18, background: "rgba(0,0,0,.7)" }}>
      <div ref={dialogRef} className="futuristic-card p-4" style={{ width: "100%", maxWidth: 430 }}>
        <img src="/icons/icon-192.png" alt="" width={56} height={56} style={{ borderRadius: 14 }} />
        <div className="ia-kicker mt-3">Install app</div>
        <h2 id="install-title" className="mt-2">Add Iron Acre to your home screen</h2>
        <p className="text-dim">{ios
          ? "In Safari, tap Share, then Add to Home Screen. Open the installed app to enable notifications."
          : prompt ? "Install Iron Acre for quick access and a full-screen experience."
          : "Open your browser menu and choose Install app or Add to Home screen."}</p>
        {error && <p role="alert" className="ia-inline-note-error">{error}</p>}
        <div className="d-grid gap-2">
          {!ios && prompt && <button type="button" className="ia-btn ia-btn-primary" onClick={() => void install()} disabled={installing}>{installing ? "Opening install…" : "Install Iron Acre"}</button>}
          <button type="button" className="ia-btn ia-btn-muted" onClick={close}>Not now</button>
        </div>
      </div>
    </div>
  );
}
