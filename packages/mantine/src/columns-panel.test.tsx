import type { ReactNode } from "react";

import type { ColumnDef, UseDataTableOptions } from "./types";

import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { StrictMode } from "react";
import { describe, expect, it, vi } from "vitest";

import { SELECTION_COLUMN_ID } from "./build-columns";
import { DataTableColumnsPanel } from "./columns-panel";
import { useDataTable } from "./use-data-table";

interface Person {
  id: string;
  name: string;
  email: string;
  age: number;
}

const people: Person[] = [
  {
    id: "1",
    name: "Carol",
    email: "carol@x.dev",
    age: 30
  },
  {
    id: "2",
    name: "Alice",
    email: "alice@x.dev",
    age: 25
  }
];

const columns: Array<ColumnDef<Person, any>> = [
  {
    accessorKey: "name",
    header: "Name",
    size: 130
  },
  { accessorKey: "email", header: "Email" },
  { accessorKey: "age", header: "Age" }
];

function wrapper({ children }: { children: ReactNode }) {
  return (
    <StrictMode>
      <MantineProvider>{children}</MantineProvider>
    </StrictMode>
  );
}

/**
 * The panel with no trigger — its primary shape, and the reason a test never has to open a
 * popover first.
 */
function Panel(options: Partial<UseDataTableOptions<Person>>) {
  const table = useDataTable({
    data: people,
    columns,
    getRowId: person => person.id,
    ...options
  } as UseDataTableOptions<Person>);

  return <DataTableColumnsPanel table={table} />;
}

const rows = () => [...document.querySelectorAll<HTMLElement>(".ledger-columns-panel-item")];

/**
 * The column name a row shows — read from the checkbox label, not the row's `textContent`: the
 * pin segments carry visually hidden accessible names that would leak into the latter.
 */
const titleOf = (row: HTMLElement) => row.querySelector(".ledger-columns-panel-label")?.textContent;

const titles = () => rows().map(row => titleOf(row));

const rowFor = (title: string) => rows().find(row => titleOf(row)?.includes(title))!;

const visibilityBox = (title: string) => within(rowFor(title)).getByRole<HTMLInputElement>("checkbox");

const widthInput = (title: string) => within(rowFor(title)).getByLabelText<HTMLInputElement>("Width");

const noAnimations = () => [];

class StubIntersectionObserver {
  disconnect = vi.fn();
  observe = vi.fn();
  unobserve = vi.fn();

  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }
}

