import type { CSSProperties, ReactNode } from "react";
import { usePushNotifications } from "./PushNotificationsProvider";
export { usePushNotifications } from "./PushNotificationsProvider";

type Props = {
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
  variant?: "button" | "toast";
  title?: string;
  message?: string;
  hideIfDenied?: boolean;
};

export default function PushSubscribeButton({
  className, style, children, variant = "button", title = "Turn on notifications",
  message = "Get class reminders and gym updates on this device.",
}: Props) {
  const { supported, firestoreHasCurrentDevice, busy, subscribe, permission, error, shouldPrompt, dismissPrompt, checked, refresh } = usePushNotifications();
  if (!checked || !supported || firestoreHasCurrentDevice) return null;
  if (variant === "button") {
    return <>
      {error && <div role="alert" className="ia-inline-note-error">{error}</div>}
      {permission !== "denied" && <button type="button" onClick={() => void subscribe()} disabled={busy} className={className || "ia-btn ia-btn-primary"} style={style}>
        {busy ? "Enabling…" : children || "Enable notifications"}
      </button>}
    </>;
  }
  if (!shouldPrompt) return null;
  return (
    <div role="region" aria-label="Notification setup" className={className} style={{ position: "fixed", left: 16, right: 16, bottom: 88, zIndex: 1200, maxWidth: 460, margin: "0 auto", borderRadius: 20, padding: 18, background: "#1b231c", border: "1px solid rgba(255,255,255,0.12)", boxShadow: "0 18px 48px rgba(0,0,0,0.45)", color: "#fff", ...style }}>
      <div className="ia-kicker mb-2">Iron Acre alerts</div>
      <div className="fw-bold mb-1">{title}</div>
      <p className="text-dim small mb-3">{message}</p>
      {error && <p role="alert" className="ia-inline-note-error">{error}</p>}
      <div className="d-flex flex-wrap gap-2">
        <button type="button" className="ia-btn ia-btn-primary" onClick={() => void subscribe()} disabled={busy}>{busy ? "Enabling…" : "Enable notifications"}</button>
        {error && <button type="button" className="ia-btn ia-btn-muted" disabled={busy} onClick={() => void refresh()}>Retry check</button>}
        <button type="button" className="ia-btn ia-btn-muted" onClick={dismissPrompt}>Not now</button>
      </div>
    </div>
  );
}
