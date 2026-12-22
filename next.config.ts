import type { NextConfig } from "next";

/**
 * JSONLens is a fully client-side app, so it is built as a static export
 * (`next build` writes plain HTML/CSS/JS to `out/`) and can be hosted on any
 * static file host. Cache Components and Partial Prefetching are not supported
 * with static exports, so they stay off.
 */
const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
