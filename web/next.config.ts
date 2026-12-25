import type { NextConfig } from "next";

const config: NextConfig = {
  // The repository root has no package.json: keep Next from looking for one above.
  turbopack: { root: import.meta.dirname },
  // The demo photos are already small WebP files.
  images: { unoptimized: true },
  // Addresses of the first version of the site.
  redirects: async () =>
    [
      ["/inspect", "/"],
      ["/review", "/operations"],
      ["/review/:id", "/operations/review/:id"],
      ["/dashboard", "/operations/dashboard"],
      ["/results", "/evaluation"],
    ].map(([source, destination]) => ({
      source: source!,
      destination: destination!,
      permanent: true,
    })),
};

export default config;
