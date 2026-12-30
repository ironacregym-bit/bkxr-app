import Link from "next/link";
import { useRouter } from "next/router";
import { useSession } from "next-auth/react";
import {
  Bell, CalendarDays, Globe, Inbox, LayoutGrid, Library, Smartphone, Users, type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import MemberAvatar from "./MemberAvatar";
import ThemeToggle from "./ThemeToggle";

const NAV: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/admin/members", label: "Clients", icon: Users },
  { href: "/admin/library", label: "Library", icon: Library },
  { href: "/admin/coach-inbox", label: "Inbox", icon: Inbox },
  { href: "/admin/sessions", label: "Booking", icon: CalendarDays },
  { href: "/admin/notifications", label: "Automation", icon: Bell },
  { href: "/admin/community-memberships", label: "Community", icon: Globe },
  { href: "/admin", label: "All tools", icon: LayoutGrid },
];

const linkClass = "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const idleClass = "text-muted-foreground hover:bg-muted hover:text-foreground";

export default function CoachSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { pathname } = useRouter();
  const { data: session } = useSession();
  const name = session?.user?.name || session?.user?.email || "Coach";

  return (
    <div className="flex h-full flex-col gap-4 p-3">
      <p className="px-3 pt-2 font-display text-2xl font-black uppercase tracking-wide text-foreground">
        Iron <span className="text-primary">Acre</span>
      </p>
      <nav aria-label="Coach navigation" className="flex-1 space-y-1 overflow-y-auto">
        {NAV.map(({ href, label, icon: Icon }) => {
          const active = href === "/admin" ? pathname === "/admin" : pathname.startsWith(href);
          return (
            <Link key={href} href={href} onClick={onNavigate} aria-current={active ? "page" : undefined}
              className={cn(linkClass, active ? "bg-accent text-accent-foreground" : idleClass)}>
              <Icon className="h-4 w-4" aria-hidden="true" />{label}
            </Link>
          );
        })}
      </nav>
      <div className="space-y-2 border-t border-border pt-3">
        <Link href="/" onClick={onNavigate} className={cn(linkClass, idleClass)}>
          <Smartphone className="h-4 w-4" aria-hidden="true" />Member app
        </Link>
        <ThemeToggle />
        <div className="flex items-center gap-3 px-3 py-1">
          <MemberAvatar name={name} image={session?.user?.image} />
          <span className="min-w-0 truncate text-sm font-semibold text-foreground">{name}</span>
        </div>
      </div>
    </div>
  );
}
