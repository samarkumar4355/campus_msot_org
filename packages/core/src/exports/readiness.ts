import { listReadinessRows, READINESS_FILTERS, READINESS_LIST } from "../scoring/staff-read";
import { registerExportList } from "./define";

export const READINESS_EXPORT = registerExportList({
  key: "readiness",
  module: "readiness",
  list: READINESS_LIST,
  filters: READINESS_FILTERS,
  query: (scope, query, db) => listReadinessRows(scope, query, db),
  columns: [
    {
      key: "rollNo",
      header: "Roll number",
      audience: "campus_admin_student",
      value: (row) => row.rollNo,
    },
    { key: "name", header: "Student", audience: "campus_admin_student", value: (row) => row.name },
    {
      key: "campusName",
      header: "Campus",
      audience: "campus_admin_student",
      value: (row) => row.campusName,
    },
    {
      key: "batchLabel",
      header: "Batch",
      audience: "campus_admin_student",
      value: (row) => row.batchLabel,
    },
    { key: "total", header: "Score", audience: "campus_admin_student", value: (row) => row.total },
    {
      key: "category",
      header: "Category",
      audience: "campus_admin_student",
      value: (row) => row.category,
    },
    {
      key: "batchRank",
      header: "Cohort rank",
      audience: "campus_admin_student",
      value: (row) => row.batchRank,
    },
    {
      key: "campusRank",
      header: "Campus rank",
      audience: "campus_admin_student",
      value: (row) => row.campusRank,
    },
    {
      key: "missingInputs",
      header: "Missing inputs",
      audience: "campus_admin_student",
      value: (row) => row.missingInputs.join("; "),
    },
    { key: "msotRank", header: "MSOT rank", audience: "super_admin", value: (row) => row.msotRank },
  ],
});