describe("DataTable.ColumnsPanel", () => {
  it("renders bare, keeps hidden columns listed, and never lists ledger's injected columns", () => {
    render(<Panel enableRowSelection defaultColumnVisibility={{ email: false }} />, { wrapper });

    expect(titles()).toEqual(["Name", "Email", "Age"]);
    expect(document.body.innerHTML).not.toContain(SELECTION_COLUMN_ID);

    // The trap door this panel exists to close: a hidden column stays listed, so it can come
    // back without a page refresh. `data-hidden` is the stylesheet's hook for dimming the name.
    expect(visibilityBox("Email").checked).toBe(false);
    expect(rowFor("Email").dataset.hidden).toBe("true");
    fireEvent.click(visibilityBox("Email"));
    expect(visibilityBox("Email").checked).toBe(true);
    expect(rowFor("Email").dataset.hidden).toBeUndefined();
  });

  it("names a row from meta.label ahead of the header, and the id only as a last resort", () => {
    const labelled: Array<ColumnDef<Person, any>> = [
      {
        accessorKey: "name",
        header: "Name",
        meta: { label: "Full name" }
      },
      // A render-function header has no text to fall back on — meta.label is the fix; without
      // either, the raw column id leaks into the panel.
      {
        id: "email",
        accessorKey: "email",
        header: () => <span>Email</span>,
        meta: { label: "Email address" }
      },
      {
        id: "age",
        accessorKey: "age",
        header: () => <span>Age</span>
      }
    ];

    render(<Panel columns={labelled} />, { wrapper });

    expect(titles()).toEqual(["Full name", "Email address", "age"]);
  });

  it("disables the checkbox of a column that declares it cannot hide", () => {
    const fixed: Array<ColumnDef<Person, any>> = [
      {
        accessorKey: "name",
        header: "Name",
        enableHiding: false
      },
      { accessorKey: "age", header: "Age" }
    ];

    render(<Panel columns={fixed} />, { wrapper });

    expect(visibilityBox("Name").disabled).toBe(true);
    expect(visibilityBox("Age").disabled).toBe(false);
  });

  it("moves a column through the three pin states", () => {
    const onColumnPinningChange = vi.fn();

    render(<Panel onColumnPinningChange={onColumnPinningChange} />, { wrapper });

    fireEvent.click(within(rowFor("Name")).getByLabelText("Pin to start"));
    expect(onColumnPinningChange).toHaveBeenLastCalledWith({ start: ["name"], end: [] });

    fireEvent.click(within(rowFor("Name")).getByLabelText("Pin to end"));
    expect(onColumnPinningChange).toHaveBeenLastCalledWith({ start: [], end: ["name"] });

    fireEvent.click(within(rowFor("Name")).getByLabelText("Unpin"));
    expect(onColumnPinningChange).toHaveBeenLastCalledWith({ start: [], end: [] });
  });

  it("never leaks ledger's injected column ids into the pinning slice", () => {
    const onColumnPinningChange = vi.fn();

    render(<Panel enableRowSelection onColumnPinningChange={onColumnPinningChange} />, { wrapper });

    fireEvent.click(within(rowFor("Age")).getByLabelText("Pin to end"));

    // `getState().columnPinning` carries the merged `ledger:select`, so any write derived from it
    // would echo that id back to the consumer and into persisted layout.
    expect(onColumnPinningChange).toHaveBeenLastCalledWith({ start: [], end: ["age"] });
  });

  it("lists the pinned zones ahead of the centre, in the table's display order", () => {
    render(<Panel defaultColumnPinning={{ start: ["age"], end: ["name"] }} />, { wrapper });

    expect(titles()).toEqual(["Age", "Email", "Name"]);
  });

  it("captions the pinned zones, and shows no captions while nothing is pinned", () => {
    const flat = render(<Panel />, { wrapper });

    expect(screen.queryByText("Pinned start")).toBeNull();
    expect(screen.queryByText("Pinned end")).toBeNull();

    flat.unmount();
    render(<Panel defaultColumnPinning={{ start: ["age"], end: ["name"] }} />, { wrapper });

    expect(screen.getByText("Pinned start")).toBeTruthy();
    expect(screen.getByText("Pinned end")).toBeTruthy();
  });

  it("fixes a width and clears it back to auto", () => {
    const onColumnSizingChange = vi.fn();

    render(<Panel enableColumnResizing onColumnSizingChange={onColumnSizingChange} />, { wrapper });

    expect(widthInput("Name").value).toBe("");

    fireEvent.change(widthInput("Name"), { target: { value: "160" } });
    expect(onColumnSizingChange).toHaveBeenLastCalledWith({ name: 160 });

    // The override also survives at rest, as the row's dimmed width mark.
    expect(within(rowFor("Name")).getByText("160px")).toBeTruthy();

    // Cleared means "no override", not zero: the entry is dropped entirely, so the width engine
    // reads the column as unsized again (docs/sizing.md) — and the mark goes with it.
    fireEvent.change(widthInput("Name"), { target: { value: "" } });
    expect(onColumnSizingChange).toHaveBeenLastCalledWith({});
    expect(within(rowFor("Name")).queryByText("160px")).toBeNull();
  });

  it("shows what an unset width actually falls back to, never a blanket Auto", () => {
    render(<Panel enableColumnResizing />, { wrapper });

    // `name` declares `size: 130`, so clearing its override returns it to 130 — not to grow.
    // The placeholder has to say so, or the field lies about a fixed column.
    expect(widthInput("Name").placeholder).toBe("130");
    expect(widthInput("Email").placeholder).toBe("Auto");
  });

  it("offers width and grouping only while the table enables them", () => {
    const { rerender } = render(<Panel />, { wrapper });

    expect(within(rowFor("Name")).queryByLabelText("Width")).toBeNull();
    expect(within(rowFor("Name")).queryByLabelText("Group by this column")).toBeNull();
    expect(document.querySelectorAll(".ledger-columns-panel-handle")).toHaveLength(0);

    rerender(<Panel enableColumnOrdering enableColumnResizing enableGrouping />);

    expect(within(rowFor("Name")).getByLabelText("Width")).toBeTruthy();
    expect(within(rowFor("Name")).getByLabelText("Group by this column")).toBeTruthy();
    expect(document.querySelectorAll(".ledger-columns-panel-handle")).toHaveLength(3);
  });

  it("groups and ungroups through the panel, the only built-in trigger there is", () => {
    const onGroupingChange = vi.fn();

    render(<Panel enableGrouping onGroupingChange={onGroupingChange} />, { wrapper });

    fireEvent.click(within(rowFor("Name")).getByLabelText("Group by this column"));
    expect(onGroupingChange).toHaveBeenLastCalledWith(["name"]);

    fireEvent.click(within(rowFor("Name")).getByLabelText("Ungroup"));
    expect(onGroupingChange).toHaveBeenLastCalledWith([]);
  });

  it("resets to the layout the application declared, not to an empty one", () => {
    const onColumnPinningChange = vi.fn();

    render(
      <Panel defaultColumnPinning={{ start: ["name"], end: [] }} onColumnPinningChange={onColumnPinningChange} />,
      { wrapper }
    );

    fireEvent.click(within(rowFor("Name")).getByLabelText("Unpin"));
    expect(onColumnPinningChange).toHaveBeenLastCalledWith({ start: [], end: [] });

    fireEvent.click(screen.getByRole("button", { name: "Reset" }));

    // Every TanStack resetColumnX() restores `table.initialState`, which useDataTable seeds from
    // the defaultX options — without that seeding the reset would land on an empty slice.
    expect(onColumnPinningChange).toHaveBeenLastCalledWith({ start: ["name"], end: [] });
  });

  it("opens from whatever trigger it is handed, and assumes nothing about it", async () => {
    render(<PanelWithTrigger />, { wrapper });

    expect(rows()).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "Columns" }));

    await waitFor(() => expect(titles()).toEqual(["Name", "Email", "Age"]));
  });

  it("omits drag handles for enableOrdering: false columns and hides meta.columnsPanel: false columns", () => {
    const columnsWithFixed: Array<ColumnDef<Person, any>> = [
      {
        accessorKey: "name",
        header: "Name",
        enableOrdering: false
      },
      { accessorKey: "email", header: "Email" },
      { accessorKey: "age", header: "Age" },
      {
        id: "actions",
        header: () => null,
        enableHiding: false,
        enableOrdering: false,
        meta: { label: "Actions", columnsPanel: false },
        cell: () => null
      }
    ];

    render(<Panel enableColumnOrdering columns={columnsWithFixed} />, { wrapper });

    expect(titles()).toEqual(["Name", "Email", "Age"]);
    expect(within(rowFor("Name")).queryByLabelText("Drag to reorder column")).toBeNull();
    expect(within(rowFor("Email")).getByLabelText("Drag to reorder column")).toBeTruthy();
    expect(within(rowFor("Age")).getByLabelText("Drag to reorder column")).toBeTruthy();
    expect(document.querySelectorAll(".ledger-columns-panel-handle")).toHaveLength(2);
  });

  it("stamps Mantine's style nonce on temporary style tags injected while dragging a column row", async () => {
    const previousDocumentGetAnimations = Object.getOwnPropertyDescriptor(document, "getAnimations");
    const previousElementGetAnimations = Object.getOwnPropertyDescriptor(Element.prototype, "getAnimations");
    Object.defineProperty(document, "getAnimations", { configurable: true, value: noAnimations });
    Object.defineProperty(Element.prototype, "getAnimations", { configurable: true, value: noAnimations });
    vi.stubGlobal("IntersectionObserver", StubIntersectionObserver);

    try {
      const nonce = "ledger-columns-panel-nonce";
      const { unmount } = render(
        <StrictMode>
          <MantineProvider getStyleNonce={() => nonce}>
            <Panel enableColumnOrdering />
          </MantineProvider>
        </StrictMode>
      );

      const existingStyles = new Set(document.head.querySelectorAll("style"));
      const firstHandle = within(rowFor("Name")).getByLabelText("Drag to reorder column");

      fireEvent.pointerDown(firstHandle, {
        button: 0,
        clientX: 10,
        clientY: 10,
        isPrimary: true,
        pointerId: 1,
        pointerType: "mouse"
      });
      fireEvent.pointerMove(document, {
        clientX: 10,
        clientY: 30,
        isPrimary: true,
        pointerId: 1,
        pointerType: "mouse"
      });

      try {
        const injected = [...document.head.querySelectorAll("style")].filter(style => !existingStyles.has(style));
        expect(injected.length).toBeGreaterThan(0);

        for (const style of injected) {
          expect(style.getAttribute("nonce")).toBe(nonce);
        }
      } finally {
        fireEvent.pointerUp(document, {
          clientX: 10,
          clientY: 30,
          isPrimary: true,
          pointerId: 1,
          pointerType: "mouse"
        });
        await waitFor(() => expect(document.head.querySelectorAll("style")).toHaveLength(existingStyles.size));
        unmount();
      }
    } finally {
      vi.unstubAllGlobals();

      if (previousDocumentGetAnimations === undefined) {
        delete (document as { getAnimations?: unknown }).getAnimations;
      } else {
        Object.defineProperty(document, "getAnimations", previousDocumentGetAnimations);
      }

      if (previousElementGetAnimations === undefined) {
        delete (Element.prototype as { getAnimations?: unknown }).getAnimations;
      } else {
        Object.defineProperty(Element.prototype, "getAnimations", previousElementGetAnimations);
      }
    }
  });
});

function PanelWithTrigger() {
  const table = useDataTable({
    data: people,
    columns,
    getRowId: person => person.id
  });

  return (
    <DataTableColumnsPanel table={table}>
      <button type="button">Columns</button>
    </DataTableColumnsPanel>
  );
}
