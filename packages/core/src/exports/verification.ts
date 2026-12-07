import {
  listVerification,
  VERIFICATION_FILTERS,
  VERIFICATION_LIST,
  type QueueRow,
} from "../verification";
import { registerExportList } from "./define";

export const VERIFICATION_EXPORT = registerExportList({
  key: "verification",
  module: "work_items",
  list: VERIFICATION_LIST,
  filters: VERIFICATION_FILTERS,
  query: async (scope, query, db) => {
    const rows = await listVerification(scope, query.filters, db);
    return query.sort.dir === "desc" ? rows.reverse() : rows;
  },
  columns: [
    {
      key: "studentName",
      header: "Student",
      audience: "campus_admin_student",
      value: (row: QueueRow) => row.studentName,
    },
    {
      key: "campusName",
      header: "Campus",
      audience: "campus_admin_student",
      value: (row) => row.campusName,
    },
    { key: "kind", header: "Kind", audience: "campus_admin_student", value: (row) => row.kind },
    { key: "title", header: "Title", audience: "campus_admin_student", value: (row) => row.title },
    {
      key: "status",
      header: "Status",
      audience: "campus_admin_student",
      value: (row) => row.status,
    },
    {
      key: "version",
      header: "Version",
      audience: "campus_admin_student",
      value: (row) => row.version,
    },
    {
      key: "submittedAt",
      header: "Submitted",
      audience: "campus_admin_student",
      value: (row) => row.submittedAt,
    },
  ],
});
