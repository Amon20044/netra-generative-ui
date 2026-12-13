import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["netra-engine"],
  turbopack: {
    root: process.cwd(),
  },
};

export default nextConfig;
