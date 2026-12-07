import { scopeFor, type AuthenticatedViewer } from "@campus-msot/core/authz";
import {
  leaderboard,
  programmingQuery,
  type DalExecutor,
  type ProgrammingLeaderboard,
  type ProgrammingPlatform,
} from "@campus-msot/core/dal";

import type { SearchParamsInput } from "@campus-msot/core/list";

export async function loadProgrammingPage(
  viewer: AuthenticatedViewer,
  platform: ProgrammingPlatform,
  params: SearchParamsInput,
  db?: DalExecutor,
): Promise<ProgrammingLeaderboard> {
  const scope = await scopeFor(viewer, "leaderboards", "read", {
    ...(db ? { db } : {}),
    studentContext: true,
  });
  return leaderboard(scope, platform, programmingQuery(platform, params), db);
}
