const path = require("path");

/** @type {import('next').NextConfig} */
const config = {
  reactStrictMode: true,
  outputFileTracingRoot: path.join(__dirname, "../.."),
  transpilePackages: ["@pt/firebase", "@pt/email-engine", "@pt/mcp", "@pt/workflowmax"],
};

module.exports = async (phase, context) => {
  if (process.env.ENAIBLE_EVE_ENABLED !== "true") return config;
  if (process.env.ENAIBLE_EVE_LOCAL_DEV === "true") {
    throw new Error("Local Eve development cannot be combined with the Next.js Eve integration.");
  }
  const { withEve } = await import("eve/next");
  return withEve(config)(phase, context);
};
