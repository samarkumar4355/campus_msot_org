import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { AnalyticsChart, AnalyticsFiltersForm, HqComparisonView } from "./analytics-views";

describe("aggregate analytics presentation", () => {
  it("provides explicit empty states, table equivalents and all required filter controls", () => {
    render(
      <>
        <AnalyticsFiltersForm
          action="/hq"
          filters={{}}
          options={{ campuses: [], sessions: [], batches: [], sections: [] }}
        />
        <HqComparisonView rows={[]} trends={[]} filters={{}} />
      </>,
    );
    for (const label of [
      "Campus",
      "Session",
      "Year",
      "Batch",
      "Section",
      "Readiness category",
      "Platform",
      "From (IST)",
      "To (IST)",
    ])
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    expect(screen.getByText("No campuses match these filters.")).toBeInTheDocument();
    for (const title of [
      "Median LeetCode points",
      "Median Codeforces rating",
      "Average SGPA",
      "Hackathon points",
      "Verification backlog",
    ])
      expect(screen.getByRole("columnheader", { name: title })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Campus comparison table" })).toHaveAttribute(
      "tabindex",
      "0",
    );
  });
  it("renders zero separately from unknown in accessible chart figures", () => {
    render(
      <AnalyticsChart
        title="DEMO observations"
        rows={[
          { label: "Zero", value: 0 },
          { label: "Unknown", value: null },
        ]}
      />,
    );
    expect(screen.getByRole("table", { hidden: true })).toHaveTextContent(
      "Zero0UnknownNot available",
    );
  });
});
