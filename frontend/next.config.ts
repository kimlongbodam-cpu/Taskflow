import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Static files in `out/`, served by the Cloudflare Worker together with the API.
  output: "export",
  images: { unoptimized: true },
  // Use alternate distDir when `.next` is locked by another process/AV on Windows.
  distDir: process.env.NEXT_DIST_DIR || ".next",
};

export default nextConfig;
