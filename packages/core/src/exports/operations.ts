import { listAuditFeed } from "../dal/audit-feed";
import { listFollowup } from "../dal/campus-operations";
import { AUDIT_FILTERS, AUDIT_LIST, FOLLOWUP_FILTERS, FOLLOWUP_LIST } from "../list";
import { registerExportList } from "./define";

export const FOLLOWUP_EXPORT = registerExportList({
  key: "followup",
  module: "students",
  list: FOLLOWUP_LIST,
  filters: FOLLOWUP_FILTERS,
  query: async (scope, query, db) => (await listFollowup(scope, query, db, true)).rows,
  columns: [
    {
      key: "fullName",
      header: "Name",
      audience: "campus_admin_student",
      value: (row) => row.fullName,
    },
    {
      key: "rollNo",
      header: "Roll number",
      audience: "campus_admin_student",
      sensitive: true,
      value: (row) => row.rollNo,
    },
    { key: "batch", header: "Batch", audience: "campus_admin_student", value: (row) => row.batch },
    {
      key: "reasons",
      header: "Reason codes",
      audience: "campus_admin_student",
      sensitive: true,
      value: (row) => row.reasons.map((reason) => `${reason.code}: ${reason.detail}`).join("; "),
    },
    {
      key: "nextSteps",
      header: "Next steps",
      audience: "campus_admin_student",
      value: (row) => row.reasons.map((reason) => reason.nextStep).join("; "),
    },
  ],
});

export const AUDIT_EXPORT = registerExportList({
  key: "audit",
  module: "audit",
  list: AUDIT_LIST,
  filters: AUDIT_FILTERS,
  query: async (scope, query, db) => (await listAuditFeed(scope, query, db, true)).rows,
  columns: [
    {
      key: "at",
      header: "Time",
      audience: "campus_admin_student",
      value: (row) => new Date(row.at),
    },
    { key: "actor", header: "Actor", audience: "campus_admin_student", value: (row) => row.actor },
    {
      key: "action",
      header: "Action",
      audience: "campus_admin_student",
      value: (row) => row.action,
    },
    {
      key: "entityType",
      header: "Entity",
      audience: "campus_admin_student",
      value: (row) => row.entityType,
    },
    {
      key: "entityId",
      header: "Entity ID",
      audience: "campus_admin_student",
      value: (row) => row.entityId,
    },
    {
      key: "campus",
      header: "Campus",
      audience: "campus_admin_student",
      value: (row) => row.campus,
    },
    {
      key: "before",
      header: "Before",
      audience: "campus_admin_student",
      sensitive: true,
      value: (row) => JSON.stringify(row.before),
    },
    {
      key: "after",
      header: "After",
      audience: "campus_admin_student",
      sensitive: true,
      value: (row) => JSON.stringify(row.after),
    },
    {
      key: "redacted",
      header: "Sensitive values hidden",
      audience: "campus_admin_student",
      value: (row) => row.redacted,
    },
    {
      key: "metadata",
      header: "Metadata",
      audience: "super_admin",
      sensitive: true,
      value: (row) => JSON.stringify(row.metadata ?? null),
    },
  ],
});
