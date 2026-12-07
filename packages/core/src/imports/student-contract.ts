import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";

import { schema } from "@campus-msot/db";

import {
  extractEmailDomain,
  matchesAllowedEmailDomain,
  normalizeEmail,
  normalizeRollNo,
} from "../auth";
import { correctStudentHandle } from "../dal/external-accounts";
import { RuleViolationError } from "../dal/rules";
import { createStudent, updateStudent } from "../dal/student-management";
import {
  isExternalAccountPlatform,
  normalizePhone,
  normalizePlatformHandle,
  PLATFORM_LABELS,
  type ExternalAccountPlatform,
  type NormalizedHandle,
  type ProfileHandlePlatform,
} from "../profiles";
import {
  CLEAR_TOKEN,
  ImportFileRejectionError,
  type ImportApplyHooks,
  type ImportApplyResult,
  type ImportContract,
  type ImportFieldCell,
  type ImportFieldDiff,
  type ImportPipelineContext,
  type ImportRowError,
  type PlannedImportRow,
  type ValidatedCsvRow,
} from "./types";

import type { Scope } from "../authz";

const {
  academicSession,
  allowedEmailDomain,
  batch,
  batchSessionYear,
  campus,
  enrolment,
  externalAccount,
  section,
  student,
  studentProfile,
  user,
} = schema;

export const STUDENT_ROSTER_REQUIRED_COLUMNS = ["roll_no"] as const;
export const STUDENT_ROSTER_ALLOWED_COLUMNS = [
  "roll_no",
  "name",
  "email",
  "year",
  "section",
  "phone",
  "track",
] as const;

/** SGPA columns belong to the dedicated SGPA import, never the roster import. */
export const ACADEMIC_IMPORT_COLUMNS = ["semester_no", "sgpa"] as const;

/** Marks Campus MSOT no longer keeps (SGPA is the only mark); a file with these is refused. */
export const REMOVED_MARK_COLUMNS = [
  "tenth_pct",
  "twelfth_pct",
  "cgpa",
  "active_backlogs",
  "attendance_pct",
  "kind",
  "sequence",
  "subject",
  "score",
  "max_score",
  "held_on",
] as const;

/** Handle columns (plan.md §14.1.2), parsed with the profile normalisers (Prompt 10.2). */
export const HANDLE_IMPORT_COLUMNS = [
  "github",
  "linkedin",
  "leetcode",
  "codeforces",
  "codechef",
  "gfg",
  "hackerrank",
] as const satisfies readonly ProfileHandlePlatform[];

export const STUDENT_IMPORT_ALLOWED_COLUMNS = [
  ...STUDENT_ROSTER_ALLOWED_COLUMNS,
  ...HANDLE_IMPORT_COLUMNS,
] as const;

const ALLOWED_COLUMN_SET = new Set<string>(STUDENT_IMPORT_ALLOWED_COLUMNS);
const ACADEMIC_SET = new Set<string>(ACADEMIC_IMPORT_COLUMNS);
const REMOVED_MARK_SET = new Set<string>(REMOVED_MARK_COLUMNS);

const INTEGER_STRING_RE = /^\d+$/;
const EMAIL_CHECK = z.email("Enter a valid email address.");

export const studentImportHeaderSchema = z.array(z.string()).superRefine((headers, ctx) => {
  if (headers.length === 0) {
    ctx.addIssue({ code: "custom", message: "The CSV header row is empty." });
    return;
  }

  const seen = new Set<string>();
  const duplicates = new Set<string>();
  let hasEmptyHeader = false;
  for (const col of headers) {
    if (col === "") {
      hasEmptyHeader = true;
      continue;
    }
    if (seen.has(col)) duplicates.add(col);
    seen.add(col);
  }

  if (hasEmptyHeader) {
    ctx.addIssue({
      code: "custom",
      message: "CSV header contains an empty column name. Remove trailing or blank columns.",
    });
  }
  if (duplicates.size > 0) {
    ctx.addIssue({
      code: "custom",
      message: `Duplicate column(s) in CSV header: ${Array.from(duplicates).join(", ")}.`,
    });
  }

  const academicFound = headers.filter((h) => ACADEMIC_SET.has(h));
  if (academicFound.length > 0) {
    ctx.addIssue({
      code: "custom",
      message: `SGPA is uploaded through the dedicated SGPA import, not the roster import (${academicFound.join(", ")}).`,
    });
  }
  const removedFound = headers.filter((h) => REMOVED_MARK_SET.has(h));
  if (removedFound.length > 0) {
    ctx.addIssue({
      code: "custom",
      message: `Campus MSOT keeps only SGPA. Remove these columns and upload again (${removedFound.join(", ")}).`,
    });
  }

  for (const req of STUDENT_ROSTER_REQUIRED_COLUMNS) {
    if (!seen.has(req)) {
      ctx.addIssue({
        code: "custom",
        message: `Missing required column: ${req}.`,
      });
    }
  }

  const unknown = headers.filter(
    (h) =>
      h !== "" && !ALLOWED_COLUMN_SET.has(h) && !ACADEMIC_SET.has(h) && !REMOVED_MARK_SET.has(h),
  );
  if (unknown.length > 0) {
    ctx.addIssue({
      code: "custom",
      message: `Unknown column(s): ${unknown.join(", ")}. Allowed columns: ${STUDENT_IMPORT_ALLOWED_COLUMNS.join(", ")}.`,
    });
  }
});

/** Audiences that may read and write a student's phone (FIELD_REGISTRY ceiling `campus_admin_staff`). */
function canUsePhone(scope: Scope): boolean {
  return scope.audience === "campus_admin_staff" || scope.audience === "super_admin";
}

/**
 * Columns this uploader may not use reject the whole file (plan.md §14.1.1 step 2). A student
 * campus admin (President, VP) cannot see phone numbers, so a `phone` column is refused rather than
 * silently ignored.
 */
export function assertStudentImportColumnsAllowed(scope: Scope, headers: readonly string[]): void {
  if (headers.includes("phone") && !canUsePhone(scope)) {
    throw new ImportFileRejectionError(
      "column_not_permitted",
      "The phone column can only be imported by staff campus admins and Mirai HQ. Remove the phone column and upload the file again.",
      ["phone"],
    );
  }
}

/** Normalize E.164 or 10-digit Indian mobile numbers to canonical E.164 (shared with profiles). */
export const normalizeImportPhone = normalizePhone;

function parseCellState(
  raw: string | undefined,
):
  | { readonly kind: "empty" }
  | { readonly kind: "clear" }
  | { readonly kind: "set"; readonly value: string } {
  if (raw === undefined) return { kind: "empty" };
  const trimmed = raw.trim();
  if (trimmed === "") return { kind: "empty" };
  if (trimmed === CLEAR_TOKEN) return { kind: "clear" };
  return { kind: "set", value: trimmed };
}

