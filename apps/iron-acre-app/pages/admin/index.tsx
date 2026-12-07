// pages/admin/index.tsx
"use client";

import Head from "next/head";
import Link from "next/link";
import { useSession } from "next-auth/react";
import BottomNav from "../../components/BottomNav";
import { useCallback, useState } from "react";
import { ArrowRight, Search } from "lucide-react";
import { Input } from "../../components/ui/input";

type AdminTile = {
  title: string;
  subtitle: string;
  icon: string;
  link: string;
  tone: "green" | "blue" | "red" | "amber" | "muted";
};

export default function AdminDashboard() {
  const { data: session, status } = useSession();
  const role = (session?.user as any)?.role || "user";
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  const handleReenableNotifications = useCallback(async () => {
    setBusy(true);
    setMsg(null);

    try {
      if (!("serviceWorker" in navigator)) {
        setMsg("Service Worker not supported in this browser.");
        return;
      }

      if (!("Notification" in window) || !("PushManager" in window)) {
        setMsg("Push notifications are not supported on this device/browser.");
        return;
      }

      const reg = await navigator.serviceWorker.ready;

      let perm = Notification.permission as NotificationPermission;
      if (perm === "default") perm = await Notification.requestPermission();

      if (perm !== "granted") {
        setMsg("Notifications permission not granted.");
        return;
      }

      const existing = await reg.pushManager.getSubscription();
      if (existing) {
        try {
          await existing.unsubscribe();
        } catch {
          // ignore unsubscribe errors
        }
      }

      const vapidPub = (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "").trim();
      if (!vapidPub) {
        setMsg("Missing NEXT_PUBLIC_VAPID_PUBLIC_KEY.");
        return;
      }

      const toUint8 = (b64: string) => {
        const pad = "=".repeat((4 - (b64.length % 4)) % 4);
        const base64 = (b64 + pad).replace(/-/g, "+").replace(/_/g, "/");
        const raw = atob(base64);
        return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
      };

      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: toUint8(vapidPub),
      });

      const subObj = JSON.parse(JSON.stringify(sub));

      const resp = await fetch("/api/notifications/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscription: subObj }),
      });

      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw new Error(err?.error || "Failed to register subscription");
      }

      localStorage.setItem("bxkr_vapid_pub", vapidPub);
      setMsg("Notifications re-enabled ✅");
    } catch (e: any) {
      setMsg(e?.message || "Failed to re-enable notifications.");
    } finally {
      setBusy(false);
    }
  }, []);

  const tileGroups: { title: string; subtitle: string; items: AdminTile[] }[] = [
    {
      title: "Sessions and timetable",
      subtitle: "Create one-off sessions, recurring timetable rows and manage the live calendar.",
      items: [
        {
          title: "Membership requests",
          subtitle: "Approve or remove community access",
          icon: "fa-id-card",
          link: "/admin/community-memberships",
          tone: "amber",
        },
        {
          title: "Coach inbox",
          subtitle: "Reply to member messages",
          icon: "fa-comment",
          link: "/admin/coach-inbox",
          tone: "amber",
        },
        {
          title: "Sessions",
          subtitle: "View, edit, cancel or delete sessions",
          icon: "fas fa-calendar-alt",
          link: "/admin/sessions",
          tone: "blue",
        },
        {
          title: "Create session",
          subtitle: "Add a single new class session",
          icon: "fas fa-calendar-plus",
          link: "/admin/classes/create-session",
          tone: "green",
        },
        {
          title: "Recurring timetable",
          subtitle: "Build the weekly recurring timetable",
          icon: "fas fa-repeat",
          link: "/admin/sessions/recurring",
          tone: "blue",
        },
      ],
    },
    {
      title: "Coaching and programming",
      subtitle: "Manage workouts, exercises, combos and member programmes.",
      items: [
        {
          title: "Workouts",
          subtitle: "Browse and manage workouts",
          icon: "fas fa-list-ul",
          link: "/admin/workouts",
          tone: "green",
        },
        {
          title: "Create A Block",
          subtitle: "Paste the block content as text",
          icon: "fas fa-dumbbell",
          link: "/admin/workouts/blocks",
          tone: "green",
        },
        {
          title: "Create gym workout",
          subtitle: "Build a gym-focused workout",
          icon: "fas fa-weight-hanging",
          link: "/admin/workouts/gym-create",
          tone: "amber",
        },
        {
          title: "Create exercise",
          subtitle: "Add a new exercise to the library",
          icon: "fas fa-plus-circle",
          link: "/admin/exercises/create",
          tone: "green",
        },
        {
          title: "Boxing combos",
          subtitle: "Manage boxing combinations",
          icon: "fas fa-hand-rock",
          link: "/admin/boxing-combos",
          tone: "blue",
        },
        {
          title: "Programs",
          subtitle: "Create and manage member programmes",
          icon: "fas fa-clipboard-check",
          link: "/admin/programs/create",
          tone: "green",
        },
      ],
    },
    {
      title: "Members and communication",
      subtitle: "Stay on top of members, notifications and share links.",
      items: [
        {
          title: "Members",
          subtitle: "Manage member accounts and access",
          icon: "fas fa-address-book",
          link: "/admin/members",
          tone: "blue",
        },
        {
          title: "Notifications",
          subtitle: "Send and manage in-app notifications",
          icon: "fas fa-bell",
          link: "/admin/notifications",
          tone: "red",
        },
        {
          title: "WhatsApp links",
          subtitle: "Generate and share class links",
          icon: "fab fa-whatsapp",
          link: "/admin/share",
          tone: "green",
        },
      ],
    },
    {
      title: "Nutrition",
      subtitle: "Add recipes, plans and supplements.",
      items: [
        ...(role === "admin" ? [{
          title: "Food catalogue",
          subtitle: "Import a shared food catalogue from JSON",
          icon: "fas fa-apple-alt",
          link: "/admin/food-catalogue",
          tone: "green" as const,
        }] : []),
        {
          title: "Recipes",
          subtitle: "Manage recipe content",
          icon: "fas fa-utensils",
          link: "/admin/recipes",
          tone: "red",
        },
        {
          title: "Meal plans",
          subtitle: "Manage meal plans",
          icon: "fas fa-clipboard-list",
          link: "/admin/mealplans",
          tone: "amber",
        },
        {
          title: "Supplements",
          subtitle: "Manage supplements library",
          icon: "fas fa-pills",
          link: "/admin/supplements",
          tone: "amber",
        },
      ],
    },
  ];

  const search = query.trim().toLowerCase();
  const visibleGroups = tileGroups.map((group) => ({
    ...group,
    items: group.items.filter((item) =>
      `${group.title} ${item.title} ${item.subtitle}`.toLowerCase().includes(search)
    ),
  })).filter((group) => group.items.length > 0);

  if (status === "loading") {
    return (
      <>
        <Head>
          <title>Admin dashboard • Iron Acre</title>
        </Head>

        <main
          className="container py-3 iron-acre-home ia-home-main"
          style={{ paddingBottom: 90, color: "#fff" }}
        >
          <section className="ia-tile ia-tile-pad">
            <div className="ia-page-title">Checking access…</div>
          </section>
        </main>

        <BottomNav />
      </>
    );
  }

  if (!session || (role !== "admin" && role !== "gym")) {
    return (
      <>
        <Head>
          <title>Admin dashboard • Iron Acre</title>
        </Head>

        <main
          className="container py-3 iron-acre-home ia-home-main"
          style={{ paddingBottom: 90, color: "#fff" }}
        >
          <section className="ia-tile ia-tile-pad">
            <div className="ia-page-title">Access denied</div>
            <div className="ia-page-subtitle">You do not have permission to view this page.</div>
          </section>
        </main>

        <BottomNav />
      </>
    );
  }

  return (
    <>
      <Head>
        <title>Admin dashboard • Iron Acre</title>
      </Head>

      <main className="iron-acre-home ia-home-main mx-auto max-w-ia-container !px-4 pb-8 !pt-5 text-white sm:!px-6">
        <header className="mb-6">
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-[#ffb47c]">Iron Acre / Admin</p>
          <h1 className="mb-0 text-3xl font-bold tracking-tight">Your coaching hub</h1>
          <p className="mb-0 mt-2 text-sm text-[#b5c0b1]">Everything you need to run your gym, in one place.</p>
        </header>

        <section aria-labelledby="quick-actions" className="mb-7">
          <h2 id="quick-actions" className="mb-3 text-lg font-bold">Quick actions</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Link href="/admin/workouts/gym-create" className="flex min-h-20 items-center justify-between gap-3 rounded-2xl bg-[#f17829] !p-4 text-[#1b120c] hover:bg-[#ff9a51]">
              <span><span className="block font-bold">Create workout</span><span className="block text-sm">Build a session for your members</span></span>
              <ArrowRight className="h-5 w-5 shrink-0" aria-hidden="true" />
            </Link>
            <Link href="/admin/classes/create-session" className="flex min-h-20 items-center justify-between gap-3 rounded-2xl border !border-white/10 bg-[#1b231c] !p-4 text-white hover:bg-white/10">
              <span><span className="block font-bold">Create class</span><span className="block text-sm text-[#b5c0b1]">Add a session to the timetable</span></span>
              <ArrowRight className="h-5 w-5 shrink-0" aria-hidden="true" />
            </Link>
          </div>
        </section>

        <div className="mb-6">
          <label htmlFor="admin-search" className="mb-2 block text-sm font-semibold">Find a tool</label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#a3ad9f]" aria-hidden="true" />
            <Input id="admin-search" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search workouts, members, nutrition…" className="h-12 rounded-2xl !border-white/10 bg-[#1b231c] !pl-11 text-white" />
          </div>
        </div>

        {visibleGroups.length === 0 && <p role="status" className="rounded-2xl border !border-white/10 !p-4 text-sm text-[#b5c0b1]">No tools match your search.</p>}
        {visibleGroups.map((group) => (
          <section key={group.title} className="mb-7">
            <h2 className="mb-1 text-lg font-bold">{group.title}</h2>
            <p className="mb-3 text-sm text-[#b5c0b1]">{group.subtitle}</p>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {group.items.map((tile) => (
                <Link key={tile.link} href={tile.link} className="group flex min-h-24 items-center gap-3 rounded-2xl border !border-white/10 bg-[#1b231c] !p-4 text-white transition-colors hover:!border-[#d46a22]/50 hover:bg-[#263027] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-300">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#f17829]/10 text-[#ffb47c]" aria-hidden="true"><i className={tile.icon} /></span>
                  <span className="min-w-0 flex-1"><span className="block font-semibold">{tile.title}</span><span className="mt-1 block text-sm leading-5 text-[#b5c0b1]">{tile.subtitle}</span></span>
                  <ArrowRight className="h-4 w-4 shrink-0 text-[#a3ad9f] group-hover:text-white" aria-hidden="true" />
                </Link>
              ))}
            </div>
          </section>
        ))}

        <details className="!mb-4 rounded-2xl border !border-white/10 bg-[#1b231c] !p-4">
          <summary className="cursor-pointer font-semibold">Notification settings</summary>
          <p className="mt-3 text-sm text-[#b5c0b1]">Changed device or browser? Re-enable push notifications here.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link href="/admin/notifications" className="ia-btn ia-btn-outline">Open notifications</Link>
            <button type="button" className="ia-btn" onClick={handleReenableNotifications} disabled={busy}>{busy ? "Working…" : "Re-enable notifications"}</button>
          </div>
          {msg && <p role="status" className={`mt-3 text-sm ${msg.includes("✅") ? "text-green-300" : "text-red-300"}`}>{msg}</p>}
        </details>
      </main>

      <BottomNav />
    </>
  );
}
