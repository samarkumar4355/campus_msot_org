import { scopeFor, type Viewer } from "@campus-msot/core/authz";
import {
  administrativeLeaderboard,
  getStudentFilterOptions,
  listActivePublicCampuses,
  listHqCampusOptions,
  rankingsQuery,
  type AdministrativeLeaderboard,
  type DalExecutor,
  type ProgrammingPlatform,
  type StudentFilterBatchOption,
} from "@campus-msot/core/dal";

import type { SearchParamsInput } from "@campus-msot/core/list";

export interface RankingsPageData extends AdministrativeLeaderboard {
  readonly zone: "admin" | "hq";
  readonly campusOptions: readonly RankingCampusOption[];
  readonly batchOptions: readonly StudentFilterBatchOption[];
  readonly selectedCampusId: string | null;
  readonly selectedCampusName: string | null;
}

export interface RankingCampusOption {
  readonly id: string;
  readonly label: string;
}

function withSelectedCampus(
  params: SearchParamsInput,
  campusId: string | undefined,
): URLSearchParams {
  const next = new URLSearchParams();
  const entries = params instanceof URLSearchParams ? params.entries() : Object.entries(params);
  for (const [key, value] of entries) {
    if (value === undefined) continue;
    if (typeof value === "string") {
      next.append(key, value);
    } else {
      for (const item of value) next.append(key, item);
    }
  }
  if (campusId) next.set("campusId", campusId);
  else next.delete("campusId");
  return next;
}

export async function loadRankingsPage(
  viewer: Viewer,
  zone: "admin" | "hq",
  platform: ProgrammingPlatform,
  params: SearchParamsInput,
  options: { readonly db?: DalExecutor; readonly hqCampusCookieId?: string | null } = {},
): Promise<RankingsPageData> {
  const parsed = rankingsQuery(platform, params);
  const requestedCampusId = zone === "admin" ? parsed.filters.campusId : undefined;
  const scope = await scopeFor(viewer, "leaderboards", "read", {
    ...(options.db ? { db: options.db } : {}),
    ...(requestedCampusId ? { requestedCampusId } : {}),
  });
  const campusOptions: readonly RankingCampusOption[] =
    zone === "hq"
      ? (await listHqCampusOptions(scope, options.db)).map((campus) => ({
          id: campus.id,
          label: campus.label,
        }))
      : (await listActivePublicCampuses(scope, options.db))
          .map((campus) => ({
            id: campus.id ?? "",
            label: campus.displayLabel ?? campus.name ?? "",
          }))
          .filter((campus) => campus.id.length > 0 && campus.label.length > 0);
  const urlCampus = parsed.filters.campusId
    ? campusOptions.find((campus) => campus.id === parsed.filters.campusId)
    : undefined;
  const cookieCampus =
    zone === "hq" && !urlCampus && options.hqCampusCookieId
      ? campusOptions.find((campus) => campus.id === options.hqCampusCookieId)
      : undefined;
  const selectedCampus = zone === "admin" ? campusOptions[0] : (urlCampus ?? cookieCampus);
  const query = rankingsQuery(platform, withSelectedCampus(params, selectedCampus?.id));
  const [ranking, filters] = await Promise.all([
    administrativeLeaderboard(scope, platform, query, options.db),
    getStudentFilterOptions(scope, { campusId: selectedCampus?.id }, options.db),
  ]);
  return {
    ...ranking,
    zone,
    campusOptions: zone === "hq" ? campusOptions : [],
    batchOptions: filters.batches,
    selectedCampusId: selectedCampus?.id ?? null,
    selectedCampusName: selectedCampus?.label ?? null,
  };
}
