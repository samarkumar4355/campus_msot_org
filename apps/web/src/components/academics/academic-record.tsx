import Link from "next/link";

import type { AcademicRecordView } from "@campus-msot/core/academics";

export function AcademicRecord({
  record,
  own = false,
  hq = false,
}: {
  readonly record: AcademicRecordView;
  readonly own?: boolean;
  readonly hq?: boolean;
}) {
  return (
    <section aria-label={own ? "Your SGPA" : "SGPA"} className="space-y-4 rounded border p-4">
      <h2 className="text-xl font-semibold">{own ? "Your SGPA" : "SGPA"}</h2>
      <p className="text-text-muted">
        Read-only. SGPA is the only mark Campus MSOT keeps. Ask your campus manager to correct it.
      </p>
      {record.semesters && (
        <div>
          <h3 className="font-semibold">SGPA by semester</h3>
          {record.semesters.length ? (
            <ul>
              {record.semesters.map((row, index) => (
                <li key={index}>
                  Semester {row.semesterNo}: SGPA {row.sgpa ?? "Not recorded"}
                  {row.publishedOn ? ` · Published ${row.publishedOn}` : ""}
                </li>
              ))}
            </ul>
          ) : (
            <p>No semester results recorded.</p>
          )}
        </div>
      )}
      {hq && (
        <Link className="underline" href="/hq/academics">
          Open the SGPA grid
        </Link>
      )}
    </section>
  );
}
