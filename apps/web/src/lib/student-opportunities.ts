import { notFound } from "next/navigation";

import { NotFoundError, scopeFor, type AuthenticatedViewer } from "@campus-msot/core/authz";
import {
  getStudentOpportunity,
  listSavedOpportunities,
  listStudentOpportunities,
  opportunityFiltersSchema,
} from "@campus-msot/core/opportunities";

export type OpportunitySearchParams = Record<string, string | string[] | undefined>;
export const CATEGORY_PATHS = {
  hackathons: "hackathon",
  fellowships: "fellowship",
  internships: "internship",
  jobs: "job",
  other: "other",
} as const;
export type OpportunityCategoryPath = keyof typeof CATEGORY_PATHS;

function scalarParams(params: OpportunitySearchParams): Record<string, string | undefined> {
  return Object.fromEntries(
    Object.entries(params).map(([key, value]) => [key, Array.isArray(value) ? value[0] : value]),
  );
}

export async function loadOpportunityList(
  viewer: AuthenticatedViewer,
  params: OpportunitySearchParams,
  category?: OpportunityCategoryPath,
) {
  const scope = await scopeFor(viewer, "opportunities", "read", { studentContext: true });
  const parsed = opportunityFiltersSchema.safeParse({
    ...scalarParams(params),
    ...(category ? { category: CATEGORY_PATHS[category] } : {}),
  });
  return {
    data: await listStudentOpportunities(viewer, scope, parsed.success ? parsed.data : {}),
    filters: parsed.success ? parsed.data : opportunityFiltersSchema.parse({}),
  };
}

export async function loadOpportunityItem(viewer: AuthenticatedViewer, id: string) {
  const scope = await scopeFor(viewer, "opportunities", "read", { studentContext: true });
  try {
    return await getStudentOpportunity(viewer, scope, id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
}

export async function loadSavedOpportunityList(viewer: AuthenticatedViewer) {
  const scope = await scopeFor(viewer, "opportunities", "read", { studentContext: true });
  return listSavedOpportunities(viewer, scope);
}
