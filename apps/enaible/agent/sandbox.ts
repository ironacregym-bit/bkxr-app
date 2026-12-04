import { defineSandbox } from "eve/sandbox";
import { VercelSandbox } from "eve/sandbox/vercel";

export const environment = VercelSandbox.environment({ idleTimeoutMs: 0 });

export default defineSandbox(() => environment.open({
  networkPolicy: "deny-all",
  timeout: 60000,
  resources: { vcpus: 1 },
}));
