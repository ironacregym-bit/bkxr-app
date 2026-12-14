import Link from "next/link";

import {
  Activity,
  Bot,
  LayoutDashboard,
  Settings2,
  ShoppingBag,
} from "lucide-react";

type Props = {
  platformAdmin: boolean;
};

const navigation = [
  {
    label: "Overview",
    href: "/",
    icon: LayoutDashboard,
  },
  {
    label: "Activity",
    href: "/#activity",
    icon: Activity,
  },
  {
    label: "Marketplace",
    href: "/marketplace",
    icon: ShoppingBag,
  },
  {
    label: "Settings",
    href: "/organization-settings",
    icon: Settings2,
  },
];

export function DashboardNavigation({ platformAdmin }: Props) {
  return (
    <aside className="border-b border-border bg-card/50 md:min-h-screen md:border-b-0 md:border-r">
      <div className="flex h-16 items-center gap-3 border-b border-border px-6">
        <span className="rounded-lg bg-primary p-2 text-primary-foreground">
          <Bot className="h-5 w-5" />
        </span>

        <span className="text-lg font-semibold">EnAIble</span>
      </div>

      <nav
        aria-label="Workspace navigation"
        className="flex gap-1 overflow-x-auto p-3 md:block md:space-y-1"
      >
        {navigation.map(({ label, href, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className="flex shrink-0 items-center gap-3 rounded-md px-3 py-2.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Icon className="h-4 w-4" />
            {label}
          </Link>
        ))}

        {platformAdmin && (
          <Link
            href="/agent-access"
            className="flex items-center gap-3 rounded-md px-3 py-2.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Settings2 className="h-4 w-4" />
            Manage access
          </Link>
        )}
      </nav>
    </aside>
  );
}
