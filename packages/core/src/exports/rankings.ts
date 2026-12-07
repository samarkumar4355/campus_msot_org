import {
  listRankingRows,
  RANKING_FILTERS,
  RANKINGS_LIST,
  type ProgrammingLeaderboardRow,
  type ProgrammingPlatform,
} from "../dal";
import { registerExportList, type ExportListColumn } from "./define";

const commonColumns: readonly ExportListColumn<ProgrammingLeaderboardRow>[] = [
  { key: "rank", header: "Rank", audience: "campus_admin_student", value: (row) => row.rank },
  {
    key: "studentId",
    header: "Student ID",
    audience: "campus_admin_student",
    value: (row) => row.studentId,
  },
  {
    key: "name",
    header: "Student",
    audience: "campus_admin_student",
    value: (row) => row.name,
  },
  {
    key: "campus",
    header: "Campus",
    audience: "campus_admin_student",
    value: (row) => row.campusName,
  },
  {
    key: "batch",
    header: "Batch",
    audience: "campus_admin_student",
    value: (row) => row.batchLabel,
  },
  {
    key: "section",
    header: "Section",
    audience: "campus_admin_student",
    value: (row) => row.sectionLabel,
  },
  {
    key: "handle",
    header: "Handle",
    audience: "campus_admin_student",
    value: (row) => row.handle,
  },
  {
    key: "state",
    header: "Data state",
    audience: "campus_admin_student",
    value: (row) => row.state,
  },
];

const metricColumn = (
  key: keyof ProgrammingLeaderboardRow,
  header: string,
): ExportListColumn<ProgrammingLeaderboardRow> => ({
  key,
  header,
  audience: "campus_admin_student",
  value: (row) => {
    const value = row[key];
    return typeof value === "number" || typeof value === "string" || value instanceof Date
      ? value
      : null;
  },
});

function columnsFor(
  platform: ProgrammingPlatform,
): readonly ExportListColumn<ProgrammingLeaderboardRow>[] {
  const metrics =
    platform === "leetcode"
      ? [
          metricColumn("solvedTotal", "Total solved"),
          metricColumn("solvedEasy", "Easy solved"),
          metricColumn("solvedMedium", "Medium solved"),
          metricColumn("solvedHard", "Hard solved"),
          metricColumn("problemPoints", "Problem points"),
          metricColumn("rating", "Contest rating"),
          metricColumn("contestsCount", "Contests"),
          metricColumn("rankTitle", "Badge"),
          metricColumn("streakCurrent", "Streak"),
        ]
      : platform === "codeforces"
        ? [
            metricColumn("rating", "Current rating"),
            metricColumn("maxRating", "Max rating"),
            metricColumn("rankTitle", "Rank title"),
            metricColumn("solvedTotal", "Solved"),
            metricColumn("contestsCount", "Contests"),
            metricColumn("lastContestDelta", "Last contest delta"),
          ]
        : [
            metricColumn("rating", "Current rating"),
            metricColumn("maxRating", "Highest rating"),
            metricColumn("stars", "Stars"),
            metricColumn("solvedTotal", "Solved"),
            metricColumn("contestsCount", "Contests"),
          ];
  return [
    ...commonColumns,
    ...metrics,
    metricColumn("asOf", "As of (IST)"),
    metricColumn("profileUrl", "Public profile"),
  ];
}

function registerRankingExport(platform: ProgrammingPlatform) {
  return registerExportList({
    key: `rankings.${platform}`,
    module: "leaderboards",
    list: RANKINGS_LIST,
    filters: RANKING_FILTERS,
    query: (scope, query, db) => listRankingRows(scope, platform, query, db),
    columns: columnsFor(platform),
  });
}

export const LEETCODE_RANKING_EXPORT = registerRankingExport("leetcode");
export const CODEFORCES_RANKING_EXPORT = registerRankingExport("codeforces");
export const CODECHEF_RANKING_EXPORT = registerRankingExport("codechef");