export interface StudentImportParsedRow {
  readonly rollNo: string;
  readonly name: ImportFieldCell<string>;
  readonly email: ImportFieldCell<string>;
  readonly year: ImportFieldCell<number>;
  readonly section: ImportFieldCell<string>;
  readonly phone: ImportFieldCell<string>;
  readonly track: ImportFieldCell<string>;
  /** Only columns with a value (`set`) or `__CLEAR__` appear; an empty cell means no change. */
  readonly handles: Readonly<
    Partial<Record<ProfileHandlePlatform, ImportFieldCell<NormalizedHandle>>>
  >;
}

export type StudentImportHandles = Readonly<
  Partial<Record<ProfileHandlePlatform, NormalizedHandle | null>>
>;

export const studentImportRowSchema: z.ZodType<StudentImportParsedRow> = z
  .record(z.string(), z.string())
  .transform((raw, ctx): StudentImportParsedRow => {
    const rollCell = parseCellState(raw.roll_no);
    let rollNo = "";
    if (rollCell.kind === "empty") {
      ctx.addIssue({ code: "custom", path: ["roll_no"], message: "roll_no is required." });
    } else if (rollCell.kind === "clear") {
      ctx.addIssue({
        code: "custom",
        path: ["roll_no"],
        message: "roll_no cannot be cleared with __CLEAR__.",
      });
    } else {
      rollNo = normalizeRollNo(rollCell.value);
      if (rollNo.length > 40) {
        ctx.addIssue({
          code: "custom",
          path: ["roll_no"],
          message: "roll_no must be at most 40 characters.",
        });
      }
    }

    const nameRaw = parseCellState(raw.name);
    let name: ImportFieldCell<string> = { kind: "empty" };
    if (nameRaw.kind === "clear") {
      ctx.addIssue({
        code: "custom",
        path: ["name"],
        message: "name cannot be cleared with __CLEAR__.",
      });
    } else if (nameRaw.kind === "set") {
      if (nameRaw.value.length < 2 || nameRaw.value.length > 120) {
        ctx.addIssue({
          code: "custom",
          path: ["name"],
          message: "name must be between 2 and 120 characters.",
        });
      } else {
        name = { kind: "set", value: nameRaw.value };
      }
    }

    const emailRaw = parseCellState(raw.email);
    let email: ImportFieldCell<string> = { kind: "empty" };
    if (emailRaw.kind === "clear") {
      ctx.addIssue({
        code: "custom",
        path: ["email"],
        message: "email cannot be cleared with __CLEAR__.",
      });
    } else if (emailRaw.kind === "set") {
      const normalized = normalizeEmail(emailRaw.value);
      const checked = EMAIL_CHECK.safeParse(normalized);
      if (!checked.success) {
        ctx.addIssue({
          code: "custom",
          path: ["email"],
          message: checked.error.issues[0]?.message ?? "Enter a valid email address.",
        });
      } else {
        email = { kind: "set", value: normalized };
      }
    }

    const yearRaw = parseCellState(raw.year);
    let year: ImportFieldCell<number> = { kind: "empty" };
    if (yearRaw.kind === "clear") {
      ctx.addIssue({
        code: "custom",
        path: ["year"],
        message: "year cannot be cleared with __CLEAR__.",
      });
    } else if (yearRaw.kind === "set") {
      if (!INTEGER_STRING_RE.test(yearRaw.value)) {
        ctx.addIssue({
          code: "custom",
          path: ["year"],
          message: "year must be a whole number between 1 and 6.",
        });
      } else {
        const num = Number.parseInt(yearRaw.value, 10);
        if (num < 1 || num > 6) {
          ctx.addIssue({
            code: "custom",
            path: ["year"],
            message: "year must be between 1 and 6.",
          });
        } else {
          year = { kind: "set", value: num };
        }
      }
    }

    const sectionRaw = parseCellState(raw.section);
    let sectionCell: ImportFieldCell<string> = { kind: "empty" };
    if (sectionRaw.kind === "clear") {
      sectionCell = { kind: "clear" };
    } else if (sectionRaw.kind === "set") {
      if (sectionRaw.value.length > 16) {
        ctx.addIssue({
          code: "custom",
          path: ["section"],
          message: "section must be at most 16 characters.",
        });
      } else {
        sectionCell = { kind: "set", value: sectionRaw.value };
      }
    }

    const phoneRaw = parseCellState(raw.phone);
    let phone: ImportFieldCell<string> = { kind: "empty" };
    if (phoneRaw.kind === "clear") {
      phone = { kind: "clear" };
    } else if (phoneRaw.kind === "set") {
      const phoneNormalized = normalizeImportPhone(phoneRaw.value);
      if (!phoneNormalized.ok) {
        ctx.addIssue({
          code: "custom",
          path: ["phone"],
          message: phoneNormalized.message,
        });
      } else {
        phone = { kind: "set", value: phoneNormalized.value };
      }
    }

    const trackRaw = parseCellState(raw.track);
    let track: ImportFieldCell<string> = { kind: "empty" };
    if (trackRaw.kind === "clear") {
      track = { kind: "clear" };
    } else if (trackRaw.kind === "set") {
      if (trackRaw.value.length > 80) {
        ctx.addIssue({
          code: "custom",
          path: ["track"],
          message: "track must be at most 80 characters.",
        });
      } else {
        track = { kind: "set", value: trackRaw.value };
      }
    }

    const handles: Partial<Record<ProfileHandlePlatform, ImportFieldCell<NormalizedHandle>>> = {};
    for (const platform of HANDLE_IMPORT_COLUMNS) {
      const cell = parseCellState(raw[platform]);
      if (cell.kind === "clear") {
        handles[platform] = { kind: "clear" };
      } else if (cell.kind === "set") {
        const normalized = normalizePlatformHandle(platform, cell.value);
        if (!normalized.ok) {
          ctx.addIssue({ code: "custom", path: [platform], message: normalized.error.message });
        } else {
          handles[platform] = { kind: "set", value: normalized.value };
        }
      }
    }

    return {
      rollNo,
      name,
      email,
      year,
      section: sectionCell,
      phone,
      track,
      handles,
    };
  });

export interface StudentImportBatchRef {
  readonly id: string;
  readonly label: string;
  readonly yearOfStudy: number;
}

export interface StudentImportRefs {
  readonly campus: {
    readonly id: string;
    readonly name: string;
    readonly displayLabel: string | null;
    readonly rollNoPattern: RegExp | null;
    readonly configuredTracks: ReadonlyMap<string, string> | null;
  };
  readonly currentSession: {
    readonly id: string;
    readonly label: string;
  };
  readonly batchesByYear: ReadonlyMap<number, readonly StudentImportBatchRef[]>;
  readonly batchYearById: ReadonlyMap<string, number>;
  readonly sectionsByBatchId: ReadonlyMap<
    string,
    ReadonlyMap<string, { readonly id: string; readonly code: string }>
  >;
  readonly allowedStudentDomains: readonly string[];
}

