import type { QueueRow } from "@campus-msot/core/verification";

export function StudentWorkPanel({ rows }: { rows: readonly QueueRow[]; zone?: "admin" | "hq" }) {
  if (!rows.length) return <p>No submissions in this section.</p>;
  return (
    <ul className="space-y-3">
      {rows.map((item) => (
        <li key={item.id} className="rounded-card border border-border p-4">
          <p className="font-medium">{item.title}</p>
          <p>
            {item.kind} · {item.status === "draft" ? "Draft" : "Published"} · Version {item.version}
          </p>
        </li>
      ))}
    </ul>
  );
}
