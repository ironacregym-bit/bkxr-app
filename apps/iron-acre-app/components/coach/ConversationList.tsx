import { cn } from "@/lib/utils";
import MemberAvatar from "./MemberAvatar";

export type Conversation = { id: string; email: string; lastMessageAt: string };

export default function ConversationList({ conversations, selected, onSelect }: {
  conversations: Conversation[]; selected: string; onSelect: (id: string) => void;
}) {
  return (
    <ul className="divide-y divide-border overflow-y-auto rounded-xl border border-border bg-card md:max-h-[70vh]">
      {conversations.map((item) => (
        <li key={item.id}>
          <button type="button" aria-pressed={selected === item.id} onClick={() => onSelect(item.id)}
            className={cn("flex w-full items-center gap-3 p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              selected === item.id ? "bg-accent" : "hover:bg-muted")}>
            <MemberAvatar name={item.email} />
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold text-foreground">{item.email}</span>
              <span className="block text-xs text-muted-foreground">
                {item.lastMessageAt ? new Date(item.lastMessageAt).toLocaleString("en-GB") : "No messages yet"}
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
