import Link from "next/link";

import type { QueueRow } from "@campus-msot/core/verification";

export function StudentWorkPanel({
  rows,
  zone,
}: {
  rows: readonly QueueRow[];
  zone: "admin" | "hq";
}) {
  if (!rows.length) return <p>No submissions in this section.</p>;
  return (
    <ul className="space-y-3">
      {rows.map((item) => (
        <li key={item.id} className="rounded-card border border-border p-4">
          <Link
            className="font-medium underline"
            href={`/${zone}/verification?item=${item.id}&itemKind=${item.kind}`}
          >
            {item.title}
          </Link>
          <p>
            {item.kind} · {item.status} · Version {item.version}
          </p>
        </li>
      ))}
    </ul>
  );
}
