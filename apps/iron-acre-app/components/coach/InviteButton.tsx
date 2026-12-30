import { useState } from "react";
import { UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Clients create their own accounts, so adding one means sharing the registration link. */
export default function InviteButton() {
  const [message, setMessage] = useState("");

  async function copy() {
    const link = `${window.location.origin}/iron-acre/register`;
    try {
      await navigator.clipboard.writeText(link);
      setMessage("Invite link copied. Send it to your client.");
    } catch {
      setMessage(`Copy this link: ${link}`);
    }
  }

  return (
    <div className="text-right">
      <Button onClick={copy}><UserPlus className="h-4 w-4" aria-hidden="true" />Invite client</Button>
      <p role="status" className="mt-1 text-xs text-muted-foreground">{message}</p>
    </div>
  );
}
