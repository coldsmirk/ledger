import type { ColumnDef, DataTableRowReorder } from "./types";

import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { describe, expect, it, vi } from "vitest";

import { DataTable } from "./data-table";
import { pointerDropEdge } from "./row-reorder";

interface Item {
  id: string;
  name: string;
  stock: number;
}

const items: Item[] = [
  {
    id: "1",
    name: "Wireless Mouse",
    stock: 10
  },
  {
    id: "2",
    name: "Projector",
    stock: 20
  },
  {
    id: "3",
    name: "Webcam",
    stock: 30
  }
];

const getRowId = (item: Item) => item.id;

const columns: Array<ColumnDef<Item, any>> = [
  { accessorKey: "name", header: "Name" },
  { accessorKey: "stock", header: "Stock" }
];

function view(options: {
  onRowReorder?: (reorder: DataTableRowReorder<Item>) => void;
  enableRowOrdering?: boolean;
  enableRowPinning?: boolean;
  defaultRowPinning?: { top: string[]; bottom: string[] };
  defaultSorting?: Array<{ id: string; desc: boolean }>;
  getSubRows?: (item: Item) => Item[] | undefined;
  enableActiveRow?: boolean;
  defaultActiveRowId?: string;
  onActiveRowIdChange?: (id: string | null) => void;
}) {
  return (
    <StrictMode>
      <MantineProvider>
        <DataTable
          columns={columns}
          data={items}
          getRowId={getRowId}
          {...options}
          enableRowOrdering={options.enableRowOrdering ?? true}
        />
      </MantineProvider>
    </StrictMode>
  );
}

const handles = () => screen.queryAllByLabelText("Drag to reorder row") as HTMLButtonElement[];
const handle = (index: number) => handles()[index] as HTMLButtonElement;
const announcer = () => document.querySelector("[role=\"status\"]") as HTMLElement;
const rowOf = (element: HTMLElement) => element.closest("tr") as HTMLTableRowElement;

Element.prototype.scrollIntoView ??= () => undefined;

describe("row ordering gate", () => {
  it("injects one handle per row when the switch and the handler are both present", () => {
    render(view({ onRowReorder: vi.fn() }));

    expect(handles()).toHaveLength(3);
  });

  it("injects nothing without the handler — there is nowhere for a move to land", () => {
    render(view({}));

    expect(handles()).toHaveLength(0);
  });

  it("injects nothing while the switch is off", () => {
    render(view({ enableRowOrdering: false, onRowReorder: vi.fn() }));

    expect(handles()).toHaveLength(0);
  });

  it("injects nothing for tree data", () => {
    render(view({ getSubRows: () => undefined, onRowReorder: vi.fn() }));

    expect(handles()).toHaveLength(0);
  });

  it("gives pinned rows no handle — their order is pinning state, not data order", () => {
    render(view({
      defaultRowPinning: { bottom: ["3"], top: ["1"] },
      enableRowPinning: true,
      onRowReorder: vi.fn()
    }));

    expect(handles()).toHaveLength(1);
  });

  it("keeps every handle while enableRowPinning is off, whatever rowPinning holds", () => {
    render(view({ defaultRowPinning: { bottom: [], top: ["1"] }, onRowReorder: vi.fn() }));

    expect(handles()).toHaveLength(3);
  });

  it("disables the handles while sorting controls the visible order", () => {
    const onRowReorder = vi.fn();
    render(view({ defaultSorting: [{ desc: false, id: "name" }], onRowReorder }));

    const first = handle(0);
    expect(first.getAttribute("aria-disabled")).toBe("true");

    fireEvent.keyDown(first, { key: " " });
    expect(first.hasAttribute("aria-pressed")).toBe(false);
    fireEvent.keyDown(first, { key: " " });
    expect(onRowReorder).not.toHaveBeenCalled();
  });
});

