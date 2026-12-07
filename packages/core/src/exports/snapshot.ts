import { getSnapshotRows, SNAPSHOT_FILTERS, SNAPSHOT_LIST } from "../scoring/snapshot-read";
import { registerExportList } from "./define";

export const SNAPSHOT_EXPORT = registerExportList({
  key: "snapshot",
  module: "readiness",
  list: SNAPSHOT_LIST,
  filters: SNAPSHOT_FILTERS,
  query: (scope, query, db) => getSnapshotRows(scope, query, db),
  columns: [
    {
      key: "studentId",
      header: "Student ID",
      audience: "super_admin",
      value: (row) => row.studentId,
    },
    {
      key: "studentName",
      header: "Student",
      audience: "super_admin",
      value: (row) => row.studentName,
    },
    {
      key: "campusName",
      header: "Campus",
      audience: "super_admin",
      value: (row) => row.campusName,
    },
    { key: "batchLabel", header: "Batch", audience: "super_admin", value: (row) => row.batchLabel },
    { key: "category", header: "Category", audience: "super_admin", value: (row) => row.category },
    ...(["total", "academics", "dsa", "projectsGithub", "openSource", "hackathons"] as const).map(
      (key) => ({
        key,
        header: key,
        audience: "super_admin" as const,
        sensitive: key === "academics",
        value: (row: Awaited<ReturnType<typeof getSnapshotRows>>[number]) => row[key],
      }),
    ),
    {
      key: "batchRank",
      header: "Cohort rank",
      audience: "super_admin",
      value: (row) => row.batchRank,
    },
    {
      key: "campusRank",
      header: "Campus rank",
      audience: "super_admin",
      value: (row) => row.campusRank,
    },
    { key: "msotRank", header: "MSOT rank", audience: "super_admin", value: (row) => row.msotRank },
  ],
});
