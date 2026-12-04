import Head from "next/head";
import Link from "next/link";
import { useSession } from "next-auth/react";
import BottomNav from "../components/BottomNav";
import PageIntro from "../components/iron-acre/PageIntro";

const menuItems = [
  { href: "/profile", label: "Profile", description: "Your details and settings", icon: "fa-user" },
  { href: "/checkin", label: "Check-ins", description: "Record and review your check-ins", icon: "fa-clipboard-check" },
  { href: "/supplements", label: "Supplements", description: "Manage your supplements", icon: "fa-capsules" },
  { href: "/progress", label: "Progress data & photos", description: "See how far you've come", icon: "fa-chart-line" },
  { href: "/exercises", label: "Exercise library", description: "Explore movements", icon: "fa-dumbbell" },
  { href: "/referrals", label: "Referrals", description: "Invite someone to Iron Acre", icon: "fa-user-plus" },
];

const itemClass = "flex min-h-[72px] items-center gap-4 rounded-2xl border !border-white/10 bg-[#1b231c] !p-4 text-white !no-underline transition-colors hover:bg-[#263129] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-300";

export default function MorePage() {
  const { data: session } = useSession();
  const role = (session?.user as { role?: string } | undefined)?.role;
  const trainerPhone = process.env.NEXT_PUBLIC_TRAINER_PHONE;
  const name = session?.user?.name || "Your profile";

  return (
    <>
      <Head><title>More • Iron Acre Gym</title></Head>
      <main className="container py-3">
        <PageIntro eyebrow="Your account" title="More" description="Your profile, progress and everything else in one place." />

        <Link href="/profile" className={`${itemClass} !mb-4`}>
          {session?.user?.image ? (
            <img src={session.user.image} alt="" className="h-14 w-14 rounded-full object-cover" />
          ) : (
            <span aria-hidden="true" className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[#39483b] text-xl font-bold text-white">
              {name.charAt(0).toUpperCase()}
            </span>
          )}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-base font-semibold">{name}</span>
            <span className="block truncate text-sm text-[#b5c0b1]">{session?.user?.email || "View your profile"}</span>
          </span>
          <i className="fas fa-chevron-right text-[#b5c0b1]" aria-hidden="true" />
        </Link>

        <section aria-labelledby="more-tools">
          <h2 id="more-tools" className="!mb-3 text-xs font-bold uppercase tracking-[0.16em] text-[#b5c0b1]">Your tools</h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {menuItems.map((item) => (
              <Link key={item.href} href={item.href} className={itemClass}>
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/5 text-[#ffb47c]">
                  <i className={`fas ${item.icon}`} aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{item.label}</span>
                  <span className="block text-sm text-[#b5c0b1]">{item.description}</span>
                </span>
                <i className="fas fa-chevron-right text-[#b5c0b1]" aria-hidden="true" />
              </Link>
            ))}
            {trainerPhone ? (
              <a href={`https://wa.me/${trainerPhone}?text=Hi%20Coach`} target="_blank" rel="noreferrer" className={itemClass}>
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/5 text-[#ffb47c]"><i className="fas fa-comment" aria-hidden="true" /></span>
                <span className="flex-1"><span className="block font-semibold">Chat</span><span className="block text-sm text-[#b5c0b1]">Message your coach</span></span>
                <i className="fas fa-arrow-up-right-from-square text-[#b5c0b1]" aria-hidden="true" />
              </a>
            ) : (
              <div className={`${itemClass} opacity-70`}>
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/5 text-[#ffb47c]"><i className="fas fa-comment" aria-hidden="true" /></span>
                <span><span className="block font-semibold">Chat</span><span className="block text-sm text-[#b5c0b1]">Coach chat is not configured</span></span>
              </div>
            )}
            {(role === "admin" || role === "gym") && (
              <Link href="/admin" className={itemClass}>
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/5 text-[#ffb47c]"><i className="fas fa-sliders" aria-hidden="true" /></span>
                <span className="flex-1"><span className="block font-semibold">Admin</span><span className="block text-sm text-[#b5c0b1]">Manage your gym</span></span>
                <i className="fas fa-chevron-right text-[#b5c0b1]" aria-hidden="true" />
              </Link>
            )}
          </div>
        </section>
      </main>
      <BottomNav />
    </>
  );
}
