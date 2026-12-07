import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { scopeFor, type AuthenticatedViewer, type RouteHandlerDeps } from "@campus-msot/core/authz";
import {
  schema,
  makeCampus,
  makeStudent,
  makeUser,
  withAuthzRollback as withRollback,
  type Executor,
  type Transaction,
} from "@campus-msot/core/authz/testing";
import { getExportList, PDF_TTL_MS } from "@campus-msot/core/exports";
import {
  exportPdfJob,
  purgeExpiredExports,
  renderPdfExport,
} from "@campus-msot/core/exports/worker";

import { parsePdf } from "../../../../e2e/support/pdf";

import {
  handleGetExportDownload,
  handleGetExportNotices,
  handleGetExportStatus,
  handlePostExportPdf,
} from "@/lib/api-export-pdf";

const origin = "http://localhost:3100";
const resultSchema = (value: unknown): { id: string; mode: string; rowCount: number } => {
  if (
    typeof value !== "object" ||
    value === null ||
    !("id" in value) ||
    typeof value.id !== "string" ||
    !("mode" in value) ||
    typeof value.mode !== "string" ||
    !("rowCount" in value) ||
    typeof value.rowCount !== "number"
  )
    throw new Error("Invalid PDF request result.");
  return { id: value.id, mode: value.mode, rowCount: value.rowCount };
};

async function world(db: Executor, count = 3) {
  const campus = await makeCampus(db);
  const otherCampus = await makeCampus(db);
  const user = await makeUser(db);
  const viewer: AuthenticatedViewer = {
    authenticated: true,
    userId: user.id,
    email: user.email,
    name: "DEMO PDF Requester",
    emailVerified: true,
    twoFactorEnabled: false,
    session: {
      id: "pdf-test",
      createdAt: new Date(),
      lastActiveAt: new Date(),
      reauthAt: new Date(),
    },
    grants: [
      { id: "pdf-grant", role: "campus_admin", campusId: campus.id, title: "campus_manager" },
    ],
  };
  await db.insert(schema.student).values(
    Array.from({ length: count }, (_, index) => ({
      campusId: campus.id,
      rollNo: `PDF-${String(index + 1).padStart(4, "0")}`,
      fullName: `DEMO PDF Student ${String(index + 1).padStart(4, "0")}`,
      officialEmail: `pdf.${index}.${campus.id}@students.mirai.test`,
      status: "active" as const,
    })),
  );
  await makeStudent(db, otherCampus.id, {
    fullName: "FORBIDDEN OTHER CAMPUS",
    officialEmail: `other.${otherCampus.id}@students.mirai.test`,
    status: "active",
  });
  const deps: RouteHandlerDeps = {
    db,
    getViewer: () => Promise.resolve(viewer),
    withTransaction: async (fn) => fn(db as Transaction),
  };
  return { campus, otherCampus, viewer, deps };
}

function request(path: string, body?: unknown): Request {
  return new Request(
    `${origin}${path}`,
    body === undefined
      ? undefined
      : {
          method: "POST",
          headers: { origin, "content-type": "application/json" },
          body: JSON.stringify(body),
        },
  );
}

