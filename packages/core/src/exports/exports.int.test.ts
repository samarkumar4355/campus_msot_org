// Prompt 8.4 tests: ListDefinition registry, AC-EXP-01 (237 rows unpaginated), AC-EXP-02 (campus
// & audience scoping), AC-EXP-03 (formula-injection escaping, UTF-8 BOM, IST timestamps, line breaks).
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema, type Executor } from "@campus-msot/db";
import {
  makeBatch,
  makeCampus,
  makeSection,
  makeStudent,
  makeUser,
} from "@campus-msot/db/test-fixtures";
import { withRollback } from "@campus-msot/db/test-harness";

import { can, ForbiddenError, scopeFor, type AuthenticatedViewer } from "../authz";
import { createCsvStream, escapeCsvFormula, formatIstIso, UTF8_BOM } from "./csv";
import {
  executeCsvExport,
  getExportList,
  getRegisteredExportLists,
  parseExportSearchParams,
} from "./define";
import { STUDENTS_EXPORT_LIST } from "./students";

async function readStreamBytes(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let totalLength = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    totalLength += value.byteLength;
  }
  const merged = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

async function readCsvText(stream: ReadableStream<Uint8Array>): Promise<{
  readonly hasBom: boolean;
  readonly text: string;
}> {
  const bytes = await readStreamBytes(stream);
  const hasBom =
    bytes.length >= 3 &&
    bytes[0] === UTF8_BOM[0] &&
    bytes[1] === UTF8_BOM[1] &&
    bytes[2] === UTF8_BOM[2];
  return {
    hasBom,
    text: new TextDecoder().decode(hasBom ? bytes.subarray(3) : bytes),
  };
}

function adminViewer(
  userId: string,
  campusId: string,
  title: "campus_manager" | "president",
): AuthenticatedViewer {
  return {
    authenticated: true,
    userId,
    email: `${title}@staff.mirai.test`,
    name: title,
    emailVerified: true,
    twoFactorEnabled: false,
    session: { id: "s1", createdAt: new Date(), lastActiveAt: new Date(), reauthAt: new Date() },
    grants: [{ id: "g1", role: "campus_admin", campusId, title }],
  };
}

function superAdminViewer(userId: string): AuthenticatedViewer {
  return {
    authenticated: true,
    userId,
    email: "sa@hq.mirai.test",
    name: "HQ",
    emailVerified: true,
    twoFactorEnabled: true,
    session: { id: "s2", createdAt: new Date(), lastActiveAt: new Date(), reauthAt: new Date() },
    grants: [{ id: "g2", role: "super_admin", campusId: null, title: null }],
  };
}

describe("CSV utilities & Export registry (Prompt 8.4)", () => {
  it("AC-EXP-03: escapes =, +, -, @, tab, CR prefixes, formats IST ISO-8601, includes UTF-8 BOM and quotes line breaks", async () => {
    expect(escapeCsvFormula('=HYPERLINK("https://evil.test","click")')).toBe(
      '\'=HYPERLINK("https://evil.test","click")',
    );
    expect(escapeCsvFormula("+1+1")).toBe("'+1+1");
    expect(escapeCsvFormula("-2*3")).toBe("'-2*3");
    expect(escapeCsvFormula("@SUM(A1:A2)")).toBe("'@SUM(A1:A2)");
    expect(escapeCsvFormula("\tleading-tab")).toBe("'\tleading-tab");
    expect(escapeCsvFormula("\rleading-cr")).toBe("'\rleading-cr");
    expect(escapeCsvFormula("Safe Name")).toBe("Safe Name");

    expect(formatIstIso(new Date("2026-07-01T10:30:00.000Z"))).toBe("2026-07-01T16:00:00+05:30");

    const stream = createCsvStream({
      columns: [
        {
          key: "name",
          header: "Full name",
          value: (r: { name: string; note: string; at: Date }) => r.name,
        },
        { key: "note", header: "Note", value: (r) => r.note },
        { key: "at", header: "At", value: (r) => r.at },
      ],
      rows: [
        {
          name: '=HYPERLINK("https://bad.test","go")',
          note: "Line 1\nLine 2",
          at: new Date("2026-07-01T10:30:00.000Z"),
        },
        { name: "@SUM(1,1)", note: "\tindented", at: new Date("2026-07-01T18:30:00.000Z") },
      ],
      includeHumanHeaders: true,
    });

    const { hasBom, text } = await readCsvText(stream);
    expect(hasBom).toBe(true);
    expect(text).toContain("name,note,at\n");
    expect(text).toContain("Full name,Note,At\n");
    expect(text).toContain("'=HYPERLINK(");
    expect(text).toContain('"Line 1\nLine 2"');
    expect(text).toContain("2026-07-01T16:00:00+05:30");
    expect(text).toContain("'@SUM(1,1)");
    expect(text).toContain("'\tindented");
    expect(text).toContain("2026-07-02T00:00:00+05:30");
  });

  it("registers students export list cleanly", () => {
    expect(getExportList("students")).toBeDefined();
    expect(getRegisteredExportLists().some((l) => l.key === "students")).toBe(true);
  });
});

