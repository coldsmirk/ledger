/**
 * A table drawn as a list (docs/list-view.md): ledger's control cells and one cell the host draws, with
 * no head, and the rows heard, chosen, opened and moved through as in the table.
 */
import type { ReactNode } from "react";

import type { DataTableProps } from "./data-table-props";
import type { ColumnDef, Row } from "./types";

import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, onTestFinished, vi } from "vitest";

import { DataTable } from "./data-table";

interface Person {
  id: string;
  name: string;
  role: string;
  city: string;
  reports?: Person[];
}

const people: Person[] = [
  {
    id: "1",
    name: "Carol",
    role: "Surveyor",
    city: "Leeds"
  },
  {
    id: "2",
    name: "Dana",
    role: "Editor",
    city: "York"
  }
];

const columns: Array<ColumnDef<Person>> = [
  { accessorKey: "name", header: "Name" },
  { accessorKey: "role", header: "Role" },
  {
    accessorKey: "city",
    header: "City",
    footer: "Cities"
  }
];

/**
 * A list row as a host draws it: the name, then every other column the person has in view, each with
 * its name.
 */
function listRow(row: Row<Person>): ReactNode {
  const rest = row.getVisibleCells().filter(cell => !cell.column.id.startsWith("ledger:") && cell.column.id !== "name");

  return (
    <div>
      <strong>{row.original.name}</strong>
      {rest.map(cell => <span key={cell.id}>{`${String(cell.column.columnDef.header)}: ${String(cell.getValue())}`}</span>)}
    </div>
  );
}

function Listed(props: Partial<DataTableProps<Person>>) {
  return (
    <DataTable<Person>
      listView
      aria-label="People"
      columns={columns}
      data={people}
      getRowId={person => person.id}
      getRowLabel={row => row.original.name}
      renderListRow={listRow}
      {...props as object}
    />
  );
}

function shown(children: ReactNode) {
  return render(<MantineProvider>{children}</MantineProvider>);
}

const bodyRows = () => [...document.querySelectorAll<HTMLElement>(".ledger-tbody tr[data-row-id]")];

const cellsOf = (row: HTMLElement) => within(row).getAllByRole("cell").map(cell => cell.textContent);

const root = () => document.querySelector<HTMLElement>(".ledger-root")!;

it("draws each row as one cell of the host's, with no head and no footer", () => {
  shown(<Listed />);

  expect(screen.queryAllByRole("columnheader")).toHaveLength(0);
  expect(document.querySelector(".ledger-footer")).toBeNull();
  expect(bodyRows().map(row => cellsOf(row))).toEqual([["CarolRole: SurveyorCity: Leeds"], ["DanaRole: EditorCity: York"]]);
  expect(root().dataset.listView).toBe("true");
  expect(document.querySelectorAll(".ledger-table col[data-ledger-list]")).toHaveLength(1);
});

it("keeps a person's order and hidden columns in the cells it hands the host", () => {
  shown(<Listed columnOrder={["city", "name", "role"]} columnVisibility={{ role: false }} />);

  expect(bodyRows().map(row => cellsOf(row))).toEqual([["CarolCity: Leeds"], ["DanaCity: York"]]);
});

it("keeps the selection box before the cell, named by the row, and counts both", () => {
  const onRowSelectionChange = vi.fn();
  shown(<Listed enableRowSelection onRowSelectionChange={onRowSelectionChange} />);

  const [first] = bodyRows();

  expect(within(first!).getAllByRole("cell")).toHaveLength(2);
  fireEvent.click(within(first!).getByRole("checkbox", { name: "Select Carol" }));
  expect(onRowSelectionChange).toHaveBeenLastCalledWith({ 1: true });
});

