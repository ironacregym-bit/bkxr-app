import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useSession } from "next-auth/react";

type PushState = {
  supported: boolean;
  subscribed: boolean;
  firestoreHasCurrentDevice: boolean;
  busy: boolean;
  permission: NotificationPermission | "unsupported";
  error: string;
  checked: boolean;
  dismissed: boolean;
  shouldPrompt: boolean;
  subscribe: () => Promise<boolean>;
  refresh: () => Promise<void>;
  dismissPrompt: () => void;
};

const PushContext = createContext<PushState | null>(null);

function applicationKey(value: string) {
  const raw = atob((value + "=".repeat((4 - value.length % 4) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

async function post(path: string, body: object) {
  const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error(`Notification request failed (${response.status})`);
  const data = await response.json();
  if (!data || data.ok !== true) throw new Error("Invalid notification response");
  return data;
}

async function subscriptionStatus(subscription: PushSubscription) {
  const result = await post("/api/notifications/status", { endpoint: subscription.endpoint, subscription: subscription.toJSON() });
  if (typeof result.managed !== "boolean" || typeof result.endpoint_present !== "boolean" || typeof result.subscription_matches !== "boolean") {
    throw new Error("Invalid notification status response");
  }
  return result as { managed: boolean; endpoint_present: boolean; subscription_matches: boolean };
}

function rememberConsent(email: string) {
  try { window.localStorage.setItem(`ia_push_consent:${email}`, "1"); }
  catch (error) { console.warn("[push] Could not save device consent", error); }
}

export async function disconnectPushForSignOut() {
  if (!("serviceWorker" in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration("/");
  const subscription = await registration?.pushManager?.getSubscription();
  if (!subscription) return;
  const endpoint = subscription.endpoint;
  if (!(await subscription.unsubscribe())) throw new Error("Could not disconnect notifications from this device.");
  try {
    await post("/api/notifications/unregister", { endpoint });
  } catch (error) {
    console.error("[push] Could not remove the invalidated subscription", error);
  }
}

export function PushNotificationsProvider({ children }: { children: ReactNode }) {
  const { status, data: session } = useSession();
  const email = session?.user?.email?.trim().toLowerCase() || "";
  const [supported, setSupported] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  const [registered, setRegistered] = useState(false);
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("unsupported");
  const [dismissed, setDismissed] = useState(false);
  const [error, setError] = useState("");
  const generation = useRef(0);
  const subscribing = useRef(false);
  const dismissKey = `ia_push_dismissed:${email}`;

  const refresh = useCallback(async () => {
    const request = ++generation.current;
    setChecked(false);
    setError("");
    if (status !== "authenticated" || !email) {
      setSupported(false); setSubscribed(false); setRegistered(false);
      return;
    }
    const available = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    setSupported(available);
    if (!available) {
      setPermission("unsupported"); setSubscribed(false); setRegistered(false); setChecked(true);
      return;
    }
    setPermission(Notification.permission);
    try {
      setDismissed(window.localStorage.getItem(dismissKey) === "1");
    } catch (storageError) {
      console.warn("[push] Could not read prompt preference", storageError);
      setDismissed(false);
    }
    try {
      await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      const registration = await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      if (request !== generation.current) return;
      let optedIn = false;
      try { optedIn = window.localStorage.getItem(`ia_push_consent:${email}`) === "1"; }
      catch (storageError) { console.warn("[push] Could not read device consent", storageError); }
      if (!subscription && Notification.permission === "granted" && optedIn) {
        const vapid = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
        if (!vapid) throw new Error("Notifications are not configured.");
        subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: applicationKey(vapid) });
        if (request !== generation.current) return;
        await post("/api/notifications/register", { subscription: subscription.toJSON() });
        if (request !== generation.current) return;
      }
      setSubscribed(Boolean(subscription));
      if (!subscription || Notification.permission !== "granted") {
        setRegistered(false);
      } else {
        const result = await subscriptionStatus(subscription);
        if (request !== generation.current) return;
        if (result.managed && !result.subscription_matches) {
          await post("/api/notifications/register", { subscription: subscription.toJSON() });
          if (request !== generation.current) return;
          setRegistered(true);
        } else {
          setRegistered(result.managed === true && result.endpoint_present === true);
        }
        if (result.managed) rememberConsent(email);
      }
    } catch (err) {
      if (request !== generation.current) return;
      console.error("[push] Could not check this device", err);
      setRegistered(false);
      setError("Could not check notification settings. Please try again.");
    } finally {
      if (request === generation.current) setChecked(true);
    }
  }, [status, email, dismissKey]);

  useEffect(() => {
    void refresh();
    return () => { generation.current++; };
  }, [refresh]);

  useEffect(() => {
    const onVisible = () => {
      if (!subscribing.current && document.visibilityState === "visible" && "Notification" in window && Notification.permission !== permission) void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [permission, refresh]);

  const dismissPrompt = useCallback(() => {
    setDismissed(true);
    try { window.localStorage.setItem(dismissKey, "1"); }
    catch (storageError) { console.warn("[push] Could not save prompt preference", storageError); }
  }, [dismissKey]);

  const subscribe = useCallback(async () => {
    if (subscribing.current || status !== "authenticated" || !email) return false;
    subscribing.current = true;
    const request = generation.current;
    setBusy(true);
    setError("");
    try {
      if (!supported) throw new Error("Push notifications are not supported on this device.");
      const vapid = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      if (!vapid) throw new Error("Notifications are not configured.");
      let nextPermission = Notification.permission;
      if (nextPermission === "default") nextPermission = await Notification.requestPermission();
      if (request !== generation.current) return false;
      setPermission(nextPermission);
      if (nextPermission !== "granted") {
        setError(nextPermission === "denied" ? "Notifications are blocked in your device settings." : "Notification permission was not granted.");
        return false;
      }
      const registration = await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      if (request !== generation.current) return false;
      if (subscription) {
        const state = await subscriptionStatus(subscription);
        if (request !== generation.current) return false;
        if (!state.managed) {
          const previousEndpoint = subscription.endpoint;
          if (!(await subscription.unsubscribe())) throw new Error("Could not replace the previous device subscription.");
          subscription = null;
          if (state.endpoint_present) await post("/api/notifications/unregister", { endpoint: previousEndpoint });
        } else if (state.subscription_matches) {
          setSubscribed(true); setRegistered(true);
          rememberConsent(email);
          return true;
        }
      }
      subscription = subscription || await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: applicationKey(vapid) });
      if (request !== generation.current) return false;
      await post("/api/notifications/register", { subscription: subscription.toJSON() });
      if (request !== generation.current) return false;
      setSubscribed(true); setRegistered(true); setDismissed(false);
      rememberConsent(email);
      try { window.localStorage.removeItem(dismissKey); }
      catch (storageError) { console.warn("[push] Could not clear prompt preference", storageError); }
      return true;
    } catch (err) {
      console.error("[push] Could not enable notifications", err);
      if (request === generation.current) {
        setRegistered(false);
        setError(err instanceof Error && (err.message.includes("not supported") || err.message.includes("not configured")) ? err.message : "Could not enable notifications. Please try again.");
      }
      return false;
    } finally {
      subscribing.current = false;
      setBusy(false);
    }
  }, [status, email, supported, dismissKey]);

  const value = useMemo<PushState>(() => ({
    supported, subscribed, firestoreHasCurrentDevice: registered, busy, permission, error,
    checked, dismissed, subscribe, refresh, dismissPrompt,
    shouldPrompt: checked && supported && !dismissed && !registered && permission !== "denied",
  }), [supported, subscribed, registered, busy, permission, error, checked, dismissed, subscribe, refresh, dismissPrompt]);

  return <PushContext.Provider value={value}>{children}</PushContext.Provider>;
}

export function usePushNotifications() {
  const value = useContext(PushContext);
  if (!value) throw new Error("PushNotificationsProvider is missing");
  return value;
}
