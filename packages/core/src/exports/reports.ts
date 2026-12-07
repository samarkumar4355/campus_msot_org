import { getReport, type ReportRow } from "../dal/reports";
import { ANALYTICS_FILTERS } from "../list/analytics";
import { REPORT_KEYS, REPORT_LIST } from "../list/reports";
import { registerExportList } from "./define";

export const REPORT_EXPORTS = REPORT_KEYS.map((key) =>
  registerExportList({
    key: `reports.${key}`,
    module: "reports",
    list: REPORT_LIST,
    filters: ANALYTICS_FILTERS,
    query: async (scope, query, db) => (await getReport(scope, key, query, db, true)).rows,
    columns: [
      {
        key: "campus",
        header: "Campus",
        audience: "campus_admin_student",
        value: (row) => row.campus,
      },
      {
        key: "group",
        header: "Group",
        audience: "campus_admin_student",
        value: (row) => row.group,
      },
      {
        key: "period",
        header: "Period (IST)",
        audience: "campus_admin_student",
        value: (row) => row.period,
      },
      {
        key: "metric",
        header: "Metric",
        audience: "campus_admin_student",
        value: (row) => row.metric,
      },
      {
        key: "value",
        header: "Value",
        audience: "campus_admin_student",
        sensitive: key === "campus-comparison",
        value: (row) => row.value,
      },
      {
        key: "denominator",
        header: "Denominator",
        audience: "campus_admin_student",
        value: (row) => row.denominator,
      },
      { key: "unit", header: "Unit", audience: "campus_admin_student", value: (row) => row.unit },
      ...(key === "action-required"
        ? [
            {
              key: "student",
              header: "Student",
              audience: "campus_admin_student" as const,
              sensitive: true,
              value: (row: ReportRow) => row.student,
            },
            {
              key: "rollNo",
              header: "Roll number",
              audience: "campus_admin_student" as const,
              sensitive: true,
              value: (row: ReportRow) => row.rollNo,
            },
            {
              key: "reasons",
              header: "Reason codes",
              audience: "campus_admin_student" as const,
              sensitive: true,
              value: (row: ReportRow) => row.reasons,
            },
            {
              key: "nextStep",
              header: "Next steps",
              audience: "campus_admin_student" as const,
              value: (row: ReportRow) => row.nextStep,
            },
          ]
        : []),
    ],
  }),
);
