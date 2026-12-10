import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Pin the project root. Without this, a stray package-lock.json in a parent
  // folder (e.g. the user's home directory) makes Turbopack pick the wrong root.
  turbopack: {
    root: __dirname,
  },
};

export default nextConfig;
