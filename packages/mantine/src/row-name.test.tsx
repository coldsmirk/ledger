import type { RowSelectionState } from "@tanstack/react-table";
import type { ReactNode } from "react";

import type { ColumnDef } from "./types";

import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { StrictMode, useState } from "react";
import { describe, expect, it } from "vitest";

import { DataTableColumnsPanel } from "./columns-panel";
import { DataTable } from "./data-table";
import { useDataTable } from "./use-data-table";

interface Person {
  id: string;
  name: string;
  team: string;
}

const people: Person[] = [
  {
    id: "1",
    name: "Ada",
    team: "Core"
  },
  {
    id: "2",
    name: " ",
    team: "Core"
  }
];

const columns: Array<ColumnDef<Person, any>> = [
  { accessorKey: "name", header: "Name" },
  { accessorKey: "team", header: "Team" }
];

const getRowId = (person: Person) => person.id;

function wrapper({ children }: { children: ReactNode }) {
  return (
    <StrictMode>
      <MantineProvider>{children}</MantineProvider>
    </StrictMode>
  );
}

function detail() {
  return <span>detail</span>;
}

describe("a row's controls are named by the row", () => {
  it.each([
    ["getRowLabel", (row: { original: Person }) => `Member ${row.original.id}`, ["Member 1", "Member 2"]],
    ["the leading cell, else the row's place", undefined, ["Ada", "Row 2"]]
  ])("names each selection box and expander by %s", (_, getRowLabel, names) => {
    render(
      <DataTable
        enableRowSelection
        columns={columns}
        data={people}
        getRowId={getRowId}
        getRowLabel={getRowLabel}
        renderDetailPanel={detail}
      />,
      { wrapper }
    );

    for (const name of names) {
      expect(screen.getByRole("checkbox", { name: `Select ${name}` })).toBeTruthy();
      expect(screen.getByRole("button", { name: `Expand ${name}` })).toBeTruthy();
    }
  });

  it("names an open row's expander by what it closes", () => {
    render(<DataTable columns={columns} data={people} getRowId={getRowId} renderDetailPanel={detail} />, { wrapper });

    fireEvent.click(screen.getByRole("button", { name: "Expand Ada" }));

    expect(screen.getByRole("button", { name: "Collapse Ada" })).toBeTruthy();
  });

  it("names the radio of a single selection by the row", () => {
    render(
      <DataTable enableRowSelection columns={columns} data={people} enableMultiRowSelection={false} getRowId={getRowId} />,
      { wrapper }
    );

    expect(screen.getByRole("radio", { name: "Select Ada" })).toBeTruthy();
  });

  it("names a group row by the value its rows share, never by its first row", () => {
    render(
      <DataTable
        enableGrouping
        enableRowSelection
        columns={columns}
        data={people}
        defaultGrouping={["team"]}
        getRowId={getRowId}
        getRowLabel={row => row.original.name}
      />,
      { wrapper }
    );

    expect(screen.getByRole("button", { name: "Expand Core" })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Select Core" })).toBeTruthy();
  });
});

const trio: Person[] = [
  {
    id: "1",
    name: "Ada",
    team: "Core"
  },
  {
    id: "2",
    name: "Bea",
    team: "Core"
  },
  {
    id: "3",
    name: "Cyd",
    team: "Core"
  }
];

const selectedIds = () => [...document.querySelectorAll("[data-selected]")].map(row => (row as HTMLElement).dataset.rowId);
const box = (name: string) => screen.getByRole("checkbox", { name: `Select ${name}` });

function ClearedFromOutside() {
  const [selection, setSelection] = useState<RowSelectionState>({});

  return (
    <>
      <DataTable
        enableRowSelection
        columns={columns}
        data={trio}
        getRowId={getRowId}
        rowSelection={selection}
        onRowSelectionChange={setSelection}
      />

      <button type="button" onClick={() => setSelection({})}>Clear</button>
    </>
  );
}

describe("a shift range departs from the last toggle only while its row stands as left", () => {
  it("toggles the one row once the selection was cleared from outside", () => {
    render(<ClearedFromOutside />, { wrapper });

    fireEvent.click(box("Ada"));
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    fireEvent.click(box("Cyd"), { shiftKey: true });

    expect(selectedIds()).toEqual(["3"]);
  });

  it("covers the range while the anchor stands", () => {
    render(<ClearedFromOutside />, { wrapper });

    fireEvent.click(box("Ada"));
    fireEvent.click(box("Cyd"), { shiftKey: true });

    expect(selectedIds()).toEqual(["1", "2", "3"]);
  });
});

const press = (key: string, shiftKey = false) => fireEvent.keyDown(document.querySelector(".ledger-scroller [tabindex=\"0\"]") as HTMLElement, { key, shiftKey });

describe("Space on the current row", () => {
  it("selects and clears it, and anchors the range Shift+Space covers", () => {
    render(<DataTable enableActiveRow enableRowSelection columns={columns} data={trio} getRowId={getRowId} />, { wrapper });

    press("ArrowDown");
    press(" ");
    expect(selectedIds()).toEqual(["1"]);

    press(" ");
    expect(selectedIds()).toEqual([]);

    press(" ");
    press("End");
    press(" ", true);
    expect(selectedIds()).toEqual(["1", "2", "3"]);
  });

  it("chooses one row at a time and never clears it, as its radio does not", () => {
    render(
      <DataTable
        enableActiveRow
        enableRowSelection
        columns={columns}
        data={trio}
        enableMultiRowSelection={false}
        getRowId={getRowId}
      />,
      { wrapper }
    );

    press("ArrowDown");
    press(" ");
    press(" ");
    expect(selectedIds()).toEqual(["1"]);

    press("ArrowDown");
    press(" ");
    expect(selectedIds()).toEqual(["2"]);
  });

  it("is left to the browser on a row that cannot be selected", () => {
    render(<DataTable enableActiveRow columns={columns} data={trio} getRowId={getRowId} />, { wrapper });

    press("ArrowDown");

    expect(press(" ")).toBe(true);
    expect(selectedIds()).toEqual([]);
  });
});

function PanelBesideTable() {
  const table = useDataTable({
    data: people,
    columns,
    getRowId,
    enableRowSelection: true
  });

  return (
    <>
      <DataTable table={table} />

      <div data-testid="panel">
        <DataTableColumnsPanel table={table} />
      </div>
    </>
  );
}

const sizeOf = (box: HTMLElement) => box.closest<HTMLElement>(".mantine-Checkbox-root")?.style.getPropertyValue("--checkbox-size");

describe("the columns panel's box", () => {
  it("is the size of a table's selection box", () => {
    render(<PanelBesideTable />, { wrapper });

    const inPanel = within(screen.getByTestId("panel")).getByRole("checkbox", { name: "Name" });

    expect(sizeOf(inPanel)).toBe(sizeOf(screen.getByRole("checkbox", { name: "Select Ada" })));
  });
});
