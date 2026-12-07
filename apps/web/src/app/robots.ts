import { loadServerEnv } from "@campus-msot/config/env";

import type { MetadataRoute } from "next";

export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  const { APP_BASE_URL } = loadServerEnv();
  const baseUrl = (APP_BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");

  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/app",
        "/app/",
        "/admin",
        "/admin/",
        "/hq",
        "/hq/",
        "/api",
        "/api/",
        "/dev",
        "/dev/",
      ],
    },
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
