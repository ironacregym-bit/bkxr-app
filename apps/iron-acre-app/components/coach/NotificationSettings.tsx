import { useCallback, useState } from "react";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";

export default function NotificationSettings() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const reenable = useCallback(async () => {
    setBusy(true);
    setMsg(null);
    const fail = (text: string) => setMsg({ ok: false, text });

    try {
      if (!("serviceWorker" in navigator)) return fail("Service Worker not supported in this browser.");
      if (!("Notification" in window) || !("PushManager" in window)) {
        return fail("Push notifications are not supported on this device/browser.");
      }

      const reg = await navigator.serviceWorker.ready;
      let perm = Notification.permission as NotificationPermission;
      if (perm === "default") perm = await Notification.requestPermission();
      if (perm !== "granted") return fail("Notifications permission not granted.");

      const existing = await reg.pushManager.getSubscription();
      if (existing) {
        try {
          await existing.unsubscribe();
        } catch {
          // ignore unsubscribe errors
        }
      }

      const vapidPub = (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "").trim();
      if (!vapidPub) return fail("Missing NEXT_PUBLIC_VAPID_PUBLIC_KEY.");

      const pad = "=".repeat((4 - (vapidPub.length % 4)) % 4);
      const raw = atob((vapidPub + pad).replace(/-/g, "+").replace(/_/g, "/"));
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: Uint8Array.from([...raw].map((c) => c.charCodeAt(0))),
      });

      const resp = await fetch("/api/notifications/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscription: JSON.parse(JSON.stringify(sub)) }),
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw new Error(err?.error || "Failed to register subscription");
      }

      localStorage.setItem("bxkr_vapid_pub", vapidPub);
      setMsg({ ok: true, text: "Notifications re-enabled ✅" });
    } catch (e: any) {
      fail(e?.message || "Failed to re-enable notifications.");
    } finally {
      setBusy(false);
    }
  }, []);

  return (
    <details className="rounded-xl border border-border bg-card p-4">
      <summary className="cursor-pointer font-semibold">Notification settings</summary>
      <p className="mt-3 text-sm text-muted-foreground">Changed device or browser? Re-enable push notifications here.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Link href="/admin/notifications" className={buttonVariants({ variant: "outline" })}>Open notifications</Link>
        <Button onClick={reenable} disabled={busy}>{busy ? "Working…" : "Re-enable notifications"}</Button>
      </div>
      {msg && <p role="status" className={`mt-3 text-sm ${msg.ok ? "text-foreground" : "text-destructive"}`}>{msg.text}</p>}
    </details>
  );
}