export interface MatchedCampusStudent {
  readonly id: string;
  readonly campusId: string;
  readonly rollNo: string;
  readonly fullName: string;
  readonly officialEmail: string;
  readonly phone: string | null;
  readonly status: "invited" | "active" | "inactive" | "graduated" | "transferred";
  readonly userId: string | null;
  readonly batchId: string | null;
  readonly batchLabel: string | null;
  readonly sectionId: string | null;
  readonly sectionCode: string | null;
  readonly track: string | null;
  /** Active handles (and the LinkedIn profile URL) by platform. */
  readonly handles: ReadonlyMap<ProfileHandlePlatform, NormalizedHandle>;
}

export interface StudentImportExistingMatches {
  readonly sameCampusByRollNo: ReadonlyMap<string, MatchedCampusStudent>;
  readonly otherCampusByRollNo: ReadonlyMap<
    string,
    { readonly rollNo: string; readonly campusId: string; readonly campusName: string }
  >;
  readonly studentByEmail: ReadonlyMap<
    string,
    { readonly id: string; readonly campusId: string; readonly rollNo: string }
  >;
  readonly userByEmail: ReadonlyMap<string, { readonly id: string; readonly email: string }>;
  /** Active holders of the handles in the file, keyed `platform:handle_normalized`. */
  readonly handleHolders: ReadonlyMap<
    string,
    { readonly studentId: string; readonly campusId: string; readonly rollNo: string }
  >;
}

const handleKey = (platform: string, handleNormalized: string) =>
  `${platform}:${handleNormalized.toLowerCase()}`;

export interface StudentCreatePayload extends Record<string, unknown> {
  readonly kind: "create";
  readonly rollNo: string;
  readonly fullName: string;
  readonly officialEmail: string;
  readonly batchId: string;
  readonly batchLabel: string;
  readonly yearOfStudy: number;
  readonly sectionId: string | null;
  readonly sectionCode: string | null;
  readonly phone: string | null;
  readonly track: string | null;
  readonly handles: StudentImportHandles;
}

export interface StudentUpdatePayload extends Record<string, unknown> {
  readonly kind: "update";
  readonly studentId: string;
  readonly rollNo: string;
  readonly fullName?: string;
  readonly officialEmail?: string;
  readonly batchId?: string;
  readonly batchLabel?: string;
  readonly yearOfStudy?: number;
  readonly sectionId?: string | null;
  readonly sectionCode?: string | null;
  readonly phone?: string | null;
  readonly track?: string | null;
  /** Whether any roster field (not only handles) changes. */
  readonly rosterChanged?: boolean;
  /** Handle changes only (`null` clears). Present only when at least one handle changes. */
  readonly handles?: StudentImportHandles;
}

export interface StudentNoopPayload extends Record<string, unknown> {
  readonly kind: "unchanged" | "reject";
  readonly rollNo: string | null;
}

export type StudentImportPlannedPayload =
  StudentCreatePayload | StudentUpdatePayload | StudentNoopPayload;

function compileRollPattern(settings: Record<string, unknown>): RegExp | null {
  const raw = settings.rollNoPattern;
  if (typeof raw !== "string" || raw.trim().length === 0) return null;
  try {
    return new RegExp(raw);
  } catch {
    return null;
  }
}

function readConfiguredTracks(
  settings: Record<string, unknown>,
): ReadonlyMap<string, string> | null {
  const raw = settings.tracks;
  if (!Array.isArray(raw)) return null;
  const entries = raw.filter((v): v is string => typeof v === "string" && v.trim().length > 0);
  if (entries.length === 0) return null;
  return new Map(entries.map((label) => [label.trim().toLowerCase(), label.trim()]));
}

export async function resolveStudentImportRefs(
  ctx: ImportPipelineContext,
): Promise<StudentImportRefs> {
  const [campusRow] = await ctx.db
    .select({
      id: campus.id,
      name: campus.name,
      displayLabel: campus.displayLabel,
      status: campus.status,
      settings: campus.settings,
    })
    .from(campus)
    .where(eq(campus.id, ctx.campusId))
    .limit(1);

  if (!campusRow) {
    throw new RuleViolationError(
      "That campus no longer exists. Choose a campus from the list.",
      "campusId",
      "campus_not_found",
    );
  }
  if (campusRow.status !== "active") {
    throw new RuleViolationError(
      "Students can only be imported into an active campus. Choose an active campus, or ask Mirai HQ to reactivate this one.",
      "campusId",
      "campus_not_active",
    );
  }

  const [sessionRow] = await ctx.db
    .select({ id: academicSession.id, label: academicSession.label })
    .from(academicSession)
    .where(eq(academicSession.isCurrent, true))
    .limit(1);

  if (!sessionRow) {
    throw new RuleViolationError(
      "No current academic session is configured. Set a current session in HQ before importing students.",
      undefined,
      "no_current_session",
    );
  }

  const batchRows = await ctx.db
    .select({
      id: batch.id,
      label: batch.label,
      yearOfStudy: batchSessionYear.yearOfStudy,
    })
    .from(batch)
    .innerJoin(batchSessionYear, eq(batchSessionYear.batchId, batch.id))
    .where(
      and(
        eq(batch.campusId, ctx.campusId),
        eq(batch.status, "active"),
        eq(batchSessionYear.sessionId, sessionRow.id),
      ),
    );

  const batchesByYear = new Map<number, StudentImportBatchRef[]>();
  const batchYearById = new Map<string, number>();
  for (const b of batchRows) {
    const existing = batchesByYear.get(b.yearOfStudy) ?? [];
    existing.push({ id: b.id, label: b.label, yearOfStudy: b.yearOfStudy });
    batchesByYear.set(b.yearOfStudy, existing);
    batchYearById.set(b.id, b.yearOfStudy);
  }

  const allCampusBatches = await ctx.db
    .select({ id: batch.id })
    .from(batch)
    .where(eq(batch.campusId, ctx.campusId));
  const batchIds = allCampusBatches.map((b) => b.id);

  const sectionsByBatchId = new Map<
    string,
    Map<string, { readonly id: string; readonly code: string }>
  >();
  if (batchIds.length > 0) {
    const sectionRows = await ctx.db
      .select({ id: section.id, batchId: section.batchId, code: section.code })
      .from(section)
      .where(inArray(section.batchId, batchIds));
    for (const sec of sectionRows) {
      let map = sectionsByBatchId.get(sec.batchId);
      if (!map) {
        map = new Map();
        sectionsByBatchId.set(sec.batchId, map);
      }
      map.set(sec.code.trim().toLowerCase(), { id: sec.id, code: sec.code });
    }
  }

  const domainRows = await ctx.db
    .select({ domain: allowedEmailDomain.domain })
    .from(allowedEmailDomain)
    .where(and(eq(allowedEmailDomain.kind, "student"), eq(allowedEmailDomain.active, true)));

  return {
    campus: {
      id: campusRow.id,
      name: campusRow.name,
      displayLabel: campusRow.displayLabel,
      rollNoPattern: compileRollPattern(campusRow.settings),
      configuredTracks: readConfiguredTracks(campusRow.settings),
    },
    currentSession: sessionRow,
    batchesByYear,
    batchYearById,
    sectionsByBatchId,
    allowedStudentDomains: domainRows.map((d) => d.domain),
  };
}

