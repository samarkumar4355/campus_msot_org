import { notFound } from "next/navigation";

import { NotFoundError } from "@campus-msot/core/authz";

import type { ReactNode } from "react";

import { PermissionDenied } from "@/components/ui/feedback";
import { loadOwnWorkItem } from "@/lib/work-page";
import { checkMemberZoneAccess } from "@/lib/zone-guards";

/** Resolve ownership before this segment's loading boundary can start a 200 response. */
export default async function WorkDetailLayout({
  params,
  children,
}: {
  params: Promise<{ id: string }>;
  children: ReactNode;
}) {
  const { id } = await params;
  const access = await checkMemberZoneAccess(`/app/me/work/${id}`);
  if (!access.allowed) return <PermissionDenied whoCanSee={access.whoCanSee} />;
  try {
    await loadOwnWorkItem(access.data.viewer, id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  return children;
}
