import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

type Role = "administrator" | "operator" | "approver" | "read_only";
type Member = { userId: string; email: string | null; role: string };
type Invitation = { id: string; email: string; role: Role; expiresAt: string };
const roles: Role[] = ["read_only", "operator", "approver", "administrator"];
const label = (role: string) => role.replace("_", " ");

export default function OrganizationMembers() {
  const router = useRouter();
  const [members, setMembers] = useState<Member[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [uid, setUid] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("read_only");
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    const [accountResponse, response] = await Promise.all([fetch("/api/auth/me"), fetch("/api/organizations/members")]);
    if (accountResponse.status === 401) { await router.replace("/login"); return; }
    const [account, data] = await Promise.all([accountResponse.json(), response.json()]);
    if (!accountResponse.ok || !response.ok) throw new Error(data.error || account.error || "Could not load members.");
    setUid(account.user.uid); setMembers(data.members); setInvitations(data.invitations);
  }, [router]);
  useEffect(() => { void load().catch((e) => setError(e instanceof Error ? e.message : "Could not load members.")); }, [load]);

  async function action(body: unknown) {
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/organizations/members", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not update members.");
      try { await load(); }
      catch { setError("The change was saved, but the member list could not be refreshed."); }
      return result;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update members.");
      return null;
    } finally { setBusy(false); }
  }

  async function invite(event: FormEvent) {
    event.preventDefault();
    if (role === "administrator" && !window.confirm("Administrators can manage members, organisation settings, integrations and invoice data. Continue?")) return;
    setLink("");
    const result = await action({ action: "invite", invitation: { email, role } });
    if (result) {
      setLink(`${window.location.origin}/join#token=${encodeURIComponent(result.token)}`);
      setEmail("");
      setNotice("Share this link privately with the invited person. It will not be shown again.");
    }
  }

  return <main className="mx-auto max-w-3xl space-y-6 p-6">
    <Link href="/organization-settings" className="text-sm text-primary">Back to organisation settings</Link>
    <h1 className="text-3xl font-semibold">Members and access</h1>
    {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
    {notice && <p role="status" className="text-sm text-primary">{notice}</p>}
    <Card><CardHeader><CardTitle>Invite a member</CardTitle><CardDescription>Share a one-time link privately. Only the invited verified Google email can accept it; links expire in seven days.</CardDescription></CardHeader>
      <CardContent><form onSubmit={invite} className="space-y-3">
        <label className="block text-sm" htmlFor="email">Google account email<Input id="email" type="email" maxLength={254} required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label className="block text-sm" htmlFor="role">Role<select id="role" className="mt-1 block w-full rounded-md border border-input bg-background p-2 capitalize" value={role} onChange={(e) => setRole(e.target.value as Role)}>{roles.map((item) => <option key={item} value={item}>{label(item)}</option>)}</select></label>
        <p className="text-sm text-muted-foreground">Read-only is the least-privileged default and currently has no invoice or workout data access. Operators can read workout drafts; approvers can also publish them. Invoice access is limited to owners and administrators. Administrators can manage non-owner members and integrations.</p>
        <Button type="submit" disabled={busy}>Create invitation</Button>
      </form>
      {link && <label className="mt-4 block text-sm" htmlFor="invitation-link">Copy this link now<Input id="invitation-link" readOnly value={link} onFocus={(e) => e.currentTarget.select()} /></label>}
      </CardContent>
    </Card>
    <Card><CardHeader><CardTitle>Members</CardTitle><CardDescription>Owners cannot be removed or reassigned here. Your own role cannot be changed here.</CardDescription></CardHeader>
      <CardContent className="space-y-3">{members.map((member) => <div key={member.userId} className="space-y-2 rounded-md border border-border p-3 text-sm">
        <p className="break-all font-medium">{member.email || member.userId}{member.userId === uid ? " (you)" : ""}</p>
        {member.userId !== uid && roles.includes(member.role as Role) ? <div className="flex flex-wrap gap-2">
          <label>Role <select className="rounded-md border border-input bg-background p-2 capitalize" value={member.role} disabled={busy} onChange={(e) => {
            const nextRole = e.target.value as Role;
            if (nextRole === "administrator" && !window.confirm("Administrators can manage members, integrations and invoice data. Continue?")) return;
            void action({ action: "role", userId: member.userId, role: nextRole });
          }}>{roles.map((item) => <option key={item} value={item}>{label(item)}</option>)}</select></label>
          <Button type="button" variant="outline" disabled={busy} onClick={() => { if (window.confirm("Remove this member from the organisation?")) void action({ action: "remove", userId: member.userId }); }}>Remove</Button>
        </div> : <p className="capitalize text-muted-foreground">{label(member.role)}</p>}
      </div>)}</CardContent>
    </Card>
    <Card><CardHeader><CardTitle>Pending invitations</CardTitle><CardDescription>Revoke a link if it was shared incorrectly. Expired links cannot be accepted.</CardDescription></CardHeader>
      <CardContent className="space-y-3">{invitations.length === 0 && <p className="text-sm text-muted-foreground">No pending invitations.</p>}
        {invitations.map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3 text-sm">
          <div><p className="break-all">{item.email}</p><p className="capitalize text-muted-foreground">{label(item.role)} · expires {item.expiresAt.slice(0, 10)} UTC</p></div>
          <Button type="button" variant="outline" disabled={busy} onClick={() => { if (window.confirm("Revoke this invitation?")) void action({ action: "revoke", invitationId: item.id }); }}>Revoke</Button>
        </div>)}
      </CardContent>
    </Card>
  </main>;
}