export async function matchExistingStudentsForImport(
  ctx: ImportPipelineContext,
  rows: readonly ValidatedCsvRow<StudentImportParsedRow>[],
): Promise<StudentImportExistingMatches> {
  const rollNosSet = new Set<string>();
  const emailsSet = new Set<string>();

  for (const row of rows) {
    const rawRoll = row.raw.roll_no?.trim();
    if (rawRoll && rawRoll !== CLEAR_TOKEN) {
      rollNosSet.add(normalizeRollNo(rawRoll));
    }
    if (row.parsed?.email.kind === "set") {
      emailsSet.add(row.parsed.email.value);
    }
  }

  const rollNos = Array.from(rollNosSet);
  const emails = Array.from(emailsSet);

  const sameCampusByRollNo = new Map<string, MatchedCampusStudent>();
  const otherCampusByRollNo = new Map<
    string,
    { readonly rollNo: string; readonly campusId: string; readonly campusName: string }
  >();

  if (rollNos.length > 0) {
    const matchedRows = await ctx.db
      .select({
        id: student.id,
        campusId: student.campusId,
        campusName: campus.name,
        campusDisplayLabel: campus.displayLabel,
        rollNo: student.rollNo,
        fullName: student.fullName,
        officialEmail: student.officialEmail,
        phone: student.phone,
        status: student.status,
        userId: student.userId,
        track: studentProfile.track,
        linkedinUrl: studentProfile.linkedinUrl,
        batchId: enrolment.batchId,
        batchLabel: batch.label,
        sectionId: enrolment.sectionId,
        sectionCode: section.code,
      })
      .from(student)
      .innerJoin(campus, eq(campus.id, student.campusId))
      .leftJoin(studentProfile, eq(studentProfile.studentId, student.id))
      .leftJoin(enrolment, and(eq(enrolment.studentId, student.id), eq(enrolment.isActive, true)))
      .leftJoin(batch, eq(batch.id, enrolment.batchId))
      .leftJoin(section, eq(section.id, enrolment.sectionId))
      .where(inArray(student.rollNo, rollNos));

    for (const r of matchedRows) {
      const normalizedRoll = normalizeRollNo(r.rollNo);
      if (r.campusId === ctx.campusId) {
        sameCampusByRollNo.set(normalizedRoll, {
          id: r.id,
          campusId: r.campusId,
          rollNo: r.rollNo,
          fullName: r.fullName,
          officialEmail: r.officialEmail,
          phone: r.phone,
          status: r.status,
          userId: r.userId,
          batchId: r.batchId ?? null,
          batchLabel: r.batchLabel ?? null,
          sectionId: r.sectionId ?? null,
          sectionCode: r.sectionCode ?? null,
          track: r.track ?? null,
          handles: linkedinHandles(r.linkedinUrl),
        });
      } else {
        otherCampusByRollNo.set(normalizedRoll, {
          rollNo: r.rollNo,
          campusId: r.campusId,
          campusName: r.campusDisplayLabel ?? r.campusName,
        });
      }
    }
  }

  const studentByEmail = new Map<
    string,
    { readonly id: string; readonly campusId: string; readonly rollNo: string }
  >();
  const userByEmail = new Map<string, { readonly id: string; readonly email: string }>();

  if (emails.length > 0) {
    const existingStudentsByEmail = await ctx.db
      .select({
        id: student.id,
        campusId: student.campusId,
        rollNo: student.rollNo,
        officialEmail: student.officialEmail,
      })
      .from(student)
      .where(inArray(student.officialEmail, emails));

    for (const s of existingStudentsByEmail) {
      studentByEmail.set(normalizeEmail(s.officialEmail), {
        id: s.id,
        campusId: s.campusId,
        rollNo: s.rollNo,
      });
    }

    const existingUsersByEmail = await ctx.db
      .select({ id: user.id, email: user.email })
      .from(user)
      .where(inArray(user.email, emails));

    for (const u of existingUsersByEmail) {
      userByEmail.set(normalizeEmail(u.email), { id: u.id, email: u.email });
    }
  }

  // Current handles of the matched students (one query), merged into their LinkedIn entry.
  const matchedIds = [...sameCampusByRollNo.values()].map((m) => m.id);
  if (matchedIds.length > 0) {
    const handleRows = await ctx.db
      .select({
        studentId: externalAccount.studentId,
        platform: externalAccount.platform,
        handle: externalAccount.handle,
        handleNormalized: externalAccount.handleNormalized,
        profileUrl: externalAccount.profileUrl,
      })
      .from(externalAccount)
      .where(and(inArray(externalAccount.studentId, matchedIds), eq(externalAccount.active, true)));
    const byStudent = new Map<string, MatchedCampusStudent>(
      [...sameCampusByRollNo.values()].map((m) => [m.id, m] as const),
    );
    for (const h of handleRows) {
      const m = byStudent.get(h.studentId);
      if (!m) continue;
      (m.handles as Map<ProfileHandlePlatform, NormalizedHandle>).set(h.platform, {
        platform: h.platform,
        handle: h.handle,
        handleNormalized: h.handleNormalized.toLowerCase(),
        url: h.profileUrl,
      });
    }
  }

  // Who currently holds each handle named in the file (one query per platform present).
  const handleHolders = new Map<
    string,
    { readonly studentId: string; readonly campusId: string; readonly rollNo: string }
  >();
  const wanted = new Map<string, Set<string>>();
  for (const row of rows) {
    for (const [platform, cell] of Object.entries(row.parsed?.handles ?? {})) {
      if (cell?.kind !== "set" || !isExternalAccountPlatform(platform as ProfileHandlePlatform)) {
        continue;
      }
      const set = wanted.get(platform) ?? new Set<string>();
      set.add(cell.value.handleNormalized);
      wanted.set(platform, set);
    }
  }
  for (const [platform, handles] of wanted) {
    const holders = await ctx.db
      .select({
        studentId: externalAccount.studentId,
        handleNormalized: externalAccount.handleNormalized,
        campusId: student.campusId,
        rollNo: student.rollNo,
      })
      .from(externalAccount)
      .innerJoin(student, eq(student.id, externalAccount.studentId))
      .where(
        and(
          eq(externalAccount.platform, platform as ExternalAccountPlatform),
          eq(externalAccount.active, true),
          inArray(externalAccount.handleNormalized, [...handles]),
        ),
      );
    for (const h of holders) {
      handleHolders.set(handleKey(platform, h.handleNormalized), {
        studentId: h.studentId,
        campusId: h.campusId,
        rollNo: h.rollNo,
      });
    }
  }

  return {
    sameCampusByRollNo,
    otherCampusByRollNo,
    studentByEmail,
    userByEmail,
    handleHolders,
  };
}