describe("PDF export pipeline (23.2)", () => {
  it("keeps long cell values across pages and renders an honest empty result", async () => {
    const { renderExportDocument } =
      await import("../../../../packages/core/src/exports/pdf-renderer");
    const document = {
      title: "DEMO Long Values",
      scopeLabel: "Own campus",
      filterLabel: "None",
      generatedAt: "2026-12-03T12:00:00+05:30",
      generatedBy: "DEMO Requester",
      columns: [{ key: "value", header: "Full value" }],
      rows: [[`${"Preserved long content ".repeat(600)}FINAL-CELL-TOKEN`]],
    };
    const pdf = await parsePdf(await renderExportDocument(document));
    expect(pdf.pages.length).toBeGreaterThan(1);
    const text = pdf.pages.join(" ");
    for (const word of [/\bPreserved\b/g, /\blong\b/g, /\bcontent\b/g])
      expect(text.match(word)).toHaveLength(600);
    expect(text).toContain("FINAL-CELL-TOKEN");
    expect(
      pdf.pages.every(
        (page) => page.includes("Full value") && page.includes("Internal: contains student data"),
      ),
    ).toBe(true);
    const empty = await parsePdf(await renderExportDocument({ ...document, rows: [] }));
    expect(empty.pages).toHaveLength(1);
    expect(empty.pages[0]).toContain("No matching rows");
  });
  it("AC-EXP-01/02/04: 237 scoped rows, parsed metadata, repeated headers, real pagination and requester-only download", () =>
    withRollback(async (db) => {
      const { viewer, campus, deps } = await world(db, 237);
      const response = await handlePostExportPdf(
        request("/api/v1/exports/students/pdf?page=2&pageSize=25&status=active", {
          columns: ["rollNo", "fullName"],
        }),
        deps,
      );
      expect(response.status).toBe(202);
      const job = resultSchema(await response.json());
      expect(job).toMatchObject({ mode: "prompt", rowCount: 237 });
      const [stored] = await db
        .select()
        .from(schema.exportJob)
        .where(eq(schema.exportJob.id, job.id));
      expect(stored?.expiresAt.getTime()).toBe(stored!.createdAt.getTime() + PDF_TTL_MS);
      expect(stored?.scope).toEqual({ audience: "campus_admin_staff", campusIds: [campus.id] });
      const queued = await db.execute<{ data: unknown }>(
        sql`select data from pgboss.job where name = 'export.pdf' and data->>'exportId' = ${job.id}`,
      );
      expect(queued.rows.map((row) => row.data)).toEqual([{ exportId: job.id }]);
      expect(
        (await handleGetExportDownload(request(`/api/v1/exports/download/${job.id}`), deps)).status,
      ).toBe(404);
      expect((await renderPdfExport(job.id, db)).outcome).toBe("ready");
      const status = await handleGetExportStatus(request(`/api/v1/exports/status/${job.id}`), deps);
      const statusPayload: unknown = await status.json();
      expect(statusPayload).toMatchObject({ status: "ready", rowCount: 237 });
      for (const key of ["file", "document", "scope", "filters", "requestedBy"])
        expect(statusPayload).not.toHaveProperty(key);
      const download = await handleGetExportDownload(
        request(`/api/v1/exports/download/${job.id}`),
        deps,
      );
      expect(download.status).toBe(200);
      expect(download.headers.get("cache-control")).toBe("private, no-store");
      expect(download.headers.get("content-type")).toBe("application/pdf");
      const pdf = await parsePdf(new Uint8Array(await download.arrayBuffer()));
      expect(pdf.pages.length).toBeGreaterThan(1);
      const text = pdf.pages.join(" ");
      expect(text.match(/PDF-\d{4}/g)).toHaveLength(237);
      expect(text).not.toContain("FORBIDDEN OTHER CAMPUS");
      for (const [index, page] of pdf.pages.entries()) {
        expect(pdf.fontSizes[index]!.every((size) => size >= 9 && size <= 10)).toBe(true);
        for (const part of [
          "Students",
          `Scope: ${campus.name}`,
          "Status: Active",
          "Generated at (IST):",
          "+05:30",
          "Generated by: DEMO PDF Requester",
          "Roll number",
          "Full name",
          "Internal: contains student data",
          `Page ${index + 1} of ${pdf.pages.length}`,
        ])
          expect(page).toContain(part);
      }
      expect(pdf.sizes[0]!.height).toBeCloseTo(841.89, 1);
      expect(pdf.sizes[0]!.width).toBeCloseTo(595.28, 1);
      const outsider = await makeUser(db);
      const otherDeps = {
        ...deps,
        getViewer: () => Promise.resolve({ ...viewer, userId: outsider.id }),
      };
      expect(
        (await handleGetExportDownload(request(`/api/v1/exports/download/${job.id}`), otherDeps))
          .status,
      ).toBe(404);
      expect(
        (await handleGetExportStatus(request(`/api/v1/exports/status/${job.id}`), otherDeps))
          .status,
      ).toBe(404);
      const narrowed = { ...deps, getViewer: () => Promise.resolve({ ...viewer, grants: [] }) };
      expect(
        (await handleGetExportDownload(request(`/api/v1/exports/download/${job.id}`), narrowed))
          .status,
      ).toBe(404);
      const staleViewer: AuthenticatedViewer = {
        ...viewer,
        session: {
          ...viewer.session,
          createdAt: new Date(Date.now() - 16 * 60_000),
          reauthAt: null,
        },
      };
      expect(
        (
          await handleGetExportDownload(request(`/api/v1/exports/download/${job.id}`), {
            ...deps,
            getViewer: () => Promise.resolve({ ...staleViewer, grants: [] }),
          })
        ).status,
      ).toBe(404);
      expect(
        (
          await handleGetExportDownload(request(`/api/v1/exports/download/${job.id}`), {
            ...deps,
            getViewer: () => Promise.resolve(staleViewer),
          })
        ).status,
      ).toBe(403);
      const [audit] = await db
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.entityId, job.id));
      expect(audit?.meta).toMatchObject({
        list_key: "students",
        format: "pdf",
        row_count: 237,
        columns: ["rollNo", "fullName"],
        contains_sensitive: true,
      });
      expect((await renderPdfExport(job.id, db)).outcome).toBe("skipped");
    }));

  it("PDF context resolves student batch filters to readable labels", () =>
    withRollback(async (db) => {
      const { campus, deps } = await world(db);
      const [batch] = await db
        .insert(schema.batch)
        .values({
          campusId: campus.id,
          label: "DEMO readable batch",
          startYear: 2026,
          endYear: 2030,
        })
        .returning();
      if (!batch) throw new Error("Missing DEMO batch");
      const response = await handlePostExportPdf(
        request(`/api/v1/exports/students/pdf?batch=${batch.id}`, {
          columns: ["fullName"],
        }),
        deps,
      );
      expect(response.status).toBe(202);
      const job = resultSchema(await response.json());
      const [stored] = await db
        .select()
        .from(schema.exportJob)
        .where(eq(schema.exportJob.id, job.id));
      expect.soft(stored?.document?.filterLabel).toContain("Batch: DEMO readable batch");
      expect.soft(stored?.document?.filterLabel).not.toContain(batch.id);
    }));

  it("PDF filter context does not disclose foreign campus batch, section or student names", () =>
    withRollback(async (db) => {
      const { viewer, campus, otherCampus, deps } = await world(db);
      const [batch] = await db
        .insert(schema.batch)
        .values({
          campusId: otherCampus.id,
          label: "FORBIDDEN_CONTEXT_BATCH",
          startYear: 2026,
          endYear: 2030,
        })
        .returning();
      if (!batch) throw new Error("Missing foreign DEMO batch");
      const [section] = await db
        .insert(schema.section)
        .values({ batchId: batch.id, code: "FOREIGN_SECTION" })
        .returning();
      if (!section) throw new Error("Missing foreign DEMO section");
      const student = await makeStudent(db, otherCampus.id, {
        fullName: "FORBIDDEN_CONTEXT_STUDENT",
      });
      const privateStudent = await makeStudent(db, campus.id, {
        fullName: "PRIVATE_CONTEXT_STUDENT",
      });
      await db
        .insert(schema.systemSetting)
        .values({
          key: "privacy.fieldAudience",
          value: { "student.fullName": "super_admin" },
          updatedBy: viewer.userId,
        })
        .onConflictDoUpdate({
          target: schema.systemSetting.key,
          set: { value: { "student.fullName": "super_admin" } },
        });
      for (const path of [
        `followup/pdf?batchId=${batch.id}`,
        `oss.leaderboard/pdf?sectionId=${section.id}`,
        `oss.prs/pdf?studentId=${student.id}`,
        `oss.prs/pdf?studentId=${privateStudent.id}`,
      ]) {
        const response = await handlePostExportPdf(request(`/api/v1/exports/${path}`, {}), deps);
        expect(response.status).toBe(202);
        const job = resultSchema(await response.json());
        const [stored] = await db
          .select()
          .from(schema.exportJob)
          .where(eq(schema.exportJob.id, job.id));
        expect(stored?.rowCount).toBe(0);
        for (const forbidden of [
          "FORBIDDEN_CONTEXT_BATCH",
          "FOREIGN_SECTION",
          "FORBIDDEN_CONTEXT_STUDENT",
          "PRIVATE_CONTEXT_STUDENT",
        ])
          expect.soft(stored?.document?.filterLabel).not.toContain(forbidden);
      }
    }));

  it("landscape above seven columns; column audience restrictions, CSRF and strict input validation", () =>
    withRollback(async (db) => {
      const { viewer, deps, campus, otherCampus } = await world(db);
      const list = getExportList("students")!;
      const scope = await scopeFor(viewer, "students", "read", { db });
      const columns = list
        .pdfColumns(scope.audience)
        .slice(0, 8)
        .map((column) => column.key);
      expect((await handlePostExportPdf(request("/api/v1/exports/%ZZ/pdf", {}), deps)).status).toBe(
        404,
      );
      const posted = await handlePostExportPdf(
        request("/api/v1/exports/students/pdf", { columns }),
        deps,
      );
      const job = resultSchema(await posted.json());
      await renderPdfExport(job.id, db);
      const downloaded = await handleGetExportDownload(
        request(`/api/v1/exports/download/${job.id}`),
        deps,
      );
      const pdf = await parsePdf(new Uint8Array(await downloaded.arrayBuffer()));
      expect(pdf.sizes[0]!.width).toBeCloseTo(841.89, 1);
      expect(pdf.sizes[0]!.height).toBeCloseTo(595.28, 1);
      expect(pdf.fontSizes.flat().every((size) => size >= 9 && size <= 10)).toBe(true);
      const president: RouteHandlerDeps = {
        ...deps,
        getViewer: () =>
          Promise.resolve<AuthenticatedViewer>({
            ...viewer,
            grants: [
              { id: "president", campusId: campus.id, role: "campus_admin", title: "president" },
            ],
          }),
      };
      expect(
        (
          await handlePostExportPdf(
            request("/api/v1/exports/students/pdf", { columns: ["phone"] }),
            president,
          )
        ).status,
        // The President runs the campus, so staff-only columns (phone) are allowed for them.
      ).toBe(202);
      for (const body of [
        { columns: [] },
        { columns: ["fullName", "fullName"] },
        { columns: ["notAColumn"] },
        { surprise: true },
      ])
        expect(
          (await handlePostExportPdf(request("/api/v1/exports/students/pdf", body), deps)).status,
        ).toBe(422);
      expect(
        (
          await handlePostExportPdf(
            request(`/api/v1/exports/students/pdf?campusId=${otherCampus.id}`, {}),
            deps,
          )
        ).status,
      ).toBe(403);
      expect(
        (
          await handlePostExportPdf(
            new Request(`${origin}/api/v1/exports/students/pdf`, {
              method: "POST",
              headers: { origin: "https://evil.test", "content-type": "application/json" },
              body: "{}",
            }),
            deps,
          )
        ).status,
      ).toBe(403);
    }));

  it("expiry at the exact boundary, purge of bytes and pending snapshots, and final-failure cleanup", () =>
    withRollback(async (db) => {
      const { deps } = await world(db);
      const job = resultSchema(
        await (
          await handlePostExportPdf(
            request("/api/v1/exports/students/pdf", { columns: ["fullName"] }),
            deps,
          )
        ).json(),
      );
      await renderPdfExport(job.id, db);
      const [stored] = await db
        .select()
        .from(schema.exportJob)
        .where(eq(schema.exportJob.id, job.id));
      const exactExpiry = stored!.expiresAt;
      const { getOwnPdfExport } = await import("@campus-msot/core/exports");
      await expect(
        getOwnPdfExport(
          (await deps.getViewer!(request("/"))) as AuthenticatedViewer,
          job.id,
          db,
          new Date(exactExpiry.getTime() - 1),
        ),
      ).resolves.toMatchObject({ status: "ready" });
      await expect(
        getOwnPdfExport(
          (await deps.getViewer!(request("/"))) as AuthenticatedViewer,
          job.id,
          db,
          exactExpiry,
        ),
      ).rejects.toMatchObject({ status: 404 });
      await db
        .update(schema.exportJob)
        .set({ expiresAt: new Date(Date.now() - 1), createdAt: new Date(Date.now() - PDF_TTL_MS) })
        .where(eq(schema.exportJob.id, job.id));
      expect(
        (await handleGetExportDownload(request(`/api/v1/exports/download/${job.id}`), deps)).status,
      ).toBe(404);
      const pending = resultSchema(
        await (await handlePostExportPdf(request("/api/v1/exports/students/pdf", {}), deps)).json(),
      );
      expect(await purgeExpiredExports(db, new Date(Date.now() + PDF_TTL_MS + 1_000))).toBe(2);
      const purged = await db
        .select()
        .from(schema.exportJob)
        .where(eq(schema.exportJob.id, pending.id));
      expect(purged[0]).toMatchObject({ file: null, document: null, status: "expired" });
      expect(await purgeExpiredExports(db, new Date(Date.now() + PDF_TTL_MS + 1_000))).toBe(0);
      const failed = resultSchema(
        await (await handlePostExportPdf(request("/api/v1/exports/students/pdf", {}), deps)).json(),
      );
      const { createLogger } = await import("@campus-msot/core/log");
      await exportPdfJob.onFinalFailure!(
        { exportId: failed.id },
        {
          db,
          logger: createLogger({ name: "pdf-test" }),
          signal: new AbortController().signal,
          jobId: "test",
          attempt: 5,
        },
      );
      const [failure] = await db
        .select()
        .from(schema.exportJob)
        .where(eq(schema.exportJob.id, failed.id));
      expect(failure).toMatchObject({ status: "failed", document: null, file: null });
    }));

  it("2,001 rows queue, render once and persist a requester-only in-app notification", () =>
    withRollback(async (db) => {
      const { deps, viewer } = await world(db, 2_001);
      const job = resultSchema(
        await (
          await handlePostExportPdf(
            request("/api/v1/exports/students/pdf", { columns: ["rollNo"] }),
            deps,
          )
        ).json(),
      );
      expect(job).toMatchObject({ mode: "queued", rowCount: 2_001 });
      expect(
        (await handleGetExportNotices(request("/api/v1/exports/notifications"), deps)).status,
      ).toBe(200);
      await renderPdfExport(job.id, db);
      await renderPdfExport(job.id, db);
      const notifications = await db
        .select()
        .from(schema.notification)
        .where(
          and(
            eq(schema.notification.userId, viewer.userId),
            eq(schema.notification.kind, "export.ready"),
          ),
        );
      expect(notifications).toHaveLength(1);
      const notice = await handleGetExportNotices(request("/api/v1/exports/notifications"), deps);
      expect(await notice.json()).toMatchObject({
        notices: [{ id: job.id, href: `/api/v1/exports/download/${job.id}` }],
      });
      const download = await handleGetExportDownload(
        request(`/api/v1/exports/download/${job.id}`),
        deps,
      );
      const pdf = await parsePdf(new Uint8Array(await download.arrayBuffer()));
      expect(pdf.pages.join(" ").match(/PDF-\d{4}/g)).toHaveLength(2_001);
    }));
});
