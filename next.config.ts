import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Pin the root: a lockfile in a parent folder otherwise gets picked up.
  turbopack: { root: import.meta.dirname },
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
};

export default nextConfig;
