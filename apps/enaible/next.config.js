const path = require("path");

/** @type {import('next').NextConfig} */
const config = {
  reactStrictMode: true,
  outputFileTracingRoot: path.join(__dirname, "../.."),
  transpilePackages: ["@pt/firebase", "@pt/email-engine"],
};

module.exports = async (phase, context) => {
  if (process.env.ENAIBLE_EVE_ENABLED !== "true") return config;
  const { withEve } = await import("eve/next");
  return withEve(config)(phase, context);
};
