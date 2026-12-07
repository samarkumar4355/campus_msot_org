import { listOssPrs, OSS_LEADERBOARD_LIST, OSS_PR_FILTERS, OSS_PR_LIST } from "../oss/lists";
import { listOssLeaderboard, ossFilters } from "../oss/store";
import { registerExportList } from "./define";

export const OSS_LEADERBOARD_EXPORT = registerExportList({
  key: "oss.leaderboard",
  module: "open_source",
  list: OSS_LEADERBOARD_LIST,
  filters: ossFilters,
  query: async (scope, query, db) => {
    const rows = await listOssLeaderboard(scope, query.filters, db);
    return query.sort.dir === "desc" ? rows.reverse() : rows;
  },
  columns: [
    {
      key: "name",
      header: "Name",
      audience: "members",
      value: (row: Awaited<ReturnType<typeof listOssLeaderboard>>[number]) => row.name,
    },
    { key: "handle", header: "GitHub", audience: "members", value: (row) => row.handle },
    { key: "rank", header: "Rank", audience: "members", value: (row) => row.rank },
    ...(["total", "open", "merged", "closed", "reposCount", "orgsCount"] as const).map((key) => ({
      key,
      header: key,
      audience: "members" as const,
      value: (row: Awaited<ReturnType<typeof listOssLeaderboard>>[number]) => row[key],
    })),
    { key: "asOf", header: "As of", audience: "members", value: (row) => row.asOf },
  ],
});
export const OSS_PRS_EXPORT = registerExportList({
  key: "oss.prs",
  module: "open_source",
  list: OSS_PR_LIST,
  filters: OSS_PR_FILTERS,
  query: async (scope, query, db) => {
    const rows = await listOssPrs(scope, query.filters, db);
    return query.sort.dir === "asc" ? rows.reverse() : rows;
  },
  columns: [
    {
      key: "handle",
      header: "GitHub",
      audience: "members",
      value: (row: Awaited<ReturnType<typeof listOssPrs>>[number]) => row.handle,
    },
    { key: "title", header: "Title", audience: "members", value: (row) => row.pr.title },
    { key: "number", header: "Number", audience: "members", value: (row) => row.pr.number },
    {
      key: "repository",
      header: "Repository",
      audience: "members",
      value: (row) => row.repo.fullName,
    },
    {
      key: "state",
      header: "State",
      audience: "members",
      value: (row) => (row.pr.mergedAt ? "merged" : row.pr.state),
    },
    {
      key: "qualifying",
      header: "Qualifying",
      audience: "members",
      value: (row) => row.pr.qualifying,
    },
    {
      key: "reason",
      header: "Disqualification reason",
      audience: "members",
      value: (row) => row.pr.adminReason ?? row.pr.disqualifyReason,
    },
    {
      key: "createdAt",
      header: "Created",
      audience: "members",
      value: (row) => row.pr.ghCreatedAt,
    },
    { key: "url", header: "URL", audience: "members", value: (row) => row.pr.htmlUrl },
  ],
});
