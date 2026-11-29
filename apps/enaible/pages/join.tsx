import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { signIn, signOut } from "next-auth/react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const storageKey = "enaible-pending-invitation";

export default function JoinPage() {
  const router = useRouter();
  const [token, setToken] = useState("");
  const [user, setUser] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    const supplied = fragment.get("token");
    if (window.location.hash) {
      if (supplied && fragment.getAll("token").length === 1 && /^[A-Za-z0-9_-]{43}$/.test(supplied)) sessionStorage.setItem(storageKey, supplied);
      else sessionStorage.removeItem(storageKey);
    }
    if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
    setToken(sessionStorage.getItem(storageKey) || "");
    void fetch("/api/auth/me").then(async (response) => {
      if (response.status === 401) return;
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load your account.");
      setUser(data.user.email);
    }).catch((e) => setError(e instanceof Error ? e.message : "Could not load your account."));
  }, []);

  async function signInAgain() {
    setBusy(true); setError("");
    try {
      if (user) await signOut({ redirect: false });
      await signIn("google", { callbackUrl: "/join" });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start Google sign-in.");
      setBusy(false);
    }
  }

  async function accept() {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/organizations/accept-invitation", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not accept invitation.");
      sessionStorage.removeItem(storageKey);
      setToken("");
      await router.push("/");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not accept invitation.");
      setBusy(false);
    }
  }

  return <main className="mx-auto max-w-xl space-y-6 p-6">
    <Link href="/" className="text-sm text-primary">Back to dashboard</Link>
    <Card><CardHeader><CardTitle>Join an organisation</CardTitle>
      <CardDescription>Sign in with the Google account whose email was invited. Links expire after seven days and can be used once.</CardDescription></CardHeader>
      <CardContent className="space-y-4">
        {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
        {!token ? <p className="text-sm">No valid invitation link found. Ask an organisation administrator for a new link.</p> : <>
          <p className="text-sm">{user ? `Currently signed in as ${user}.` : "You are not signed in."} A fresh Google sign-in is required before accepting.</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={busy} onClick={() => void signInAgain()}>Sign in with invited Google account</Button>
            {user && <Button type="button" variant="outline" disabled={busy} onClick={() => void accept()}>Accept invitation</Button>}
          </div>
        </>}
      </CardContent>
    </Card>
  </main>;
}