function linkedinHandles(
  url: string | null | undefined,
): Map<ProfileHandlePlatform, NormalizedHandle> {
  const map = new Map<ProfileHandlePlatform, NormalizedHandle>();
  if (url) {
    const parsed = normalizePlatformHandle("linkedin", url);
    if (parsed.ok) map.set("linkedin", parsed.value);
  }
  return map;
}

interface HandlePlan {
  readonly errors: ImportRowError[];
  readonly diff: ImportFieldDiff[];
  readonly changes: Partial<Record<ProfileHandlePlatform, NormalizedHandle | null>>;
}

/**
 * Plan the handle columns of one row (plan.md §14.1.2): empty = no change, `__CLEAR__` = unlink,
 * a handle held by another active student = row rejected, the same handle twice in the file =
 * every copy rejected.
 */
function planHandles(
  parsed: StudentImportParsedRow,
  matched: MatchedCampusStudent | undefined,
  existing: StudentImportExistingMatches,
  fileHandleRows: ReadonlyMap<string, readonly number[]>,
  scope: Scope,
): HandlePlan {
  const errors: ImportRowError[] = [];
  const diff: ImportFieldDiff[] = [];
  const changes: Partial<Record<ProfileHandlePlatform, NormalizedHandle | null>> = {};
  for (const platform of HANDLE_IMPORT_COLUMNS) {
    const cell = parsed.handles[platform];
    if (!cell) continue;
    const label = PLATFORM_LABELS[platform];
    const current = matched?.handles.get(platform) ?? null;
    if (cell.kind === "clear") {
      if (current) {
        changes[platform] = null;
        diff.push({ field: platform, label, kind: "clear", before: current.handle, after: null });
      }
      continue;
    }
    if (cell.kind !== "set") continue;
    const value = cell.value;
    if (isExternalAccountPlatform(platform)) {
      const dupRows = fileHandleRows.get(handleKey(platform, value.handleNormalized)) ?? [];
      if (dupRows.length > 1) {
        errors.push({
          field: platform,
          code: "duplicate_handle_in_file",
          message: `${label} handle "${value.handle}" appears ${dupRows.length} times in the file (rows ${dupRows.join(", ")}). A handle can belong to only one student.`,
        });
        continue;
      }
      const holder = existing.handleHolders.get(handleKey(platform, value.handleNormalized));
      if (holder && holder.studentId !== matched?.id) {
        const visible = scope.campusIds === "all" || scope.campusIds.includes(holder.campusId);
        errors.push({
          field: platform,
          code: "handle_conflict",
          message: visible
            ? `${label} handle "${value.handle}" is already linked to student ${holder.rollNo}. Remove it there first, or fix this row.`
            : `${label} handle "${value.handle}" is already linked to a student on another campus. Check the handle, or ask Mirai HQ to resolve it.`,
        });
        continue;
      }
    }
    if (current && current.handle === value.handle && current.url === value.url) continue;
    changes[platform] = value;
    diff.push({
      field: platform,
      label,
      kind: current ? "change" : "set",
      before: current?.handle ?? null,
      after: value.handle,
    });
  }
  return { errors, diff, changes };
}

function sectionChoices(refs: StudentImportRefs, batchId: string): string {
  const codes = [...(refs.sectionsByBatchId.get(batchId)?.values() ?? [])]
    .map((s) => s.code)
    .sort();
  return codes.length > 0
    ? `Use one of: ${codes.join(", ")}, or leave section empty.`
    : "This batch has no sections yet: leave section empty.";
}

function isEmailDomainAllowed(email: string, allowedDomains: readonly string[]): boolean {
  const domain = extractEmailDomain(email);
  if (!domain) return false;
  return allowedDomains.some((pattern) => matchesAllowedEmailDomain(domain, pattern));
}

