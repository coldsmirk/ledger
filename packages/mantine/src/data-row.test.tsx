import type { DataTableProps } from "./data-table-props";
import type { ColumnDef } from "./types";

import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { describe, expect, it, vi } from "vitest";

import { DataTable } from "./data-table";

interface Person {
  id: string;
  name: string;
  age: number;
}

const people: Person[] = [
  {
    id: "1",
    name: "Carol",
    age: 30
  },
  {
    id: "2",
    name: "Alice",
    age: 25
  },
  {
    id: "3",
    name: "Bob",
    age: 41
  }
];

const drawName = vi.fn(({ getValue }: { getValue: () => unknown }) => <b>{String(getValue())}</b>);

const columns: Array<ColumnDef<Person, any>> = [
  {
    id: "number",
    header: "No.",
    cell: ({ row }) => row.getDisplayIndex() + 1
  },
  {
    accessorKey: "name",
    header: "Name",
    cell: drawName
  },
  { accessorKey: "age", header: "Age" }
];

function view(props: Partial<DataTableProps<Person>> = {}) {
  return (
    <StrictMode>
      <MantineProvider>
        <DataTable<Person>
          enableGlobalFilter
          enableRowSelection
          columns={columns}
          data={people}
          getRowId={({ id }) => id}
          {...props as object}
        />
      </MantineProvider>
    </StrictMode>
  );
}

/**
 * What each row says, its number and its name, and the stripe it is drawn on.
 */
function rows(): string[] {
  return [...document.querySelectorAll<HTMLElement>("[data-row-id]")].map(row => {
    const said = ["number", "name"].map(id => row.querySelector(`[data-ledger-column-id="${CSS.escape(id)}"]`)!.textContent);

    return [...said, row.dataset.parity].join(" ");
  });
}

describe("the cells of a row that only moves", () => {
  it("go along as they are as the rows are sorted, but for those that say where it stands", () => {
    render(view());
    expect(rows()).toEqual(["1 Carol odd", "2 Alice even", "3 Bob odd"]);

    drawName.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Name" }));

    expect(rows()).toEqual(["1 Alice odd", "2 Bob even", "3 Carol odd"]);
    expect(drawName).not.toHaveBeenCalled();
  });

  it("go along as the rows before it are filtered away", () => {
    const { rerender } = render(view({ globalFilter: "" }));

    drawName.mockClear();
    rerender(view({ globalFilter: "bob" }));

    expect(rows()).toEqual(["1 Bob odd"]);
    expect(drawName).not.toHaveBeenCalled();
  });
});

it("draws the cells of a row anew as it is chosen, and of no other", () => {
  render(view());
  drawName.mockClear();
  fireEvent.click(screen.getByRole("checkbox", { name: "Select Alice" }));

  expect(new Set(drawName.mock.calls.map(([{ getValue }]) => getValue()))).toEqual(new Set(["Alice"]));
});
