import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { expectNoSeriousAxeViolations } from "../../../test/axe";
import { DataTable, type DataTableColumn, type DataTableQuery } from "./data-table";
import { EmptyState } from "./feedback";

interface Row {
  id: string;
  name: string;
  roll: string;
  solved: number;
  campus: string;
  email: string;
}

const ALL: Row[] = Array.from({ length: 23 }, (_, i) => ({
  id: `r${i + 1}`,
  name: `Student ${String(i + 1).padStart(2, "0")}`,
  roll: `R-${100 - i}`,
  solved: (i * 13) % 50,
  campus: i % 2 ? "Campus B" : "Campus A",
  email: `s${i + 1}@students.mirai.test`,
}));

const COLUMNS: DataTableColumn<Row>[] = [
  {
    id: "name",
    header: "Name",
    cell: (r) => r.name,
    sortable: true,
    hideable: false,
    card: "primary",
  },
  { id: "roll", header: "Roll", cell: (r) => r.roll, sortable: true, card: "primary" },
  {
    id: "solved",
    header: "Solved",
    cell: (r) => r.solved,
    sortable: true,
    align: "end",
    card: "primary",
  },
  { id: "campus", header: "Campus", cell: (r) => r.campus, card: "secondary" },
  { id: "email", header: "Email", cell: (r) => r.email, defaultHidden: true, card: "secondary" },
];

/** Simulates the server: sorts and pages ALL for each query, as a list endpoint would. */
function ServerBacked({
  layout = "table",
  onQuery,
  initial = { page: 1, pageSize: 10, sort: { key: "name", dir: "asc" } },
  rowActions,
}: {
  layout?: "table" | "cards";
  onQuery?: (q: DataTableQuery) => void;
  initial?: DataTableQuery;
  rowActions?: (row: Row) => React.ReactNode;
}) {
  const [query, setQuery] = useState<DataTableQuery>(initial);
  const sorted = [...ALL].sort((a, b) => {
    const key = query.sort.key as "name" | "roll" | "solved";
    const cmp = key === "solved" ? a.solved - b.solved : a[key].localeCompare(b[key]);
    return query.sort.dir === "asc" ? cmp : -cmp;
  });
  const rows = sorted.slice((query.page - 1) * query.pageSize, query.page * query.pageSize);
  return (
    <DataTable
      caption="Students"
      columns={COLUMNS}
      rows={rows}
      getRowId={(r) => r.id}
      total={ALL.length}
      query={query}
      onQueryChange={(next) => {
        onQuery?.(next);
        setQuery(next);
      }}
      layout={layout}
      rowActions={rowActions}
      exportSlot={<button type="button">Export CSV</button>}
    />
  );
}

function bodyRows() {
  const table = screen.getByRole("table", { name: "Students" });
  return within(table).getAllByRole("row").slice(1);
}

function firstCellTexts() {
  return bodyRows().map((r) => within(r).getAllByRole("cell")[0]?.textContent);
}

