import { loadServerEnv } from "@campus-msot/config/env";
import { ANONYMOUS_VIEWER, scopeFor } from "@campus-msot/core/authz";
import { listActivePublicCampuses } from "@campus-msot/core/dal";
import { listPublicEvents } from "@campus-msot/core/events";

import type { MetadataRoute } from "next";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const { APP_BASE_URL } = loadServerEnv();
  const baseUrl = (APP_BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");

  const staticPublicPaths = ["/", "/practice", "/events", "/about", "/help", "/privacy", "/terms"];
  const entries: MetadataRoute.Sitemap = staticPublicPaths.map((path) => ({
    url: `${baseUrl}${path}`,
  }));

  const campusScope = await scopeFor(ANONYMOUS_VIEWER, "campus_public", "read");
  const campuses = await listActivePublicCampuses(campusScope);
  for (const campus of campuses) {
    if (typeof campus.slug === "string" && campus.slug.length > 0) {
      entries.push({ url: `${baseUrl}/campuses/${encodeURIComponent(campus.slug)}` });
    }
  }

  const publicScope = await scopeFor(ANONYMOUS_VIEWER, "public", "read");
  const publicEvents = await listPublicEvents(publicScope);
  for (const item of publicEvents) {
    entries.push({ url: `${baseUrl}/events/${encodeURIComponent(item.slug)}` });
  }

  return entries;
}
