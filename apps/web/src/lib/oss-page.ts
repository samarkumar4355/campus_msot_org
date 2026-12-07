import { can, ForbiddenError, scopeFor, type Viewer } from "@campus-msot/core/authz";
import {
  getOssFilterOptions,
  getOssDetail,
  listOssLeaderboard,
  OSS_LEADERBOARD_LIST,
} from "@campus-msot/core/oss";

import type { DalExecutor } from "@campus-msot/core/dal";
import type { SearchParamsInput } from "@campus-msot/core/list";

export async function loadOssPage(viewer: Viewer, params: SearchParamsInput, db?: DalExecutor) {
  const decision = can(viewer, "open_source:read");
  if (!decision.allowed) throw new ForbiddenError(decision.message, decision.reason);
  const scope = await scopeFor(viewer, "open_source", "read", db ? { db } : {});
  const query = OSS_LEADERBOARD_LIST.fromSearchParams(params);
  let rows = await listOssLeaderboard(scope, query.filters, db);
  if (query.sort.dir === "desc") rows = rows.reverse();
  const own =
    viewer.authenticated && viewer.student
      ? await getOssDetail(
          await scopeFor(viewer, "profile", "read", db ? { db } : {}),
          viewer.student.id,
          db,
        )
      : null;
  const options = await getOssFilterOptions(scope, query.filters, db);
  const ownRow =
    rows.find((row) => row.own) ??
    (own
      ? (await listOssLeaderboard(scope, { metric: query.filters.metric }, db)).find(
          (row) => row.own,
        )
      : undefined);
  const pinned = ownRow && !rows.some((r) => r.own) ? { ...ownRow, rank: null } : ownRow;
  return { scope, query, rows, own, options, pinned };
}
