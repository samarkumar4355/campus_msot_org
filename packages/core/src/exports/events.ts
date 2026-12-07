import { EVENT_LIST, EVENT_LIST_FILTERS, listAdminEventRows } from "../events";
import { registerExportList } from "./define";

export const EVENTS_EXPORT = registerExportList({
  key: "events",
  module: "events_clubs",
  list: EVENT_LIST,
  filters: EVENT_LIST_FILTERS,
  query: (scope, query, db) => listAdminEventRows(scope, query, db),
  columns: [
    {
      key: "title",
      header: "Title",
      audience: "campus_admin_student",
      value: (row) => row.event.title,
    },
    {
      key: "slug",
      header: "Slug",
      audience: "campus_admin_student",
      value: (row) => row.event.slug,
    },
    {
      key: "category",
      header: "Category",
      audience: "campus_admin_student",
      value: (row) => row.event.category,
    },
    {
      key: "visibility",
      header: "Visibility",
      audience: "campus_admin_student",
      value: (row) => row.event.visibility,
    },
    {
      key: "campus",
      header: "Campus",
      audience: "campus_admin_student",
      value: (row) => row.campusName ?? "Global (All campuses)",
    },
    {
      key: "startsAt",
      header: "Starts at (IST)",
      audience: "campus_admin_student",
      value: (row) => row.event.startsAt,
    },
    {
      key: "endsAt",
      header: "Ends at (IST)",
      audience: "campus_admin_student",
      value: (row) => row.event.endsAt,
    },
    {
      key: "registrationUrl",
      header: "Registration URL",
      audience: "campus_admin_student",
      value: (row) => row.event.registrationUrl,
    },
    {
      key: "posterUrl",
      header: "Poster URL",
      audience: "campus_admin_student",
      value: (row) => row.event.posterUrl,
    },
    {
      key: "speakerName",
      header: "Speaker",
      audience: "campus_admin_student",
      value: (row) => row.event.speakerName,
    },
    {
      key: "speakerConsent",
      header: "Speaker consent",
      audience: "campus_admin_student",
      value: (row) => row.event.speakerConsent,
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
