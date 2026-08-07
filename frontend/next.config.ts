import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Use alternate distDir when `.next` is locked by another process/AV on Windows.
  distDir: process.env.NEXT_DIST_DIR || ".next",
};

export default nextConfig;
