import type { ReactNode } from "react";

import type { ColumnDef } from "./types";

import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { describe, expect, it, vi } from "vitest";

import { DataTableColumnsPanel } from "./columns-panel";
import { DataTable } from "./data-table";
import { DataTableSearch } from "./search";
import { MIN_TARGET_SIZE, SIZES } from "./size";
import { useDataTable } from "./use-data-table";

interface Item {
  id: string;
  name: string;
  group: string;
  children?: Item[];
}

const items: Item[] = [
  {
    id: "1",
    name: "Alpha",
    group: "Core",
    children: [
      {
        id: "1a",
        name: "Alpha child",
        group: "Core"
      }
    ]
  },
  {
    id: "2",
    name: "Beta",
    group: "Core"
  }
];

const columns: Array<ColumnDef<Item, any>> = [
  {
    accessorKey: "name",
    header: "Name",
    meta: { filter: "text" }
  },
  { accessorKey: "group", header: "Group" }
];

const getRowId = (item: Item) => item.id;

function wrapper({ children }: { children: ReactNode }) {
  return (
    <StrictMode>
      <MantineProvider>{children}</MantineProvider>
    </StrictMode>
  );
}

function CompoundControlsHarness() {
  const table = useDataTable({
    data: items,
    columns,
    getRowId,
    enableGlobalFilter: true,
    defaultGlobalFilter: "al",
    enableColumnOrdering: true
  });

  return (
    <>
      <DataTableSearch table={table} />
      <DataTableColumnsPanel table={table} />
    </>
  );
}

describe("minimum target sizes (WCAG 2.5.8)", () => {
  it("gives every size scale an action target of at least 24px and room for it in injected columns", () => {
    for (const scale of Object.values(SIZES)) {
      expect(scale.action).toBeGreaterThanOrEqual(MIN_TARGET_SIZE);
      expect(scale.injectedWidth).toBeGreaterThanOrEqual(scale.action + scale.horizontalSpacing * 2 + 2);
    }
  });

  it.each([
    { size: "xs" as const, glyph: "12" },
    { size: "sm" as const, glyph: "14" },
    { size: "md" as const, glyph: "16" }
  ])("renders row drag handles, expanders, filter triggers, and pagination at >= 24px at size=$size while keeping glyph size", ({ size, glyph }) => {
    const { container } = render(
      <DataTable
        enablePagination
        enableRowOrdering
        columns={columns}
        data={items}
        getRowId={getRowId}
        renderDetailPanel={row => <span>{row.original.name}</span>}
        size={size}
        onRowReorder={vi.fn()}
      />,
      { wrapper }
    );

    const dragHandle = screen.getAllByLabelText("Drag to reorder row")[0] as HTMLElement;
    expect(dragHandle.style.getPropertyValue("--ai-size")).toBe("calc(1.5rem * var(--mantine-scale))");
    expect(dragHandle.querySelector("svg")?.getAttribute("width")).toBe(glyph);

    const expander = screen.getAllByLabelText("Expand row")[0] as HTMLElement;
    expect(expander.style.getPropertyValue("--ai-size")).toBe("calc(1.5rem * var(--mantine-scale))");
    expect(expander.querySelector("svg")?.getAttribute("width")).toBe(glyph);

    const filterTrigger = screen.getByLabelText("Filter Name");
    expect(filterTrigger.style.getPropertyValue("--ai-size")).toBe("calc(1.5rem * var(--mantine-scale))");
    expect(filterTrigger.querySelector("svg")?.getAttribute("width")).toBe(glyph);

    const pagination = container.querySelector<HTMLElement>(".mantine-Pagination-root")!;
    expect(pagination.style.getPropertyValue("--pagination-control-size")).toBe("var(--pagination-control-size-sm)");
  });

  it("renders tree expand-all and group row toggles at >= 24px at size=xs", () => {
    const tree = render(
      <DataTable
        columns={columns}
        data={items}
        getRowId={getRowId}
        getSubRows={item => item.children}
        size="xs"
      />,
      { wrapper }
    );
    const expandAll = screen.getByLabelText("Expand all rows");
    expect(expandAll.style.getPropertyValue("--ai-size")).toBe("calc(1.5rem * var(--mantine-scale))");
    expect(expandAll.querySelector("svg")?.getAttribute("width")).toBe("12");
    tree.unmount();

    render(
      <DataTable
        enableGrouping
        columns={columns}
        data={items}
        defaultGrouping={["group"]}
        getRowId={getRowId}
        size="xs"
      />,
      { wrapper }
    );
    const groupToggle = screen.getByLabelText("Expand row");
    expect(groupToggle.style.getPropertyValue("--ai-size")).toBe("calc(1.5rem * var(--mantine-scale))");
    expect(groupToggle.querySelector("svg")?.getAttribute("width")).toBe("12");
  });

  it("renders clear buttons and columns-panel drag handles at >= 24px", async () => {
    const standalone = render(<CompoundControlsHarness />, { wrapper });

    const searchClear = screen.getByLabelText("Clear filter");
    expect(searchClear.style.getPropertyValue("--cb-size")).toBe("calc(1.5rem * var(--mantine-scale))");

    const columnHandle = screen.getAllByLabelText("Drag to reorder column")[0] as HTMLElement;
    expect(columnHandle.style.getPropertyValue("--ai-size")).toBe("calc(1.5rem * var(--mantine-scale))");
    standalone.unmount();

    render(
      <DataTable
        columns={columns}
        data={items}
        defaultColumnFilters={[{ id: "name", value: "Alpha" }]}
        getRowId={getRowId}
        size="xs"
      />,
      { wrapper }
    );
    fireEvent.click(screen.getByLabelText("Filter Name"));
    expect(await screen.findByLabelText("Clear filter")).toBeTruthy();
    expect(screen.getByLabelText("Clear filter").style.getPropertyValue("--cb-size")).toBe(
      "calc(1.5rem * var(--mantine-scale))"
    );
  });
});
