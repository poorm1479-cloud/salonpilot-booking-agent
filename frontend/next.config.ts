import type { NextConfig } from "next";
import path from "node:path";

// Copied from ../shared/types by `npm run sync:shared` (prebuild/predev).
const sharedTypesDir = path.resolve(__dirname, "shared/types");

const nextConfig: NextConfig = {
  turbopack: {
    resolveAlias: {
      "@shared": sharedTypesDir,
    },
  },
  // Production `next build` still defaults to webpack unless --turbopack;
  // webpack config is ignored under Turbopack (Next.js 16 upgrade guide).
  webpack: (config) => {
    config.resolve = config.resolve ?? {};
    config.resolve.alias = {
      ...config.resolve.alias,
      "@shared": sharedTypesDir,
    };
    return config;
  },
};

export default nextConfig;
