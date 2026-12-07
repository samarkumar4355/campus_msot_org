import {
  listAdminOpportunityRows,
  OPPORTUNITY_LIST,
  OPPORTUNITY_LIST_FILTERS,
} from "../opportunities";
import { registerExportList } from "./define";

export const OPPORTUNITIES_EXPORT = registerExportList({
  key: "opportunities",
  module: "opportunities",
  list: OPPORTUNITY_LIST,
  filters: OPPORTUNITY_LIST_FILTERS,
  query: (scope, query, db) => listAdminOpportunityRows(scope, query, db),
  columns: [
    {
      key: "title",
      header: "Title",
      audience: "campus_admin_student",
      value: (row) => row.opportunity.title,
    },
    {
      key: "organiser",
      header: "Organiser",
      audience: "campus_admin_student",
      value: (row) => row.opportunity.organiser,
    },
    {
      key: "category",
      header: "Category",
      audience: "campus_admin_student",
      value: (row) => row.opportunity.category,
    },
    {
      key: "status",
      header: "Publish status",
      audience: "campus_admin_student",
      value: (row) => row.opportunity.publishStatus,
    },
    {
      key: "lifecycle",
      header: "Lifecycle",
      audience: "campus_admin_student",
      value: (row) => row.opportunity.lifecycleStatus,
    },
    {
      key: "needsReview",
      header: "Needs review",
      audience: "campus_admin_student",
      value: (row) => row.opportunity.needsReview,
    },
    {
      key: "deadline",
      header: "Deadline (IST)",
      audience: "campus_admin_student",
      value: (row) => row.opportunity.deadlineAt,
    },
    {
      key: "mode",
      header: "Mode",
      audience: "campus_admin_student",
      value: (row) => row.opportunity.mode,
    },
    {
      key: "locations",
      header: "Locations",
      audience: "campus_admin_student",
      value: (row) => row.opportunity.locations.join("; "),
    },
    {
      key: "compensation",
      header: "Minimum compensation",
      audience: "campus_admin_student",
      value: (row) => row.opportunity.compMin,
    },
    {
      key: "currency",
      header: "Currency",
      audience: "campus_admin_student",
      value: (row) => row.opportunity.currency,
    },
    {
      key: "applyUrl",
      header: "Apply URL",
      audience: "campus_admin_student",
      value: (row) => row.opportunity.applyUrl,
    },
    {
      key: "ownerScope",
      header: "Owner scope",
      audience: "campus_admin_student",
      value: (row) => row.opportunity.ownerScope,
    },
    {
      key: "ownerCampusId",
      header: "Owner campus",
      audience: "campus_admin_student",
      value: (row) => row.opportunity.ownerCampusId,
    },
    {
      key: "targetsAll",
      header: "Targets all campuses",
      audience: "campus_admin_student",
      value: (row) => row.opportunity.targetsAll,
    },
    {
      key: "creator",
      header: "Created by",
      audience: "campus_admin_student",
      value: (row) => row.creator,
    },
    {
      key: "updater",
      header: "Updated by",
      audience: "campus_admin_student",
      value: (row) => row.updater,
    },
  ],
});