describe("Students streaming CSV export integration (Prompt 8.4)", () => {
  it("AC-EXP-01 & AC-EXP-02: ignores page/pageSize=25 to stream all 237 matching rows, enforces campus & audience columns", () =>
    withRollback(async (tx: Executor) => {
      const c1 = await makeCampus(tx, { slug: "exp-c1", name: "Export Campus 1" });
      const c2 = await makeCampus(tx, { slug: "exp-c2", name: "Export Campus 2" });
      const b1 = await makeBatch(tx, c1.id, { startYear: 2026, endYear: 2030, label: "2026–2030" });
      const b2 = await makeBatch(tx, c2.id, { startYear: 2026, endYear: 2030, label: "2026–2030" });
      const sec1 = await makeSection(tx, b1.id, "A");
      const sec2 = await makeSection(tx, b2.id, "A");

      await tx
        .update(schema.academicSession)
        .set({ isCurrent: false })
        .where(eq(schema.academicSession.isCurrent, true));
      const [sessionRow] = await tx
        .insert(schema.academicSession)
        .values({ label: "2026-27", startsOn: "2026-07-01", endsOn: "2027-06-30", isCurrent: true })
        .returning();
      await tx.insert(schema.batchSessionYear).values([
        { batchId: b1.id, sessionId: sessionRow!.id, yearOfStudy: 1 },
        { batchId: b2.id, sessionId: sessionRow!.id, yearOfStudy: 2 },
      ]);

      const staffUser = await makeUser(tx, {
        name: "Staff CA",
        email: "staff@exp.test",
        status: "active",
      });
      const presUser = await makeUser(tx, {
        name: "Pres CA",
        email: "pres@exp.test",
        status: "active",
      });
      const saUser = await makeUser(tx, {
        name: "HQ SA",
        email: "sa@exp.test",
        status: "active",
        twoFactorEnabled: true,
      });

      // Seed 237 active matching students in c1 (+ 3 inactive in c1 excluded by default, + 5 active in c2)
      const c1StudentRows = Array.from({ length: 237 }, (_, idx) => {
        const num = String(idx + 1).padStart(4, "0");
        return {
          campusId: c1.id,
          rollNo: `EXP-${num}`,
          fullName: idx === 0 ? '=HYPERLINK("https://evil.test","Zero")' : `Export Student ${num}`,
          officialEmail: `exp.${num}@students.mirai.test`,
          phone: `+91980000${num}`,
          status: "active" as const,
          activatedAt: new Date("2026-08-01T06:00:00.000Z"),
        };
      });
      const insertedC1 = await tx.insert(schema.student).values(c1StudentRows).returning();
      await tx.insert(schema.studentProfile).values(
        insertedC1.map((row, idx) => ({
          studentId: row.id,
          track: idx === 1 ? "Line A\nLine B" : "Full-stack",
        })),
      );
      await tx.insert(schema.enrolment).values(
        insertedC1.map((row) => ({
          studentId: row.id,
          batchId: b1.id,
          sectionId: sec1.id,
          startsOn: "2026-07-01",
          isActive: true,
          reason: "admission" as const,
        })),
      );

      for (let i = 0; i < 3; i++) {
        await makeStudent(tx, c1.id, {
          rollNo: `EXP-INACT-${i}`,
          fullName: `Inactive ${i}`,
          officialEmail: `exp.inact.${i}@students.mirai.test`,
          status: "inactive",
          deactivatedAt: new Date("2026-08-02T00:00:00.000Z"),
          deactivationReason: "Graduated early",
        });
      }
      for (let i = 0; i < 5; i++) {
        const s2 = await makeStudent(tx, c2.id, {
          rollNo: `EXP2-${i}`,
          fullName: `Campus2 ${i}`,
          officialEmail: `exp.c2.${i}@students.mirai.test`,
          phone: "+919899999999",
          status: "active",
        });
        await tx.insert(schema.enrolment).values({
          studentId: s2.id,
          batchId: b2.id,
          sectionId: sec2.id,
          startsOn: "2026-07-01",
          isActive: true,
          reason: "admission",
        });
      }

      // AC-EXP-01: Request with page=2&pageSize=25 exports ALL 237 matching rows for c1 Staff CA
      const staffScope = await scopeFor(
        adminViewer(staffUser.id, c1.id, "campus_manager"),
        "students",
        "read",
        { db: tx },
      );
      const parsedWithPaging = parseExportSearchParams(
        STUDENTS_EXPORT_LIST.list,
        new URLSearchParams("page=2&pageSize=25&sort=rollNo&dir=asc"),
      );
      const staffExport = await executeCsvExport(
        STUDENTS_EXPORT_LIST,
        staffScope,
        parsedWithPaging,
        tx,
      );

      expect(staffExport.rowCount).toBe(237);
      expect(staffExport.columns).toContain("phone");
      expect(staffExport.containsSensitive).toBe(true);

      const { hasBom, text: staffCsv } = await readCsvText(staffExport.stream);
      expect(hasBom).toBe(true);
      const lines = staffCsv.trimEnd().split("\n");
      // First record is header; row 1 & 2 have formulas / newline (multiline quoted entry adds 1 physical newline)
      expect(staffCsv).toContain("'=HYPERLINK(");
      expect(staffCsv).toContain('"Line A\nLine B"');
      expect(staffCsv).toContain("+919800000001");
      expect(staffCsv).not.toContain("EXP2-0");
      expect(staffCsv).not.toContain("EXP-INACT-0");
      expect(staffCsv).toContain("2026-08-01T11:30:00+05:30");
      // Total logical data rows: 1 header + 237 data rows (+ 1 embedded LF inside "Line A\nLine B")
      expect(lines.length).toBe(239);

      // AC-EXP-02: Student campus admin (president) does NOT receive phone, deactivatedAt, or deactivationReason
      const presScope = await scopeFor(
        adminViewer(presUser.id, c1.id, "president"),
        "students",
        "read",
        { db: tx },
      );
      const presExport = await executeCsvExport(
        STUDENTS_EXPORT_LIST,
        presScope,
        parseExportSearchParams(STUDENTS_EXPORT_LIST.list, new URLSearchParams()),
        tx,
      );
      expect(presExport.rowCount).toBe(237);
      expect(presExport.columns).not.toContain("phone");
      expect(presExport.columns).not.toContain("deactivatedAt");
      expect(presExport.columns).not.toContain("deactivationReason");
      const { text: presCsv } = await readCsvText(presExport.stream);
      expect(presCsv).not.toContain("+919800000001");

      // AC-EXP-02: HQ exports across both campuses (237 + 5 = 242 active/invited) or filtered to c2 (5)
      const saScope = await scopeFor(superAdminViewer(saUser.id), "students", "read", { db: tx });
      const saAll = await executeCsvExport(
        STUDENTS_EXPORT_LIST,
        saScope,
        parseExportSearchParams(STUDENTS_EXPORT_LIST.list, new URLSearchParams()),
        tx,
      );
      expect(saAll.rowCount).toBe(242);

      const saC2 = await executeCsvExport(
        STUDENTS_EXPORT_LIST,
        saScope,
        parseExportSearchParams(
          STUDENTS_EXPORT_LIST.list,
          new URLSearchParams(`campusId=${c2.id}`),
        ),
        tx,
      );
      expect(saC2.rowCount).toBe(5);

      // Synchronous cap enforcement
      const cappedList = { ...STUDENTS_EXPORT_LIST, maxRows: 10 };
      await expect(
        executeCsvExport(
          cappedList,
          staffScope,
          parseExportSearchParams(STUDENTS_EXPORT_LIST.list, new URLSearchParams()),
          tx,
        ),
      ).rejects.toThrow(/exceeding/i);

      // Student role cannot export lists or acquire admin student list scope
      const stuUser = await makeUser(tx, { name: "Stu", email: "stu@exp.test", status: "active" });
      const stuViewer: AuthenticatedViewer = {
        authenticated: true,
        userId: stuUser.id,
        email: "stu@exp.test",
        name: "Stu",
        emailVerified: true,
        twoFactorEnabled: false,
        session: { id: "s3", createdAt: new Date(), lastActiveAt: new Date(), reauthAt: null },
        grants: [],
      };
      expect(can(stuViewer, "exports:list").allowed).toBe(false);
      await expect(scopeFor(stuViewer, "students", "read", { db: tx })).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    }));
});
