// Show the exact proposed membership action before a human approves it.
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Proposal = {
  state: string;
  expiresAt: number;
  action: { action: string; userId?: string; role?: string; invitation?: { email: string; role: string } };
  target?: { email: string | null; role: string } | null;
};

export default function McpApproval() {
  const router = useRouter();
  const id = typeof router.query.id === "string" ? router.query.id : "";
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [error, setError] = useState("");
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!id) return;
    let active = true;
    fetch(`/api/mcp/proposals/${encodeURIComponent(id)}`)
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Could not load proposal.");
        if (active) setProposal(result);
      })
      .catch((e: unknown) => { if (active) setError(e instanceof Error ? e.message : "Could not load proposal."); });
    return () => { active = false; };
  }, [id]);
  async function approve() {
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/mcp/proposals/${encodeURIComponent(id)}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ approve: true }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not approve proposal.");
      if (result.invitationToken) setLink(`${window.location.origin}/join#token=${encodeURIComponent(result.invitationToken)}`);
      setDone(true);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not approve proposal."); }
    finally { setBusy(false); }
  }
  return <main className="mx-auto max-w-2xl space-y-4 p-6">
    <Link href="/organization-members" className="text-sm text-primary">Back to members</Link>
    <h1 className="text-3xl font-semibold">Review Copilot proposal</h1>
    <p className="text-sm text-muted-foreground">Only approve this change if you intended it. Administrators can manage organisation members, integrations and invoice data.</p>
    {error && <p role="alert" className="text-red-500">{error}</p>}
    {proposal && <div className="space-y-2 rounded-md border border-border p-4">
      <p>Action: <strong>{proposal.action.action}</strong></p>
      {proposal.action.invitation && <p>Invite: {proposal.action.invitation.email} as {proposal.action.invitation.role}</p>}
      {proposal.action.userId && <p>Member ID: {proposal.action.userId}</p>}
      {proposal.action.userId && <p>Member when proposed: {proposal.target ? `${proposal.target.email || "No email"} (${proposal.target.role})` : "Not found"}</p>}
      {proposal.action.role && <p>New role: {proposal.action.role}</p>}
      <p>Status: {done ? "completed" : proposal.state}</p>
      <Button type="button" disabled={busy || done || proposal.state !== "pending" || proposal.expiresAt <= Date.now() || (!!proposal.action.userId && !proposal.target)} onClick={() => void approve()}>
        {busy ? "Applying..." : "Approve and apply"}
      </Button>
    </div>}
    {done && <p role="status">Action completed.</p>}
    {link && <label className="block text-sm" htmlFor="invite-link">Share this one-time invitation link privately; it will not be shown again.<Input id="invite-link" readOnly value={link} onFocus={(event) => event.currentTarget.select()} /></label>}
  </main>;
}