describe("keyboard reordering", () => {
  it("lifts, steps, announces, and commits arrayMove indexes", () => {
    const onRowReorder = vi.fn();
    render(view({ onRowReorder }));

    const first = handle(0);
    fireEvent.keyDown(first, { key: " " });

    expect(first.getAttribute("aria-pressed")).toBe("true");
    expect(announcer().textContent).toContain("Wireless Mouse lifted");

    fireEvent.keyDown(first, { key: "ArrowDown" });

    // From rest the first step skips the no-op position: the row would land at index 1, shown
    // as "after Projector".
    expect(rowOf(handle(1)).dataset.dropSide).toBe("after");
    expect(announcer().textContent).toBe("After Projector");

    fireEvent.keyDown(first, { key: " " });

    expect(onRowReorder).toHaveBeenCalledTimes(1);
    const reorder = onRowReorder.mock.calls[0]![0] as DataTableRowReorder<Item>;
    expect(reorder.fromIndex).toBe(0);
    expect(reorder.toIndex).toBe(1);
    expect(reorder.row.id).toBe("1");
    expect(first.hasAttribute("aria-pressed")).toBe(false);
    expect(announcer().textContent).toBe("Wireless Mouse dropped");
  });

  it("jumps to the edges with Home and End", () => {
    const onRowReorder = vi.fn();
    render(view({ onRowReorder }));

    const middle = handle(1);
    fireEvent.keyDown(middle, { key: " " });
    fireEvent.keyDown(middle, { key: "End" });

    expect(rowOf(handle(2)).dataset.dropSide).toBe("after");
    expect(announcer().textContent).toBe("After Webcam");

    fireEvent.keyDown(middle, { key: "Home" });

    expect(rowOf(handle(0)).dataset.dropSide).toBe("before");
    expect(announcer().textContent).toBe("Before Wireless Mouse");

    fireEvent.keyDown(middle, { key: " " });

    const reorder = onRowReorder.mock.calls[0]![0] as DataTableRowReorder<Item>;
    expect(reorder.fromIndex).toBe(1);
    expect(reorder.toIndex).toBe(0);
  });

  it("stepping into the wall from the first row shows no target", () => {
    const onRowReorder = vi.fn();
    render(view({ onRowReorder }));

    const first = handle(0);
    fireEvent.keyDown(first, { key: " " });
    fireEvent.keyDown(first, { key: "ArrowUp" });

    expect(document.querySelector("[data-drop-side]")).toBeNull();

    // Dropping without a target is a drop back in place — announced, never committed.
    fireEvent.keyDown(first, { key: " " });
    expect(onRowReorder).not.toHaveBeenCalled();
    expect(announcer().textContent).toBe("Wireless Mouse dropped");
  });

  it("Escape cancels the lift without committing", () => {
    const onRowReorder = vi.fn();
    render(view({ onRowReorder }));

    const first = handle(0);
    fireEvent.keyDown(first, { key: " " });
    fireEvent.keyDown(first, { key: "ArrowDown" });
    fireEvent.keyDown(first, { key: "Escape" });

    expect(onRowReorder).not.toHaveBeenCalled();
    expect(document.querySelector("[data-drop-side]")).toBeNull();
    expect(first.hasAttribute("aria-pressed")).toBe(false);
    expect(announcer().textContent).toBe("Reorder canceled");
  });

  it("focus leaving the handle abandons the lift", () => {
    const onRowReorder = vi.fn();
    render(view({ onRowReorder }));

    const first = handle(0);
    fireEvent.keyDown(first, { key: " " });
    fireEvent.blur(first);

    expect(onRowReorder).not.toHaveBeenCalled();
    expect(first.hasAttribute("aria-pressed")).toBe(false);
    expect(announcer().textContent).toBe("Reorder canceled");
  });

  it("the lifted row dims in place through data-dragging", () => {
    render(view({ onRowReorder: vi.fn() }));

    const first = handle(0);
    fireEvent.keyDown(first, { key: " " });

    expect(Object.hasOwn(rowOf(first).dataset, "dragging")).toBe(true);

    fireEvent.keyDown(first, { key: "Escape" });

    expect(Object.hasOwn(rowOf(first).dataset, "dragging")).toBe(false);
  });

  it("uses getRowLabel for reorder announcements", () => {
    const onRowReorder = vi.fn();
    render(
      <StrictMode>
        <MantineProvider>
          <DataTable
            enableRowOrdering
            columns={columns}
            data={items}
            getRowId={getRowId}
            getRowLabel={row => `Line ${row.index + 1}`}
            onRowReorder={onRowReorder}
          />
        </MantineProvider>
      </StrictMode>
    );

    const first = handle(0);
    fireEvent.keyDown(first, { key: " " });
    expect(announcer().textContent).toContain("Line 1 lifted");

    fireEvent.keyDown(first, { key: "ArrowDown" });
    expect(announcer().textContent).toBe("After Line 2");

    fireEvent.keyDown(first, { key: " " });
    expect(announcer().textContent).toBe("Line 1 dropped");
  });

  it("never speaks [object Object] or row.id when the leading cell is an object or empty", () => {
    interface ReferenceRow {
      key: string;
      item: { id: string; title: string } | null;
    }

    const referenceRows: ReferenceRow[] = [
      { key: "opaque-row-key-a", item: { id: "rec-1", title: "Bolt" } },
      { key: "opaque-row-key-b", item: null }
    ];
    const referenceColumns: Array<ColumnDef<ReferenceRow, any>> = [
      {
        accessorKey: "item",
        header: "Item",
        cell: ({ getValue }) => (getValue() as { title: string } | null)?.title ?? "—"
      }
    ];

    render(
      <StrictMode>
        <MantineProvider>
          <DataTable
            enableRowOrdering
            columns={referenceColumns}
            data={referenceRows}
            getRowId={row => row.key}
            onRowReorder={vi.fn()}
          />
        </MantineProvider>
      </StrictMode>
    );

    const first = handle(0);
    fireEvent.keyDown(first, { key: " " });
    expect(announcer().textContent).toContain("Row 1 lifted");
    expect(announcer().textContent).not.toContain("[object Object]");
    expect(announcer().textContent).not.toContain("opaque-row-key");

    fireEvent.keyDown(first, { key: "ArrowDown" });
    expect(announcer().textContent).toBe("After Row 2");

    fireEvent.keyDown(first, { key: " " });
    expect(announcer().textContent).toBe("Row 1 dropped");
  });
});

