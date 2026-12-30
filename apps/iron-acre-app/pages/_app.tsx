// pages/_app.tsx
import { useEffect, useState } from "react";
import { SessionProvider, useSession } from "next-auth/react";
import type { AppProps } from "next/app";
import "../styles/bootstrap.css";
import "../styles/gymworkout.css";
import "../styles/ironacre-ui.css";
import "../styles/join.css";
import "../styles/globals.css";

import { PushNotificationsProvider } from "../components/PushNotificationsProvider";
import PushSubscribeButton from "../components/PushSubscribeButton";
import AddToHomeScreen from "../components/AddToHomeScreen";
import BillingTrialBanner from "../components/BillingTrialBanner";
import { ThemeProvider } from "next-themes";
import CoachLayout from "../components/coach/CoachLayout";
import { isCoachRoute, isThemedRoute } from "../lib/coach-nav";

function AppSetup() {
  const { status } = useSession();
  const [installVisible, setInstallVisible] = useState(false);
  return <>
    <AddToHomeScreen enabled={status === "authenticated"} onVisibilityChange={setInstallVisible} />
    {!installVisible && <PushSubscribeButton variant="toast" title="Turn on Iron Acre notifications" />}
  </>;
}

export default function App({ Component, pageProps, router }: AppProps) {
  const themed = isThemedRoute(router.pathname);

  useEffect(() => {
    if (themed) document.documentElement.setAttribute("data-ui", "coach");
    else document.documentElement.removeAttribute("data-ui");
  }, [themed]);

  useEffect(() => {
    if (typeof window !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .catch((err) => console.error("Service worker registration failed:", err));
    }
  }, []);

  return (
    <SessionProvider session={(pageProps as any).session}>
      <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange
        forcedTheme={themed ? undefined : "dark"}>
        <PushNotificationsProvider>
          <div>
            <AppSetup />
            <BillingTrialBanner />
            {isCoachRoute(router.pathname)
              ? <CoachLayout><Component {...pageProps} /></CoachLayout>
              : <Component {...pageProps} />}
          </div>
        </PushNotificationsProvider>
      </ThemeProvider>
    </SessionProvider>
  );
}
