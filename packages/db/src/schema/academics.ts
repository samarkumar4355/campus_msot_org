import { sql } from "drizzle-orm";
import { check, date, numeric, pgTable, smallint, unique, uuid } from "drizzle-orm/pg-core";

import { user } from "./auth";
import { idColumn, timestamps } from "./columns";
import { student } from "./students";
import { academicSession } from "./tenancy";

/** SGPA per semester: the only academic mark Campus MSOT keeps. */
export const semesterResult = pgTable(
  "semester_result",
  {
    id: idColumn(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => student.id),
    semesterNo: smallint("semester_no").notNull(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => academicSession.id),
    sgpa: numeric("sgpa", { precision: 4, scale: 2 }).notNull(),
    publishedOn: date("published_on"),
    updatedBy: uuid("updated_by")
      .notNull()
      .references(() => user.id),
    ...timestamps(),
  },
  (t) => [
    unique("semester_student_number_key").on(t.studentId, t.semesterNo),
    check("semester_number_range", sql`${t.semesterNo} BETWEEN 1 AND 12`),
    check("semester_sgpa_range", sql`${t.sgpa} BETWEEN 0 AND 10`),
  ],
);
