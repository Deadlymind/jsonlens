import type { NextConfig } from "next";

/** The app runs entirely in the browser, so it is built as plain files that any host can serve. */
const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
};

export default nextConfig;
