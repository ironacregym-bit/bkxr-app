import { useState } from "react";
import useSWR from "swr";
import { useSession } from "next-auth/react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

type Message = { id: string; sender: "coach" | "member"; text: string; createdAt: string };
const fetcher = async (url: string) => {
  const response = await fetch(url);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || "Unable to load messages");
  return body as { messages: Message[] };
};

export default function CoachConversation({ memberId, staff = false }: { memberId?: string; staff?: boolean }) {
  const { data: session } = useSession();
  const email = session?.user?.email?.trim().toLowerCase();
  const url = `/api/community/chat${memberId ? `?memberId=${encodeURIComponent(memberId)}` : ""}`;
  const { data, error, mutate } = useSWR(email ? [url, email] : null, ([path]: [string, string]) => fetcher(path), { refreshInterval: 15000 });
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");

  async function send(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setFailure("");
    try {
      const response = await fetch("/api/community/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...(memberId ? { memberId } : {}), text }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Unable to send message");
      setText("");
      await mutate();
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "Unable to send message");
    } finally {
      setBusy(false);
    }
  }

  if (error) return <p role="alert" className="text-sm text-destructive">{error.message}</p>;
  if (!data) return <p className="text-sm text-muted-foreground">Loading messages…</p>;
  return <section className="rounded-xl border border-border bg-card p-4 text-card-foreground">
    <div className="grid max-h-[55vh] gap-3 overflow-y-auto" aria-live="polite">
      {data.messages.length === 0 && <p className="text-sm text-muted-foreground">No messages yet. Say hello!</p>}
      {data.messages.map((message) => {
        const own = staff ? message.sender === "coach" : message.sender === "member";
        return <div key={message.id} className={`max-w-[85%] rounded-2xl p-3 ${own ? "ml-auto bg-primary text-primary-foreground" : "bg-muted text-foreground"}`}>
          <div className="text-xs opacity-80">{message.sender === "coach" ? "Coach" : "Member"} · {new Date(message.createdAt).toLocaleString("en-GB")}</div>
          <p className="mb-0 whitespace-pre-wrap break-words">{message.text}</p>
        </div>;
      })}
    </div>
    <form onSubmit={send} className="mt-4 grid gap-2">
      <label htmlFor="coach-message" className="text-sm font-semibold">Message</label>
      <Textarea id="coach-message" value={text} onChange={(event) => setText(event.target.value)} maxLength={2000} rows={3} required />
      {failure && <p role="alert" className="text-sm text-destructive">{failure}</p>}
      <Button type="submit" className="justify-self-end" disabled={busy || !text.trim()}>{busy ? "Sending…" : "Send message"}</Button>
    </form>
  </section>;
}
