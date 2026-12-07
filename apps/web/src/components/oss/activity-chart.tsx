"use client";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export interface ActivityMonth {
  readonly month: string;
  readonly prs: number;
}
export function OssActivityChart({ months }: { readonly months: readonly ActivityMonth[] }) {
  return (
    <figure className="min-w-0" aria-label="Pull requests created in the last twelve months">
      <div className="h-64 min-w-0 w-full">
        <ResponsiveContainer
          width="100%"
          height="100%"
          minWidth={0}
          initialDimension={{ width: 320, height: 256 }}
        >
          <BarChart data={[...months]} accessibilityLayer>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="month" tick={{ fontSize: 11 }} />
            <YAxis allowDecimals={false} width={30} />
            <Tooltip />
            <Bar
              dataKey="prs"
              name="Qualifying PRs"
              fill="var(--color-accent-text, #2563eb)"
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <figcaption className="mt-2 text-sm text-text-muted">
        Qualifying PRs by creation month (UTC). Only successfully synced public PRs are included.
      </figcaption>
      <details className="mt-2 text-sm">
        <summary>Activity as a table</summary>
        <table className="mt-2">
          <caption className="sr-only">Monthly qualifying pull requests</caption>
          <thead>
            <tr>
              <th scope="col">Month</th>
              <th scope="col">PRs</th>
            </tr>
          </thead>
          <tbody>
            {months.map((row) => (
              <tr key={row.month}>
                <th scope="row" className="pr-8 text-left">
                  {row.month}
                </th>
                <td>{row.prs}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
