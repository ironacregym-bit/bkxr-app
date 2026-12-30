import { useState, type ReactNode } from "react";
import { useRouter } from "next/router";
import { useSession } from "next-auth/react";
import Link from "next/link";
import { Menu } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { isThemedRoute } from "@/lib/coach-nav";
import CoachSidebar from "./CoachSidebar";
import DataState from "./DataState";
import { CoachShellContext } from "./coach-shell-context";

export default function CoachLayout({ children }: { children: ReactNode }) {
  const { pathname } = useRouter();
  const { data: session, status } = useSession();
  const [open, setOpen] = useState(false);
  const themed = isThemedRoute(pathname);
  const admin = session?.user?.role === "admin";

  // Legacy pages do their own access checks; rebuilt pages rely on this one (APIs check again).
  let content = children;
  if (themed && status === "loading") content = <main className="p-6"><DataState loading /></main>;
  else if (themed && !admin) {
    content = (
      <main className="mx-auto max-w-md p-6 text-center">
        <h1 className="mb-2 text-2xl font-bold">Administrator access required</h1>
        <p className="mb-4 text-sm text-muted-foreground">Sign in with a coach account to use this area.</p>
        <Link href={session ? "/" : "/api/auth/signin"} className={buttonVariants()}>{session ? "Back to the app" : "Sign in"}</Link>
      </main>
    );
  }

  return (
    <CoachShellContext.Provider value>
      <div className="flex min-h-screen bg-background text-foreground">
        <aside className="sticky top-0 hidden h-screen w-60 shrink-0 border-r border-border bg-card lg:block">
          <CoachSidebar />
        </aside>
        <div className="min-w-0 flex-1">
          <div className="sticky top-0 z-30 flex items-center gap-3 border-b border-border bg-card px-3 py-2 lg:hidden">
            <Sheet open={open} onOpenChange={setOpen}>
              <SheetTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Open navigation"><Menu className="h-5 w-5" /></Button>
              </SheetTrigger>
              <SheetContent side="left" className="z-[4500] w-64 bg-card p-0">
                <SheetTitle className="sr-only">Coach navigation</SheetTitle>
                <SheetDescription className="sr-only">Move between coach tools.</SheetDescription>
                <CoachSidebar onNavigate={() => setOpen(false)} />
              </SheetContent>
            </Sheet>
            <span className="font-display text-xl font-black uppercase">Iron <span className="text-primary">Acre</span></span>
          </div>
          {content}
        </div>
      </div>
    </CoachShellContext.Provider>
  );
}
