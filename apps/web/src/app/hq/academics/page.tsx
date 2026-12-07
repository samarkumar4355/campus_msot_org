import Link from "next/link";

import {
  academicContextSchema,
  getAcademicGrid,
  getAcademicOptions,
} from "@campus-msot/core/academics";
import { writeAudit } from "@campus-msot/core/audit";
import { ValidationError, NotFoundError, scopeFor } from "@campus-msot/core/authz";

import { AcademicGrid } from "@/components/academics/academic-grid";
import { ExportMenu } from "@/components/exports/export-menu";
import { checkHqZoneAccess } from "@/lib/zone-guards";

interface AcademicPageProps {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}
export default async function AcademicPage({ searchParams }: AcademicPageProps) {
  const access = await checkHqZoneAccess();
  if (!access.allowed) return null;
  const scope = await scopeFor(access.data.viewer, "academics", "read");
  const options = await getAcademicOptions(scope);
  const p = await searchParams;
  const read = (key: string, fallback: string) => (typeof p[key] === "string" ? p[key] : fallback);
  const campusId = read("campusId", options.campuses[0]?.id ?? "");
  const batches = options.batches.filter((b) => b.campusId === campusId);
  const batchId = batches.some((b) => b.id === p.batchId) ? p.batchId : batches[0]?.id;
  const parsed = academicContextSchema.safeParse({
    campusId,
    batchId,
    sessionId: read("sessionId", options.sessions[0]?.id ?? ""),
    semesterNo: Number(read("semesterNo", "1")),
  });
  const context = parsed.success ? parsed.data : null;
  const loaded = context
    ? await getAcademicGrid(scope, context)
        .then((rows) => ({ rows, error: null }))
        .catch((error: unknown) => {
          if (error instanceof ValidationError || error instanceof NotFoundError)
            return { rows: [], error: error.message };
          throw error;
        })
    : { rows: [], error: null };
  const rows = loaded.rows;
  if (p.source === "comparison" && context && !loaded.error) {
    await writeAudit({
      actor: { kind: "user", userId: access.data.viewer.userId },
      action: "academic.drilldown",
      entityType: "semester_result",
      campusId: context.campusId,
      meta: {
        source: "hq.comparison",
        batchId: context.batchId,
        sessionId: context.sessionId,
        rowCount: rows.length,
      },
    });
  }
  return (
    <div className="space-y-6 min-w-0">
      <div>
        <h1 className="text-2xl font-semibold">SGPA</h1>
        <Link href="/hq/academics/import" className="underline">
          Import SGPA CSV
        </Link>
        <p className="text-text-muted">
          SGPA per semester is the only mark Campus MSOT keeps. Review changes before saving; every
          changed value is audited.
        </p>
      </div>
      {context ? (
        <ExportMenu
          csvHref={`/api/v1/exports/academics.semester.csv?${new URLSearchParams(Object.entries(context).map(([key, value]) => [key, String(value)]))}`}
        />
      ) : (
        <p>Select a valid academic grid to export.</p>
      )}
      <form className="flex flex-wrap items-end gap-3" action="/hq/academics">
        <label>
          Campus
          <select className="block rounded border p-2" name="campusId" defaultValue={campusId}>
            {options.campuses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Batch
          <select
            className="block rounded border p-2"
            name="batchId"
            defaultValue={typeof batchId === "string" ? batchId : ""}
          >
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Session
          <select
            className="block rounded border p-2"
            name="sessionId"
            defaultValue={context?.sessionId}
          >
            {options.sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Semester
          <input
            className="block w-24 rounded border p-2"
            name="semesterNo"
            type="number"
            min="1"
            max="12"
            defaultValue={context?.semesterNo ?? 1}
          />
        </label>
        <button className="rounded bg-primary-solid px-4 py-2 text-on-primary" type="submit">
          Load grid
        </button>
      </form>
      {loaded.error ? (
        <p role="alert">{loaded.error}</p>
      ) : !context ? (
        <p role="alert">Select a valid campus, batch, session and semester.</p>
      ) : (
        <AcademicGrid key={JSON.stringify(context)} context={context} rows={rows} />
      )}
    </div>
  );
}
