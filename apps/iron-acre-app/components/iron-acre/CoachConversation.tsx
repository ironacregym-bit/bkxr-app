import { useState } from "react";
import useSWR from "swr";
import { useSession } from "next-auth/react";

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

  if (error) return <p role="alert">{error.message}</p>;
  if (!data) return <p>Loading messages…</p>;
  return <section className="ia-tile ia-tile-pad">
    <div className="grid gap-3" aria-live="polite">
      {data.messages.length === 0 && <p className="text-dim">No messages yet. Say hello!</p>}
      {data.messages.map((message) => {
        const own = staff ? message.sender === "coach" : message.sender === "member";
        return <div key={message.id} className={`max-w-[85%] rounded-2xl p-3 ${own ? "ml-auto bg-[#8c3d1c]" : "bg-white/10"}`}>
          <div className="text-xs opacity-70">{message.sender === "coach" ? "Coach" : "Member"} · {new Date(message.createdAt).toLocaleString("en-GB")}</div>
          <p className="mb-0 whitespace-pre-wrap break-words">{message.text}</p>
        </div>;
      })}
    </div>
    <form onSubmit={send} className="mt-4 grid gap-2">
      <label htmlFor="coach-message" className="font-semibold">Message</label>
      <textarea id="coach-message" value={text} onChange={(event) => setText(event.target.value)} maxLength={2000}
        rows={3} className="w-full rounded-xl border border-white/20 bg-black/20 p-3 text-white" required />
      {failure && <p role="alert">{failure}</p>}
      <button className="ia-btn ia-btn-primary" disabled={busy || !text.trim()}>{busy ? "Sending…" : "Send message"}</button>
    </form>
  </section>;
}
