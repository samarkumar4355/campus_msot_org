import { listStudentsUnpaginated, type StudentListRow } from "../dal";
import { STUDENT_LIST_DEFINITION, STUDENT_LIST_FILTERS } from "../list";
import { registerExportList } from "./define";

/**
 * Canonical `students` export definition (Prompt 8.4; plan.md §14.2, P8-AC-4).
 * Reuses the exact filter/sort schema, SQL query builder, and `Scope` projection of `/admin/students`
 * and `/hq/students`, without pagination. Columns are gated per audience.
 */
export const STUDENTS_EXPORT_LIST = registerExportList({
  key: "students",
  module: "students",
  list: STUDENT_LIST_DEFINITION,
  filters: STUDENT_LIST_FILTERS,
  query: (scope, listQuery, db) =>
    listStudentsUnpaginated(scope, { filters: listQuery.filters, sort: listQuery.sort }, db),
  columns: [
    {
      key: "rollNo",
      header: "Roll number",
      audience: "campus_admin_student",
      sensitive: true,
      value: (row: StudentListRow) => row.rollNo,
    },
    {
      key: "fullName",
      header: "Full name",
      audience: "members",
      value: (row) => row.fullName,
    },
    {
      key: "officialEmail",
      header: "Official email",
      audience: "campus_admin_student",
      sensitive: true,
      value: (row) => row.officialEmail,
    },
    {
      key: "phone",
      header: "Phone",
      audience: "campus_admin_staff",
      sensitive: true,
      value: (row) => row.phone ?? null,
    },
    {
      key: "campus",
      header: "Campus",
      audience: "members",
      value: (row) => row.campusLabel,
    },
    {
      key: "batch",
      header: "Batch",
      audience: "members",
      value: (row) => row.batchLabel ?? null,
    },
    {
      key: "year",
      header: "Year",
      audience: "members",
      value: (row) => row.yearOfStudy,
    },
    {
      key: "section",
      header: "Section",
      audience: "members",
      value: (row) => row.sectionCode ?? null,
    },
    {
      key: "track",
      header: "Track",
      audience: "members",
      value: (row) => row.track ?? null,
    },
    {
      key: "status",
      header: "Status",
      audience: "campus_admin_student",
      value: (row) => row.status,
    },
    {
      key: "profileCompletion",
      header: "Profile completion (%)",
      audience: "campus_admin_student",
      value: (row) => row.profileCompletion,
    },
    {
      key: "activatedAt",
      header: "Activated at (IST)",
      audience: "campus_admin_student",
      value: (row) => row.activatedAt ?? null,
    },
    {
      key: "deactivatedAt",
      header: "Deactivated at (IST)",
      audience: "campus_admin_staff",
      value: (row) => row.deactivatedAt ?? null,
    },
    {
      key: "deactivationReason",
      header: "Deactivation reason",
      audience: "campus_admin_staff",
      sensitive: true,
      value: (row) => row.deactivationReason ?? null,
    },
  ],
});
