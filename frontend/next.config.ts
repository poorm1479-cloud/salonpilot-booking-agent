import type { NextConfig } from "next";
import path from "node:path";

const repoRoot = path.resolve(__dirname, "..");
const sharedTypesDir = path.resolve(repoRoot, "shared/types");

const nextConfig: NextConfig = {
  // shared/ sits outside the Next app directory (repoRoot/shared).
  // Turbopack refuses to resolve files outside turbopack.root by default —
  // see next/dist/docs/.../turbopack.md "Root directory".
  turbopack: {
    root: repoRoot,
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
