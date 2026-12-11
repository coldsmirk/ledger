import type { RowSelectionState } from "@tanstack/react-table";
import type { ReactNode } from "react";

import type { DataTableSelectionBarProps } from "./selection-bar";
import type { ColumnDef } from "./types";

import { Button, createTheme, MantineProvider } from "@mantine/core";
import { fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { describe, expect, it } from "vitest";

import { DataTable } from "./data-table";
import { useDataTable } from "./use-data-table";

interface Person {
  id: string;
  name: string;
}

const people: Person[] = [
  { id: "1", name: "Ada" },
  { id: "2", name: "Grace" }
];

const columns: Array<ColumnDef<Person, any>> = [{ accessorKey: "name", header: "Name" }];
const DEFAULT_SELECTION: RowSelectionState = { 1: true, 2: true };
const EMPTY_SELECTION: RowSelectionState = {};
const EMPTY_BAR_PROPS: Omit<DataTableSelectionBarProps<Person>, "table" | "children"> = {};

const getRowId = (person: Person) => person.id;

function wrapper({ children }: { children: ReactNode }) {
  return (
    <StrictMode>
      <MantineProvider>{children}</MantineProvider>
    </StrictMode>
  );
}

function SelectionBarHarness({
  initialSelection = DEFAULT_SELECTION,
  barProps = EMPTY_BAR_PROPS
}: {
  initialSelection?: RowSelectionState;
  barProps?: Omit<DataTableSelectionBarProps<Person>, "table" | "children">;
}) {
  const table = useDataTable({
    data: people,
    columns,
    getRowId,
    enableRowSelection: true,
    defaultRowSelection: initialSelection
  });

  return (
    <DataTable.SelectionBar table={table} {...barProps}>
      <Button size="compact-xs" variant="light">
        Approve
      </Button>
    </DataTable.SelectionBar>
  );
}

describe("DataTable.SelectionBar", () => {
  it("renders nothing when no rows are selected", () => {
    const { container } = render(<SelectionBarHarness initialSelection={EMPTY_SELECTION} />, { wrapper });

    expect(container.querySelector(".ledger-selection-bar")).toBeNull();
  });

  it("renders count, clear button with icon, then children by default and clears selection on click", () => {
    const { container } = render(<SelectionBarHarness />, { wrapper });
    const bar = container.querySelector<HTMLElement>(".ledger-selection-bar")!;
    const count = screen.getByText("2 selected");
    const clearButton = screen.getByRole("button", { name: "Clear selection" });
    const actionButton = screen.getByRole("button", { name: "Approve" });

    expect(count.style.fontVariantNumeric).toBe("tabular-nums");
    expect(clearButton.querySelector("svg")).not.toBeNull();

    // Default DOM order: count -> clear -> children
    expect(count.compareDocumentPosition(clearButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(clearButton.compareDocumentPosition(actionButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(bar).toBeTruthy();

    fireEvent.click(clearButton);
    expect(container.querySelector(".ledger-selection-bar")).toBeNull();
  });

  it("places clear after actions and renders words alone when configured", () => {
    render(
      <SelectionBarHarness
        barProps={{
          clearPlacement: "after-actions",
          withClearIcon: false,
          gap: "xs",
          clearButtonProps: {
            color: "gray",
            size: "sm",
            variant: "default"
          }
        }}
      />,
      { wrapper }
    );

    const count = screen.getByText("2 selected");
    const clearButton = screen.getByRole("button", { name: "Clear selection" });
    const actionButton = screen.getByRole("button", { name: "Approve" });

    // Order: count -> actions -> clear
    expect(count.compareDocumentPosition(actionButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(actionButton.compareDocumentPosition(clearButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // Words alone: no glyph inside the clear button
    expect(clearButton.querySelector("svg")).toBeNull();
    expect(clearButton.dataset.variant).toBe("default");
    expect(clearButton.dataset.size).toBe("sm");
  });

  it("respects theme-level DataTableSelectionBar defaultProps", () => {
    const theme = createTheme({
      components: {
        DataTableSelectionBar: {
          defaultProps: {
            clearPlacement: "after-actions",
            withClearIcon: false
          }
        }
      }
    });

    render(
      <StrictMode>
        <MantineProvider theme={theme}>
          <SelectionBarHarness />
        </MantineProvider>
      </StrictMode>
    );

    const clearButton = screen.getByRole("button", { name: "Clear selection" });
    const actionButton = screen.getByRole("button", { name: "Approve" });

    expect(actionButton.compareDocumentPosition(clearButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(clearButton.querySelector("svg")).toBeNull();
  });
});
