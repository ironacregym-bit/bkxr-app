import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import MemberAvatar from "./MemberAvatar";

export type Client = {
  email: string;
  name: string;
  image: string | null;
  status: "active" | "trial" | "inactive";
  sessions7d: number;
  sessions30d: number;
  lastSessionAt: string | null;
  hasPlan: boolean;
};

const STATUS = {
  active: { label: "Active", className: "border-transparent bg-emerald-600/15 text-emerald-700 dark:text-emerald-300" },
  trial: { label: "Trial", className: "border-transparent bg-accent text-accent-foreground" },
  inactive: { label: "Inactive", className: "border-transparent bg-muted text-muted-foreground" },
};

function lastSession(at: string | null) {
  if (!at) return "None in 30 days";
  const days = Math.floor((Date.now() - Date.parse(at)) / 86_400_000);
  return days < 1 ? "Today" : days === 1 ? "Yesterday" : `${days} days ago`;
}

export default function ClientsTable({ clients }: { clients: Client[] }) {
  return (
    <div className="rounded-xl border border-border bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Client</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Last session</TableHead>
            <TableHead className="text-right">Last 7 days</TableHead>
            <TableHead className="text-right">Last 30 days</TableHead>
            <TableHead>Plan</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {clients.map((client) => (
            <TableRow key={client.email}>
              <TableCell>
                <Link href={`/admin/members/${encodeURIComponent(client.email)}`} className="flex items-center gap-3 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <MemberAvatar name={client.name} image={client.image} />
                  <span className="min-w-0">
                    <span className="block font-semibold text-foreground">{client.name}</span>
                    <span className="block text-xs text-muted-foreground">{client.email}</span>
                  </span>
                </Link>
              </TableCell>
              <TableCell><Badge className={cn(STATUS[client.status].className)}>{STATUS[client.status].label}</Badge></TableCell>
              <TableCell className="whitespace-nowrap">{lastSession(client.lastSessionAt)}</TableCell>
              <TableCell className="text-right tabular-nums">{client.sessions7d}</TableCell>
              <TableCell className="text-right tabular-nums">{client.sessions30d}</TableCell>
              <TableCell className="whitespace-nowrap">
                {client.hasPlan ? "Assigned" : <span className="font-semibold text-primary">Needs programming</span>}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