describe("DataTable (table layout)", () => {
  it("renders a labelled table with a sticky header, toolbar export slot and the first page", async () => {
    const { container } = render(<ServerBacked />);
    const table = screen.getByRole("table", { name: "Students" });
    expect(table.querySelector("thead")?.className).toContain("sticky");
    expect(screen.getByRole("button", { name: "Export CSV" })).toBeInTheDocument();
    expect(bodyRows()).toHaveLength(10);
    expect(firstCellTexts()[0]).toBe("Student 01");
    expect(screen.getByText("Showing 1–10 of 23")).toBeInTheDocument();
    expect(screen.getByText("Page 1 of 3")).toBeInTheDocument();
    await expectNoSeriousAxeViolations(container);
  });

  it("server pagination: Next/Previous request pages and the last page is partial", async () => {
    const user = userEvent.setup();
    const onQuery = vi.fn();
    render(<ServerBacked onQuery={onQuery} />);
    const previous = screen.getByRole("button", { name: "Previous" });
    expect(previous).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(onQuery).toHaveBeenLastCalledWith({
      page: 2,
      pageSize: 10,
      sort: { key: "name", dir: "asc" },
    });
    expect(firstCellTexts()[0]).toBe("Student 11");

    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(bodyRows()).toHaveLength(3);
    expect(screen.getByText("Showing 21–23 of 23")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();

    await user.selectOptions(screen.getByRole("combobox", { name: "Rows per page" }), "25");
    expect(onQuery).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 25,
      sort: { key: "name", dir: "asc" },
    });
    expect(bodyRows()).toHaveLength(23);
  });

  it("server sorting: header buttons toggle asc/desc, set aria-sort and reset to page 1", async () => {
    const user = userEvent.setup();
    const onQuery = vi.fn();
    render(
      <ServerBacked
        onQuery={onQuery}
        initial={{ page: 2, pageSize: 10, sort: { key: "name", dir: "asc" } }}
      />,
    );
    const nameHeader = screen.getByRole("columnheader", { name: /Name/ });
    expect(nameHeader).toHaveAttribute("aria-sort", "ascending");
    expect(screen.getByRole("columnheader", { name: /Campus/ })).not.toHaveAttribute("aria-sort");

    await user.click(
      within(screen.getByRole("columnheader", { name: /Solved/ })).getByRole("button"),
    );
    expect(onQuery).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 10,
      sort: { key: "solved", dir: "asc" },
    });
    expect(screen.getByRole("columnheader", { name: /Solved/ })).toHaveAttribute(
      "aria-sort",
      "ascending",
    );
    expect(screen.getByRole("columnheader", { name: /Name/ })).not.toHaveAttribute("aria-sort");

    // Keyboard: the sort control is a real button.
    within(screen.getByRole("columnheader", { name: /Solved/ }))
      .getByRole("button")
      .focus();
    await user.keyboard("{Enter}");
    expect(onQuery).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 10,
      sort: { key: "solved", dir: "desc" },
    });
    expect(screen.getByRole("columnheader", { name: /Solved/ })).toHaveAttribute(
      "aria-sort",
      "descending",
    );
    expect(bodyRows()[0]).toHaveTextContent("47");

    // Unsortable columns have no button.
    expect(
      within(screen.getByRole("columnheader", { name: /Campus/ })).queryByRole("button"),
    ).toBeNull();
  });

  it("column visibility: hidden-by-default columns can be shown, identity columns cannot be hidden", async () => {
    const user = userEvent.setup();
    render(<ServerBacked />);
    expect(screen.queryByRole("columnheader", { name: "Email" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Columns" }));
    const menu = await screen.findByRole("menu");
    expect(within(menu).queryByRole("menuitemcheckbox", { name: "Name" })).toBeNull();
    const email = within(menu).getByRole("menuitemcheckbox", { name: "Email" });
    expect(email).toHaveAttribute("aria-checked", "false");
    await user.click(email);
    expect(email).toHaveAttribute("aria-checked", "true");
    await user.click(within(menu).getByRole("menuitemcheckbox", { name: "Campus" }));
    // The open menu hides the rest of the page from assistive tech; close it, then check headers.
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("menu")).toBeNull();
    });
    expect(screen.getByRole("columnheader", { name: "Email" })).toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: /Campus/ })).toBeNull();
  });

  it("row actions render in an Actions column with a screen-reader header", () => {
    render(<ServerBacked rowActions={(r) => <button type="button">Open {r.name}</button>} />);
    expect(screen.getByRole("columnheader", { name: "Actions" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open Student 01" })).toBeInTheDocument();
  });

  it("shows the empty state instead of a table, and skeletons while loading", () => {
    const query: DataTableQuery = { page: 1, pageSize: 10, sort: { key: "name", dir: "asc" } };
    const { rerender } = render(
      <DataTable
        caption="Students"
        columns={COLUMNS}
        rows={[]}
        getRowId={(r) => r.id}
        total={0}
        query={query}
        onQueryChange={() => undefined}
        empty={<EmptyState title="No students yet" action={<a href="#import">Import a CSV</a>} />}
      />,
    );
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByRole("region", { name: "No students yet" })).toBeInTheDocument();
    expect(screen.getByText("No results")).toBeInTheDocument();

    rerender(
      <DataTable
        caption="Students"
        columns={COLUMNS}
        rows={[]}
        getRowId={(r) => r.id}
        total={0}
        query={query}
        onQueryChange={() => undefined}
        loading
        layout="table"
      />,
    );
    const table = screen.getByRole("table", { name: "Students" });
    expect(table).toHaveAttribute("aria-busy", "true");
    expect(table.querySelectorAll("[data-skeleton]").length).toBeGreaterThan(0);
  });
});

describe("DataTable (card mode, below 640 px)", () => {
  it("renders stacked cards with primary fields first and the rest behind More details", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <ServerBacked
        layout="cards"
        rowActions={(r) => <button type="button">Open {r.name}</button>}
      />,
    );
    expect(screen.queryByRole("table")).toBeNull();
    const list = screen.getByRole("list", { name: "Students" });
    const cards = within(list).getAllByRole("listitem");
    expect(cards).toHaveLength(10);

    const first = cards[0]!;
    const terms = within(first)
      .getAllByRole("term")
      .map((t) => t.textContent);
    expect(terms.slice(0, 3)).toEqual(["Name", "Roll", "Solved"]);
    const details = first.querySelector("details");
    expect(details).not.toBeNull();
    expect(details?.open).toBe(false);
    expect(within(details as HTMLElement).getByText("Campus")).toBeInTheDocument();
    expect(within(first).getByRole("button", { name: "Open Student 01" })).toBeInTheDocument();

    await user.click(within(first).getByText("More details"));
    expect(details?.open).toBe(true);
    await expectNoSeriousAxeViolations(container);
  });

  it("offers sorting through a labelled select, and paginates", async () => {
    const user = userEvent.setup();
    const onQuery = vi.fn();
    render(<ServerBacked layout="cards" onQuery={onQuery} />);
    await user.selectOptions(screen.getByRole("combobox", { name: "Sort by" }), "solved:desc");
    expect(onQuery).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 10,
      sort: { key: "solved", dir: "desc" },
    });
    const list = screen.getByRole("list", { name: "Students" });
    expect(within(list).getAllByRole("listitem")[0]).toHaveTextContent("47");

    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Showing 11–20 of 23")).toBeInTheDocument();
  });

  it("auto layout renders both, switched by CSS at 640 px", () => {
    const query: DataTableQuery = { page: 1, pageSize: 10, sort: { key: "name", dir: "asc" } };
    const { container } = render(
      <DataTable
        caption="Students"
        columns={COLUMNS}
        rows={ALL.slice(0, 3)}
        getRowId={(r) => r.id}
        total={3}
        query={query}
        onQueryChange={() => undefined}
      />,
    );
    expect(container.querySelector("[data-layout='table']")?.className).toContain(
      "hidden sm:block",
    );
    expect(container.querySelector("[data-layout='cards']")?.className).toContain("sm:hidden");
  });
});
