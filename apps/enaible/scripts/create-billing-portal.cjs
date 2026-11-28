const Stripe = require("stripe");

async function main() {
  const live = process.argv.slice(2);
  if (live.length > 1 || (live.length === 1 && live[0] !== "--live")) throw new Error("Usage: node create-billing-portal.cjs [--live]");
  const key = process.env.ENAIBLE_STRIPE_SECRET_KEY || "";
  const expected = live.length ? /^(sk|rk)_live_/ : /^(sk|rk)_test_/;
  if (!expected.test(key)) throw new Error(live.length ? "Set a live ENAIBLE_STRIPE_SECRET_KEY." : "Set a test ENAIBLE_STRIPE_SECRET_KEY, or pass --live for live mode.");
  const stripe = new Stripe(key, { apiVersion: "2023-10-16" });
  const config = await stripe.billingPortal.configurations.create({
    business_profile: { headline: "Manage your EnAIble subscription" },
    features: {
      payment_method_update: { enabled: true },
      invoice_history: { enabled: true },
      subscription_cancel: { enabled: true, mode: "at_period_end", proration_behavior: "none" },
      subscription_update: { enabled: false },
      subscription_pause: { enabled: false },
    },
  });
  console.log(`Set ENAIBLE_STRIPE_PORTAL_CONFIGURATION_ID=${config.id} in the matching environment.`);
}

main().catch((error) => { console.error("Could not create billing portal configuration:", error.message); process.exitCode = 1; });