export function diffStudentImportRows(
  ctx: ImportPipelineContext,
  rows: readonly ValidatedCsvRow<StudentImportParsedRow>[],
  refs: StudentImportRefs,
  existing: StudentImportExistingMatches,
): PlannedImportRow<StudentImportPlannedPayload>[] {
  const canSeePhone = canUsePhone(ctx.scope);

  // In-file duplicates: every occurrence is rejected (plan.md §14.1.1 step 3), because the file does
  // not say which copy is correct. The message lists all rows so the uploader can fix the source.
  const rollRows = new Map<string, number[]>();
  const emailRows = new Map<string, number[]>();
  const fileHandleRows = new Map<string, number[]>();
  const rollKey = (row: ValidatedCsvRow<StudentImportParsedRow>): string | null => {
    const rawRoll = row.raw.roll_no?.trim();
    return rawRoll && rawRoll !== CLEAR_TOKEN ? normalizeRollNo(rawRoll) : null;
  };
  for (const row of rows) {
    const roll = rollKey(row);
    if (roll) rollRows.set(roll, [...(rollRows.get(roll) ?? []), row.rowNo]);
    if (row.parsed?.email.kind === "set") {
      const email = row.parsed.email.value;
      emailRows.set(email, [...(emailRows.get(email) ?? []), row.rowNo]);
    }
    for (const [platform, cell] of Object.entries(row.parsed?.handles ?? {})) {
      if (cell?.kind !== "set") continue;
      const key = handleKey(platform, cell.value.handleNormalized);
      fileHandleRows.set(key, [...(fileHandleRows.get(key) ?? []), row.rowNo]);
    }
  }

  return rows.map((row): PlannedImportRow<StudentImportPlannedPayload> => {
    const normalizedRollForDup = rollKey(row);

    const errors: ImportRowError[] = [...row.errors];

    const dupRollRows = normalizedRollForDup ? (rollRows.get(normalizedRollForDup) ?? []) : [];
    if (dupRollRows.length > 1) {
      errors.push({
        field: "roll_no",
        code: "duplicate_roll_no_in_file",
        message: `roll_no "${normalizedRollForDup}" appears ${dupRollRows.length} times in the file (rows ${dupRollRows.join(", ")}). Keep one row per student.`,
      });
    }

    if (row.parsed?.email.kind === "set") {
      const dupEmailRows = emailRows.get(row.parsed.email.value) ?? [];
      if (dupEmailRows.length > 1) {
        errors.push({
          field: "email",
          code: "duplicate_email_in_file",
          message: `email "${row.parsed.email.value}" appears ${dupEmailRows.length} times in the file (rows ${dupEmailRows.join(", ")}). Each student needs a unique email.`,
        });
      }
    }

    if (!row.parsed) {
      return {
        rowNo: row.rowNo,
        action: "reject",
        targetStudentId: null,
        errors,
        parsed: { kind: "reject", rollNo: normalizedRollForDup },
        diff: [],
      };
    }

    const parsed = row.parsed;
    const rollNo = parsed.rollNo;

    // Match key is the roll number within the importing campus. Only a roll number that is unknown
    // here but exists on another campus is rejected (plan.md §14.1.2).
    const otherCampusMatch = existing.sameCampusByRollNo.has(rollNo)
      ? undefined
      : existing.otherCampusByRollNo.get(rollNo);
    if (otherCampusMatch) {
      errors.push({
        field: "roll_no",
        code: "cross_campus_roll_no",
        message: `roll_no ${rollNo} belongs to campus ${otherCampusMatch.campusName}. Students move between campuses only through an HQ transfer.`,
      });
      return {
        rowNo: row.rowNo,
        action: "reject",
        targetStudentId: null,
        errors,
        parsed: { kind: "reject", rollNo },
        diff: [],
      };
    }

    if (refs.campus.rollNoPattern && !refs.campus.rollNoPattern.test(rollNo)) {
      errors.push({
        field: "roll_no",
        code: "student_roll_pattern",
        message: `Roll number "${rollNo}" does not match this campus's roll-number format (${refs.campus.rollNoPattern.source}). Check the roll number.`,
      });
    }

    let resolvedTrackCell = parsed.track;
    if (parsed.track.kind === "set" && refs.campus.configuredTracks) {
      const canonical = refs.campus.configuredTracks.get(parsed.track.value.toLowerCase());
      if (!canonical) {
        errors.push({
          field: "track",
          code: "invalid_track",
          message: `Track "${parsed.track.value}" is not in the configured campus tracks (${Array.from(refs.campus.configuredTracks.values()).join(", ")}).`,
        });
      } else {
        resolvedTrackCell = { kind: "set", value: canonical };
      }
    }

    const matched = existing.sameCampusByRollNo.get(rollNo);
    const handlePlan = planHandles(parsed, matched, existing, fileHandleRows, ctx.scope);
    errors.push(...handlePlan.errors);

    if (parsed.email.kind === "set") {
      const email = parsed.email.value;
      const emailChanged = !matched || email !== matched.officialEmail.toLowerCase();
      if (emailChanged && !isEmailDomainAllowed(email, refs.allowedStudentDomains)) {
        errors.push({
          field: "email",
          code: "disallowed_email_domain",
          message: `email "${email}" is not on an allowed student domain. Use the student's official college email.`,
        });
      }

      const takenStudent = existing.studentByEmail.get(email);
      if (takenStudent && (!matched || takenStudent.id !== matched.id)) {
        errors.push({
          field: "email",
          code: "duplicate_email",
          message: `email "${email}" already belongs to another student (${takenStudent.rollNo}).`,
        });
      }

      const takenUser = existing.userByEmail.get(email);
      if (takenUser && (!matched || takenUser.id !== matched.userId)) {
        errors.push({
          field: "email",
          code: "duplicate_email",
          message: `email "${email}" is already used by another account. Use the student's own official email.`,
        });
      }
    }

    // ── Create path ─────────────────────────────────────────────────────────────────────────────
    if (!matched) {
      if (parsed.name.kind !== "set") {
        errors.push({
          field: "name",
          code: "required_for_new_student",
          message: "name is required for new students.",
        });
      }
      if (parsed.email.kind !== "set") {
        errors.push({
          field: "email",
          code: "required_for_new_student",
          message: "email is required for new students.",
        });
      }
      if (parsed.year.kind !== "set") {
        errors.push({
          field: "year",
          code: "required_for_new_student",
          message: "year is required for new students.",
        });
      }

      let resolvedBatch: StudentImportBatchRef | null = null;
      if (parsed.year.kind === "set") {
        const candidates = refs.batchesByYear.get(parsed.year.value) ?? [];
        if (candidates.length === 0) {
          errors.push({
            field: "year",
            code: "batch_year_not_found",
            message: `No active batch is mapped to year ${parsed.year.value} in session ${refs.currentSession.label}. Check the year, or ask Mirai HQ to map a batch to it.`,
          });
        } else if (candidates.length > 1) {
          errors.push({
            field: "year",
            code: "ambiguous_batch_year",
            message: `Multiple active batches map to year ${parsed.year.value} in session ${refs.currentSession.label}. Ask Mirai HQ to fix the year map; until then add these students one by one.`,
          });
        } else {
          resolvedBatch = candidates[0]!;
        }
      }

      let resolvedSection: { readonly id: string; readonly code: string } | null = null;
      if (parsed.section.kind === "set" && resolvedBatch) {
        const batchSections = refs.sectionsByBatchId.get(resolvedBatch.id);
        const foundSection = batchSections?.get(parsed.section.value.toLowerCase()) ?? null;
        if (!foundSection) {
          errors.push({
            field: "section",
            code: "section_not_found",
            message: `Section "${parsed.section.value}" does not exist in batch ${resolvedBatch.label}. ${sectionChoices(refs, resolvedBatch.id)}`,
          });
        } else {
          resolvedSection = foundSection;
        }
      }

      if (
        errors.length > 0 ||
        !resolvedBatch ||
        parsed.name.kind !== "set" ||
        parsed.email.kind !== "set" ||
        parsed.year.kind !== "set"
      ) {
        return {
          rowNo: row.rowNo,
          action: "reject",
          targetStudentId: null,
          errors,
          parsed: { kind: "reject", rollNo },
          diff: [],
        };
      }

      const phoneVal = canSeePhone && parsed.phone.kind === "set" ? parsed.phone.value : null;
      const trackVal = resolvedTrackCell.kind === "set" ? resolvedTrackCell.value : null;

      const diff: ImportFieldDiff[] = [
        { field: "roll_no", label: "Roll number", kind: "set", before: null, after: rollNo },
        { field: "name", label: "Full name", kind: "set", before: null, after: parsed.name.value },
        {
          field: "email",
          label: "Official email",
          kind: "set",
          before: null,
          after: parsed.email.value,
        },
        {
          field: "year",
          label: "Year / Batch",
          kind: "set",
          before: null,
          after: `Year ${parsed.year.value} (${resolvedBatch.label})`,
        },
      ];
      if (resolvedSection) {
        diff.push({
          field: "section",
          label: "Section",
          kind: "set",
          before: null,
          after: resolvedSection.code,
        });
      }
      if (phoneVal) {
        diff.push({ field: "phone", label: "Phone", kind: "set", before: null, after: phoneVal });
      }
      if (trackVal) {
        diff.push({ field: "track", label: "Track", kind: "set", before: null, after: trackVal });
      }
      diff.push(...handlePlan.diff);
      const createHandles: Partial<Record<ProfileHandlePlatform, NormalizedHandle>> = {};
      for (const [platform, value] of Object.entries(handlePlan.changes)) {
        if (value) createHandles[platform as ProfileHandlePlatform] = value;
      }

      return {
        rowNo: row.rowNo,
        action: "create",
        targetStudentId: null,
        errors: [],
        parsed: {
          kind: "create",
          rollNo,
          fullName: parsed.name.value,
          officialEmail: parsed.email.value,
          batchId: resolvedBatch.id,
          batchLabel: resolvedBatch.label,
          yearOfStudy: parsed.year.value,
          sectionId: resolvedSection?.id ?? null,
          sectionCode: resolvedSection?.code ?? null,
          phone: phoneVal,
          track: trackVal,
          handles: createHandles,
        },
        diff,
      };
    }

    // ── Update / Unchanged path ─────────────────────────────────────────────────────────────────
    let targetBatchId = matched.batchId;
    let targetBatchLabel = matched.batchLabel;
    let targetYearOfStudy: number | undefined;
    let batchChanged = false;

    if (parsed.year.kind === "set") {
      const candidates = refs.batchesByYear.get(parsed.year.value) ?? [];
      if (candidates.length === 0) {
        errors.push({
          field: "year",
          code: "batch_year_not_found",
          message: `No active batch is mapped to year ${parsed.year.value} in session ${refs.currentSession.label}. Check the year, or ask Mirai HQ to map a batch to it.`,
        });
      } else if (candidates.length > 1) {
        errors.push({
          field: "year",
          code: "ambiguous_batch_year",
          message: `Multiple active batches map to year ${parsed.year.value} in session ${refs.currentSession.label}. Ask Mirai HQ to fix the year map; until then add these students one by one.`,
        });
      } else {
        const resolvedBatch = candidates[0]!;
        targetYearOfStudy = parsed.year.value;
        if (resolvedBatch.id !== matched.batchId) {
          targetBatchId = resolvedBatch.id;
          targetBatchLabel = resolvedBatch.label;
          batchChanged = true;
        }
      }
    } else if (!targetBatchId && parsed.section.kind === "set") {
      errors.push({
        field: "year",
        code: "year_required_no_active_enrolment",
        message: "Student has no active batch enrolment; provide year alongside section.",
      });
    }

    let resolvedSection: { readonly id: string; readonly code: string } | null = null;
    if (parsed.section.kind === "set" && targetBatchId) {
      const batchSections = refs.sectionsByBatchId.get(targetBatchId);
      const foundSection = batchSections?.get(parsed.section.value.toLowerCase()) ?? null;
      if (!foundSection) {
        errors.push({
          field: "section",
          code: "section_not_found",
          message: `Section "${parsed.section.value}" does not exist in batch ${targetBatchLabel ?? targetBatchId}. ${sectionChoices(refs, targetBatchId)}`,
        });
      } else {
        resolvedSection = foundSection;
      }
    }

    if (errors.length > 0) {
      return {
        rowNo: row.rowNo,
        action: "reject",
        targetStudentId: matched.id,
        errors,
        parsed: { kind: "reject", rollNo },
        diff: [],
      };
    }

    const diff: ImportFieldDiff[] = [];
    const updates: {
      fullName?: string;
      officialEmail?: string;
      batchId?: string;
      batchLabel?: string;
      yearOfStudy?: number;
      sectionId?: string | null;
      sectionCode?: string | null;
      phone?: string | null;
      track?: string | null;
    } = {};

    if (parsed.name.kind === "set" && parsed.name.value !== matched.fullName) {
      updates.fullName = parsed.name.value;
      diff.push({
        field: "name",
        label: "Full name",
        kind: "change",
        before: matched.fullName,
        after: parsed.name.value,
      });
    }

    if (parsed.email.kind === "set" && parsed.email.value !== matched.officialEmail.toLowerCase()) {
      updates.officialEmail = parsed.email.value;
      diff.push({
        field: "email",
        label: "Official email",
        kind: "change",
        before: matched.officialEmail,
        after: parsed.email.value,
      });
    }

    if (batchChanged && targetBatchId && targetBatchLabel && targetYearOfStudy !== undefined) {
      updates.batchId = targetBatchId;
      updates.batchLabel = targetBatchLabel;
      updates.yearOfStudy = targetYearOfStudy;
      const oldYear = matched.batchId ? refs.batchYearById.get(matched.batchId) : undefined;
      diff.push({
        field: "year",
        label: "Year / Batch",
        kind: matched.batchId ? "change" : "set",
        before: matched.batchLabel
          ? oldYear !== undefined
            ? `Year ${oldYear} (${matched.batchLabel})`
            : matched.batchLabel
          : null,
        after: `Year ${targetYearOfStudy} (${targetBatchLabel})`,
      });
    }

    if (parsed.section.kind === "clear") {
      if (matched.sectionId !== null) {
        updates.sectionId = null;
        updates.sectionCode = null;
        diff.push({
          field: "section",
          label: "Section",
          kind: "clear",
          before: matched.sectionCode,
          after: null,
        });
      }
    } else if (parsed.section.kind === "set" && resolvedSection) {
      if (resolvedSection.id !== matched.sectionId) {
        updates.sectionId = resolvedSection.id;
        updates.sectionCode = resolvedSection.code;
        diff.push({
          field: "section",
          label: "Section",
          kind: matched.sectionId ? "change" : "set",
          before: matched.sectionCode,
          after: resolvedSection.code,
        });
      }
    } else if (batchChanged && matched.sectionId !== null) {
      // Changing batch without specifying a section clears the previous batch's section.
      updates.sectionId = null;
      updates.sectionCode = null;
      diff.push({
        field: "section",
        label: "Section",
        kind: "clear",
        before: matched.sectionCode,
        after: null,
      });
    }

    if (canSeePhone) {
      if (parsed.phone.kind === "clear") {
        if (matched.phone !== null) {
          updates.phone = null;
          diff.push({
            field: "phone",
            label: "Phone",
            kind: "clear",
            before: matched.phone,
            after: null,
          });
        }
      } else if (parsed.phone.kind === "set" && parsed.phone.value !== matched.phone) {
        updates.phone = parsed.phone.value;
        diff.push({
          field: "phone",
          label: "Phone",
          kind: matched.phone ? "change" : "set",
          before: matched.phone,
          after: parsed.phone.value,
        });
      }
    }

    if (resolvedTrackCell.kind === "clear") {
      if (matched.track !== null) {
        updates.track = null;
        diff.push({
          field: "track",
          label: "Track",
          kind: "clear",
          before: matched.track,
          after: null,
        });
      }
    } else if (resolvedTrackCell.kind === "set" && resolvedTrackCell.value !== matched.track) {
      updates.track = resolvedTrackCell.value;
      diff.push({
        field: "track",
        label: "Track",
        kind: matched.track ? "change" : "set",
        before: matched.track,
        after: resolvedTrackCell.value,
      });
    }

    // Roster changes need an active batch; handle-only changes do not.
    if (diff.length > 0 && !targetBatchId) {
      return {
        rowNo: row.rowNo,
        action: "reject",
        targetStudentId: matched.id,
        errors: [
          {
            field: "year",
            code: "year_required_no_active_enrolment",
            message: "Student has no active batch enrolment; add their year so a batch can be set.",
          },
        ],
        parsed: { kind: "reject", rollNo },
        diff: [],
      };
    }

    const rosterChanged = diff.length > 0;
    diff.push(...handlePlan.diff);
    const handleChanges =
      Object.keys(handlePlan.changes).length > 0 ? { handles: handlePlan.changes } : {};

    if (diff.length === 0) {
      return {
        rowNo: row.rowNo,
        action: "unchanged",
        targetStudentId: matched.id,
        errors: [],
        parsed: { kind: "unchanged", rollNo },
        diff: [],
      };
    }

    return {
      rowNo: row.rowNo,
      action: "update",
      targetStudentId: matched.id,
      errors: [],
      parsed: {
        kind: "update",
        studentId: matched.id,
        rollNo,
        rosterChanged,
        ...updates,
        ...handleChanges,
      },
      diff,
    };
  });
}

