/**
 * The selection cell (docs/selection.md): a press anywhere in it is a press on its box.
 */
import type { ReactNode } from "react";

import type { DataTableProps } from "./data-table-props";
import type { ColumnDef } from "./types";

import { MantineProvider } from "@mantine/core";
import { fireEvent, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { DataTable } from "./data-table";

interface Person {
  id: string;
  name: string;
}

const people: Person[] = ["Carol", "Dana", "Eve", "Fay"].map((name, index) => {
  return { id: String(index + 1), name };
});

const columns: Array<ColumnDef<Person>> = [{ accessorKey: "name", header: "Name" }];

function Chosen(props: Partial<DataTableProps<Person>>) {
  return (
    <DataTable<Person>
      enableRowSelection
      columns={columns}
      data={people}
      getRowId={person => person.id}
      {...props as object}
    />
  );
}

function shown(children: ReactNode) {
  return render(<MantineProvider>{children}</MantineProvider>);
}

const cellOf = (row: string) => document.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(row)}"] .ledger-selection-cell`)!;

it.each([{ listView: false }, { listView: true }])(
  "chooses by a press beside the box, and never presses the row, as a list: $listView",
  ({ listView }) => {
    const onRowSelectionChange = vi.fn();
    const onRowClick = vi.fn();
    shown(
      <Chosen
        listView={listView}
        renderListRow={row => row.original.name}
        onRowClick={onRowClick}
        onRowSelectionChange={onRowSelectionChange}
      />
    );

    fireEvent.click(cellOf("2"));

    expect(onRowSelectionChange).toHaveBeenLastCalledWith({ 2: true });
    expect(cellOf("2").querySelector("input")!.checked).toBe(true);
    expect(onRowClick).not.toHaveBeenCalled();
  }
);

it("chooses a range by a press beside the box with Shift", () => {
  const onRowSelectionChange = vi.fn();
  shown(<Chosen onRowSelectionChange={onRowSelectionChange} />);

  fireEvent.click(cellOf("1"));
  fireEvent.click(cellOf("3"), { shiftKey: true });

  expect(onRowSelectionChange).toHaveBeenLastCalledWith({
    1: true,
    2: true,
    3: true
  });
});

it("chooses the one row of a single choice by a press beside its radio", () => {
  const onRowSelectionChange = vi.fn();
  shown(<Chosen enableMultiRowSelection={false} onRowSelectionChange={onRowSelectionChange} />);

  fireEvent.click(cellOf("3"));

  expect(onRowSelectionChange).toHaveBeenLastCalledWith({ 3: true });
});

it("chooses nothing by a press beside a box that cannot be chosen", () => {
  const onRowSelectionChange = vi.fn();
  shown(<Chosen enableRowSelection={row => row.id !== "2"} onRowSelectionChange={onRowSelectionChange} />);

  fireEvent.click(cellOf("2"));

  expect(onRowSelectionChange).not.toHaveBeenCalled();
});

it("leaves a control of the host's in the cell its own press", () => {
  const onRowSelectionChange = vi.fn();
  const onHelp = vi.fn();
  shown(
    <Chosen
      selectionColumn={{
        cell: ({ row }) => (
          <>
            <button type="button" onClick={onHelp}>{`Why ${row.original.name}`}</button>
            <input type="checkbox" />
          </>
        )
      }}
      onRowSelectionChange={onRowSelectionChange}
    />
  );

  fireEvent.click(cellOf("1").querySelector("button")!);

  expect(onHelp).toHaveBeenCalledOnce();
  expect(cellOf("1").querySelector("input")!.checked).toBe(false);
});