describe("the handles' place in the tab sequence", () => {
  it("puts every handle in the tab sequence where there is no current row: nothing else reaches it", () => {
    render(view({ onRowReorder: vi.fn() }));

    expect(handles().map(button => button.tabIndex)).toEqual([0, 0, 0]);
  });

  it("puts the current row's handle alone in the tab sequence, the body being the table's one stop", () => {
    render(view({
      onRowReorder: vi.fn(),
      enableActiveRow: true,
      defaultActiveRowId: "2"
    }));

    expect(handles().map(button => button.tabIndex)).toEqual([-1, 0, -1]);
  });

  it("puts no handle in the tab sequence before a row is current", () => {
    render(view({ onRowReorder: vi.fn(), enableActiveRow: true }));

    expect(handles().map(button => button.tabIndex)).toEqual([-1, -1, -1]);
  });

  it("makes a handle's row current as the handle takes the focus, and moves the stop with it", () => {
    const onActiveRowIdChange = vi.fn();
    render(view({
      onRowReorder: vi.fn(),
      enableActiveRow: true,
      defaultActiveRowId: "1",
      onActiveRowIdChange
    }));

    fireEvent.focus(handle(2));

    expect(onActiveRowIdChange).toHaveBeenLastCalledWith("3");
    expect(handles().map(button => button.tabIndex)).toEqual([-1, -1, 0]);
  });
});

function band(top: number, bottom: number) {
  return { bottom, top };
}

const measure = (row: { top: number; bottom: number }) => row;

describe("pointerDropEdge", () => {
  const rows = [band(0, 40), band(40, 80), band(80, 120)];

  it("splits a row at its midline", () => {
    expect(pointerDropEdge(rows, measure, 10)).toEqual({ row: rows[0], side: "before" });
    expect(pointerDropEdge(rows, measure, 30)).toEqual({ row: rows[0], side: "after" });
  });

  it("reads above every row as before the first and below every row as after the last", () => {
    expect(pointerDropEdge(rows, measure, -5)).toEqual({ row: rows[0], side: "before" });
    expect(pointerDropEdge(rows, measure, 500)).toEqual({ row: rows[2], side: "after" });
  });

  it("gives the gap between two rows to the row above", () => {
    const gapped = [band(0, 40), band(60, 100)];

    expect(pointerDropEdge(gapped, measure, 50)).toEqual({ row: gapped[0], side: "after" });
  });

  it("never lands on a zero-height row", () => {
    const collapsed = [band(0, 40), band(40, 40), band(40, 80)];

    expect(pointerDropEdge(collapsed, measure, 41)).toEqual({ row: collapsed[2], side: "before" });
    expect(pointerDropEdge([band(0, 0)], measure, 10)).toBeNull();
  });
});

describe("style nonce forwarding", () => {
  it("stamps Mantine's style nonce on temporary style tags injected during pointer row drags", () => {
    const nonce = "ledger-row-drag-nonce";
    render(
      <StrictMode>
        <MantineProvider getStyleNonce={() => nonce}>
          <DataTable
            enableRowOrdering
            columns={columns}
            data={items}
            getRowId={getRowId}
            onRowReorder={vi.fn()}
          />
        </MantineProvider>
      </StrictMode>
    );

    const existingStyles = new Set(document.head.querySelectorAll("style"));
    const first = handle(0);

    fireEvent.pointerDown(first, {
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
    }
  });
});