it("is moved through, activated and chosen by the keys as a table is, and edits no cell", () => {
  const onRowActivate = vi.fn();
  const onEditingCellChange = vi.fn();
  shown(
    <Listed
      enableActiveRow
      enableRowSelection
      columns={[
        {
          accessorKey: "name",
          header: "Name",
          meta: { edit: "text" as never }
        }
      ]}
      onEditCommit={() => undefined}
      onEditingCellChange={onEditingCellChange}
      onRowActivate={onRowActivate}
    />
  );

  const viewport = screen.getByRole("rowgroup", { name: "Rows" });

  fireEvent.keyDown(viewport, { key: "ArrowDown" });
  fireEvent.keyDown(viewport, { key: "ArrowDown" });
  expect(screen.getByRole("status", { name: "" })).toHaveTextContent("Dana");
  expect(bodyRows()[1]!.getAttribute("aria-current")).toBe("true");

  fireEvent.keyDown(viewport, { key: " " });
  expect(bodyRows()[1]!.getAttribute("aria-selected")).toBe("true");

  fireEvent.keyDown(viewport, { key: "Enter" });
  expect(onRowActivate).toHaveBeenCalledOnce();

  fireEvent.keyDown(viewport, { key: "F2" });
  expect(onEditingCellChange).not.toHaveBeenCalled();
});

it("keeps a tree's indent and expander on its one cell, and says its level and branch on the row", () => {
  const tree: Person[] = [{ ...people[0]!, reports: [people[1]!] }];
  shown(<Listed enableActiveRow data={tree} expanderPlacement="inline" getSubRows={person => person.reports} />);

  const viewport = screen.getByRole("rowgroup", { name: "Rows" });
  const [boss] = bodyRows();

  expect(boss!.getAttribute("aria-level")).toBe("1");
  expect(boss!.getAttribute("aria-expanded")).toBe("false");
  expect(within(boss!).getByRole("gridcell").querySelector(":scope [data-tree-cell] button")).not.toBeNull();

  fireEvent.keyDown(viewport, { key: "ArrowDown" });
  fireEvent.keyDown(viewport, { key: "ArrowRight" });

  const report = bodyRows()[1]!;

  expect(report.getAttribute("aria-level")).toBe("2");
  expect(report.querySelector<HTMLElement>("[data-tree-cell]")!.style.paddingInlineStart).toBe("20px");
});

it("draws the skeleton as a bar over each row's one cell, dressed as that cell is", () => {
  shown(<Listed loading classNames={{ listCell: "host-line" }} data={[]} loadingRowCount={2} />);

  const cells = [...document.querySelectorAll("tr[data-skeleton] td")];

  expect(cells).toHaveLength(document.querySelectorAll("tr[data-skeleton]").length);
  expect(cells.every(cell => cell.matches(".ledger-list-cell.host-line[data-list-cell]"))).toBe(true);
});

const grouped: Person[] = [
  ...people,
  {
    id: "3",
    name: "Eve",
    role: "Editor",
    city: "York"
  }
];

it("draws a group's head in the one cell of its row, and never hands the group to the host", () => {
  const renderListRow = vi.fn(listRow);
  shown(<Listed enableGrouping data={grouped} defaultGrouping={["city"]} renderListRow={renderListRow} />);

  expect(bodyRows().map(row => cellsOf(row))).toEqual([["Leeds(1)"], ["York(2)"]]);
  expect(renderListRow).not.toHaveBeenCalled();

  fireEvent.click(within(bodyRows()[1]!).getByRole("button", { name: "Expand York" }));

  // The grouped column stands first while grouped (docs/grouping.md).
  expect(bodyRows().map(row => cellsOf(row))).toEqual([
    ["Leeds(1)"],
    ["York(2)"],
    ["DanaCity: YorkRole: Editor"],
    ["EveCity: YorkRole: Editor"]
  ]);
});

it("heads a group by a grouping column the person has put away", () => {
  shown(<Listed enableGrouping columnVisibility={{ city: false }} data={grouped} defaultGrouping={["city"]} />);

  expect(bodyRows().map(row => cellsOf(row))).toEqual([["Leeds(1)"], ["York(2)"]]);
});

it("leaves a row that spans the table as it is", () => {
  shown(<Listed renderFullWidthRow={row => row.id === "2" ? "Loading more" : null} />);

  const [, spanning] = bodyRows();

  expect(spanning!.dataset.fullWidthRow).toBe("true");
  expect(within(spanning!).getByRole("cell")).toHaveTextContent("Loading more");
});

it("stays a table where it is given nothing to draw its rows by, and says so", () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  onTestFinished(() => warn.mockRestore());

  shown(<Listed renderListRow={undefined} />);

  expect(screen.getAllByRole("columnheader")).toHaveLength(3);
  expect(root().dataset.listView).toBeUndefined();
  expect(warn).toHaveBeenCalledWith(expect.stringContaining("listView is set without renderListRow"));
});
