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

function AppSetup() {
  const { status } = useSession();
  const [installVisible, setInstallVisible] = useState(false);
  return <>
    <AddToHomeScreen enabled={status === "authenticated"} onVisibilityChange={setInstallVisible} />
    {!installVisible && <PushSubscribeButton variant="toast" title="Turn on Iron Acre notifications" />}
  </>;
}

export default function App({ Component, pageProps }: AppProps) {
  useEffect(() => {
    if (typeof window !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .catch((err) => console.error("Service worker registration failed:", err));
    }
  }, []);

  return (
    <SessionProvider session={(pageProps as any).session}>
      <PushNotificationsProvider>
      <div>
        <AppSetup />
        <BillingTrialBanner />
        <Component {...pageProps} />
      </div>
      </PushNotificationsProvider>
    </SessionProvider>
  );
}