/**
 * Apply re-validated student rows (Prompt 9.3) through the Phase 8 DAL (`createStudent`,
 * `updateStudent`), so creates and updates enforce exactly the same rules as the single-student forms.
 * Runs inside the caller's savepoint; any throw rolls back every row.
 */
export async function applyStudentImportRows(
  ctx: ImportPipelineContext,
  rows: readonly PlannedImportRow<StudentImportPlannedPayload>[],
  hooks: ImportApplyHooks = {},
): Promise<ImportApplyResult> {
  const updateIds = rows
    .filter((r) => r.action === "update" && r.targetStudentId)
    .map((r) => r.targetStudentId!);
  const current = new Map<
    string,
    {
      rollNo: string;
      fullName: string;
      officialEmail: string;
      phone: string | null;
      batchId: string | null;
      sectionId: string | null;
      track: string | null;
    }
  >();
  if (updateIds.length > 0) {
    const found = await ctx.db
      .select({
        id: student.id,
        rollNo: student.rollNo,
        fullName: student.fullName,
        officialEmail: student.officialEmail,
        phone: student.phone,
        batchId: enrolment.batchId,
        sectionId: enrolment.sectionId,
        track: studentProfile.track,
      })
      .from(student)
      .leftJoin(enrolment, and(eq(enrolment.studentId, student.id), eq(enrolment.isActive, true)))
      .leftJoin(studentProfile, eq(studentProfile.studentId, student.id))
      .where(and(inArray(student.id, updateIds), eq(student.campusId, ctx.campusId)));
    for (const r of found) {
      current.set(r.id, {
        rollNo: r.rollNo,
        fullName: r.fullName,
        officialEmail: r.officialEmail,
        phone: r.phone,
        batchId: r.batchId ?? null,
        sectionId: r.sectionId ?? null,
        track: r.track ?? null,
      });
    }
  }

  const createdByRowNo = new Map<number, string>();
  let appliedRows = 0;
  for (const row of rows) {
    const payload = row.parsed;
    if (row.action === "create" || row.action === "update") await hooks.beforeRow?.(row.rowNo);
    if (row.action === "create" && payload.kind === "create") {
      const created = await createStudent(ctx.scope, ctx.db, {
        campusId: ctx.campusId,
        rollNo: payload.rollNo,
        fullName: payload.fullName,
        officialEmail: payload.officialEmail,
        batchId: payload.batchId,
        sectionId: payload.sectionId,
        phone: payload.phone,
        track: payload.track,
        now: ctx.now,
      });
      createdByRowNo.set(row.rowNo, created.id);
      await applyImportHandles(ctx, created.id, payload.handles);
    } else if (row.action === "update" && payload.kind === "update") {
      const before = current.get(payload.studentId);
      const batchId = payload.batchId ?? before?.batchId;
      const rosterChanged = payload.rosterChanged !== false;
      if (!before || (rosterChanged && !batchId)) {
        throw new RuleViolationError(
          `Row ${row.rowNo}: student ${payload.rollNo} changed since the preview. Upload the file again.`,
          undefined,
          "import_row_stale",
        );
      }
      if (rosterChanged && batchId)
        await updateStudent(ctx.scope, ctx.db, {
          studentId: payload.studentId,
          rollNo: before.rollNo,
          fullName: payload.fullName ?? before.fullName,
          officialEmail: payload.officialEmail ?? before.officialEmail,
          batchId,
          sectionId: "sectionId" in payload ? (payload.sectionId ?? null) : before.sectionId,
          // `undefined` keeps the stored phone (updateStudent); null clears it.
          phone: "phone" in payload ? (payload.phone ?? null) : undefined,
          track: "track" in payload ? (payload.track ?? null) : before.track,
          now: ctx.now,
        });
      await applyImportHandles(ctx, payload.studentId, payload.handles ?? {});
    } else {
      continue;
    }
    appliedRows++;
    await hooks.afterRow?.(row.rowNo);
  }
  return { createdByRowNo, appliedRows };
}

/** Write a row's handle changes through the same service as the admin correction form. */
async function applyImportHandles(
  ctx: ImportPipelineContext,
  studentId: string,
  handles: StudentImportHandles,
): Promise<void> {
  for (const platform of HANDLE_IMPORT_COLUMNS) {
    if (!(platform in handles)) continue;
    await correctStudentHandle(ctx.scope, ctx.db, {
      studentId,
      platform,
      value: handles[platform] ?? null,
    });
  }
}

export const STUDENT_IMPORT_CONTRACT: ImportContract<
  StudentImportParsedRow,
  StudentImportRefs,
  StudentImportExistingMatches,
  StudentImportPlannedPayload
> = {
  kind: "students",
  headerSchema: studentImportHeaderSchema,
  rowSchema: studentImportRowSchema,
  assertColumnsAllowed: assertStudentImportColumnsAllowed,
  resolveRefs: resolveStudentImportRefs,
  matchExisting: (ctx, rows) => matchExistingStudentsForImport(ctx, rows),
  diff: diffStudentImportRows,
  apply: applyStudentImportRows,
};
