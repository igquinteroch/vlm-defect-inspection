import type { NextConfig } from "next";

const config: NextConfig = {
  // The repository root has no package.json: keep Next from looking for one above.
  turbopack: { root: import.meta.dirname },
  // The demo photos are already small WebP files.
  images: { unoptimized: true },
};

export default config;
