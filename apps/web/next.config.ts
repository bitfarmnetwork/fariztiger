import type { NextConfig } from "next";
const config: NextConfig = {
  transpilePackages: ["@aegis/sdk"],
  allowedDevOrigins: ["*.e2b.app"],
  experimental: { cpus: 2 },
};
export default config;
