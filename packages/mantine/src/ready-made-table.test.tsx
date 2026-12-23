/**
 * A table given ready-made (`table`): it holds its options already, so none stands beside it, by
 * type, in a warning where no type is read, and never on the page (docs/api.md#datatablepropstdata).
 */
import type { ReactNode } from "react";

import type { DataTableProps } from "./data-table-props";
import type { ColumnDef } from "./types";

import { createTheme, MantineProvider } from "@mantine/core";
import { render, screen } from "@testing-library/react";
import { expect, it, onTestFinished, vi } from "vitest";

import { DataTable } from "./data-table";
import { useDataTable } from "./use-data-table";

interface Person {
  id: string;
  name: string;
}

const people: Person[] = [{ id: "1", name: "Carol" }];
const columns: Array<ColumnDef<Person>> = [{ accessorKey: "name", header: "Name" }];

function ReadyMade({ beside }: { beside?: Omit<DataTableProps<Person>, "table" | "data" | "columns"> }) {
  const table = useDataTable({ data: people, columns });

  // What stands beside it here is what a caller without types, or one that casts, would give.
  return <DataTable {...beside as object} data-testid="table" table={table} />;
}

function shown(children: ReactNode, theme = createTheme({})): HTMLElement {
  render(<MantineProvider theme={theme}>{children}</MantineProvider>);

  return screen.getByTestId("table");
}

function warnings(): { said: () => string[] } {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  onTestFinished(() => warn.mockRestore());

  return { said: () => warn.mock.calls.map(([message]) => String(message)) };
}

function Refused() {
  const table = useDataTable({ data: people, columns });

  return (
    <>
      {/* @ts-expect-error -- `defaultColumn` is read by `useDataTable` alone. */}
      <DataTable defaultColumn={{ minSize: 56 }} table={table} />
      {/* @ts-expect-error -- so is every other of its options. */}
      <DataTable enableSorting={false} table={table} />
    </>
  );
}

it("takes no option of useDataTable beside the table it made", () => {
  warnings();

  expect(() => render(<MantineProvider><Refused /></MantineProvider>)).not.toThrow();
});

it("says which options do nothing beside it, and keeps them off the page", () => {
  const { said } = warnings();
  const root = shown(<ReadyMade beside={{ defaultColumn: { minSize: 56 }, enableHiding: false }} />);

  expect(said()).toEqual([expect.stringContaining("enableHiding, defaultColumn do nothing beside \"table\"")]);
  expect(root.getAttributeNames()).not.toContain("defaultcolumn");
  expect(root.getAttributeNames()).not.toContain("enablehiding");
});

it("leaves aside, unsaid, the options a theme gives the tables that are made here", () => {
  const { said } = warnings();
  const theme = createTheme({ components: { DataTable: DataTable.extend({ defaultProps: { enableSorting: false, defaultColumn: { minSize: 56 } } }) } });
  const root = shown(<ReadyMade />, theme);

  expect(said()).toEqual([]);
  expect(root.getAttributeNames()).not.toContain("defaultcolumn");
  expect(root.getAttributeNames()).not.toContain("enablesorting");
});
