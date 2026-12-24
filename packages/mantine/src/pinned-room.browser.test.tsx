/**
 * What is pinned in a table too narrow for all of it (docs/pinning.md#room-for-what-scrolls): which
 * columns stay at their edge, how the others scroll away, and that nothing of it is lost as it widens.
 */
import type { ReactNode } from "react";

import type { DataTableProps } from "./data-table-props";
import type { ColumnDef, DataTableHandle } from "./types";

import { DirectionProvider, MantineProvider } from "@mantine/core";
import { act, render } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";

import { DataTable } from "./data-table";
import { afterEachFrame, frames } from "./frames.testing";
import { defaultLabels } from "./labels";
import { useDataTable } from "./use-data-table";

import "@mantine/core/styles.css";
import "./styles.css";

interface Order {
  id: string;
  number: string;
}

const orders: Order[] = Array.from({ length: 12 }, (_, index) => {
  return { id: `order-${index}`, number: `PO2026${index}` };
});

const getRowId = ({ id }: Order) => id;

function column(id: string, size: number): ColumnDef<Order, any> {
  return {
    id,
    header: id,
    size,
    enableResizing: false,
    accessorFn: ({ number }) => `${id} ${number}`
  };
}

const columns: Array<ColumnDef<Order, any>> = [
  column("number", 160),
  ...["supplier", "ordered", "due", "total", "state"].map(id => column(id, 150)),
  column("acts", 56)
];

/**
 * A phone's list: 366 px for the checkbox, the chevron, the order's number, five columns and its acts.
 */
const PHONE = 366;

function wrapper({ children }: { children: ReactNode }) {
  return <MantineProvider>{children}</MantineProvider>;
}

function table(width: number, props: Partial<DataTableProps<Order>> = {}) {
  return (
    <DataTable<Order>
      enableRowSelection
      columnGrow={false}
      columnPinning={{ start: ["number"], end: ["acts"] }}
      columns={columns}
      data={orders}
      getRowId={getRowId}
      h={300}
      renderDetailPanel={() => null}
      w={width}
      {...props as object}
    />
  );
}

function part(selector: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(selector);

  if (found === null) {
    throw new Error(`Nothing is drawn for ${selector}.`);
  }

  return found;
}

const viewport = () => part(".ledger-scroller [data-scrollarea-viewport]");

const cell = (columnId: string) => part(`[data-row-id="order-3"] [data-ledger-column-id="${columnId}"]`);

const head = (columnId: string) => part(`.ledger-header [data-ledger-column-id="${columnId}"]`);

/**
 * How far the start of a cell stands from the table's, and its end from the table's end.
 */
function from(edge: "start" | "end", element: HTMLElement): number {
  const box = element.getBoundingClientRect();
  const room = viewport().getBoundingClientRect();

  return Math.round(edge === "start" ? box.left - room.left : room.right - box.right);
}

/**
 * A table and the columns panel beside it, which share the instance alone.
 */
function TableAndPanel({ width }: { width: number }) {
  const instance = useDataTable<Order>({
    columns,
    data: orders,
    getRowId,
    defaultColumnPinning: { start: ["number", "supplier"], end: ["acts"] }
  });

  return (
    <>
      <DataTable.ColumnsPanel table={instance} />
      <DataTable columnGrow={false} h={300} table={instance} w={width} />
    </>
  );
}

/**
 * What each pinned zone of the panel says of the columns there is no room to hold.
 */
function saidReleased(): string[] {
  return [...document.querySelectorAll(".ledger-columns-panel [role=status]")].map(note => note.textContent).filter(Boolean);
}

async function scrolledTo(left: number): Promise<void> {
  viewport().scrollTo({ left });
  await frames(3);
}

/**
 * The end of a column's edge, as far from the table's start as a pointer on it is.
 */
function edgeOf(columnId: string): number {
  return Math.round(head(columnId).getBoundingClientRect().right - viewport().getBoundingClientRect().left);
}

function widthsOf(...columnIds: string[]): number[] {
  return columnIds.map(id => head(id).offsetWidth);
}

/**
 * Lets `event` happen at `target`, and all that follows from it be drawn: left to itself, React draws what a
 * listener on the window sets when it has the time.
 */
async function happen(target: EventTarget, event: Event): Promise<void> {
  act(() => {
    target.dispatchEvent(event);
  });
  await frames(3);
}

/**
 * A column's edge in hand: what carries it sideways, and what lets it go.
 */
interface HeldEdge {
  carry: (by: number) => Promise<void>;
  release: () => Promise<void>;
}

async function pressEdge(columnId: string): Promise<HeldEdge> {
  const handle = head(columnId).querySelector<HTMLElement>("[data-ledger-resizer]")!;
  const box = handle.getBoundingClientRect();
  let clientX = box.left + box.width / 2;

  const send = (target: EventTarget, type: string) => happen(target, new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    clientX,
    clientY: box.top + 4,
    isPrimary: true,
    pointerId: 1
  }));

  await send(handle, "pointerdown");

  return {
    carry: async by => {
      clientX += by;
      await send(globalThis, "pointermove");
    },
    release: () => send(globalThis, "pointerup")
  };
}

function held() {
  return [...document.querySelectorAll<HTMLElement>(`[data-row-id="order-3"] [data-pinned]`)]
    .map(each => each.dataset.ledgerColumnId);
}

describe("a table too narrow for all that is pinned", () => {
  it("holds what names the row and its acts, and releases its own controls to scroll with the rest", async () => {
    render(table(PHONE), { wrapper });
    await frames(3);

    const start = from("start", cell("number"));

    expect(held()).toEqual(["number", "acts"]);
    expect(start).toBeGreaterThan(60);

    await scrolledTo(300);

    for (const drawn of [cell("number"), head("number")]) {
      expect(from("start", drawn)).toBe(0);
    }

    for (const drawn of [cell("acts"), head("acts")]) {
      expect(from("end", drawn)).toBe(0);
    }

    expect(from("start", cell("ledger:select"))).toBeLessThan(-200);
  });

  it("shades the edge of what is held once it has come to it", async () => {
    render(table(PHONE), { wrapper });
    await frames(3);

    const root = part(".ledger-root");
    const start = from("start", cell("number"));

    await scrolledTo(start - 20);
    expect(root.dataset.scrolledStart).toBeUndefined();

    await scrolledTo(start + 20);
    await expect.poll(afterEachFrame(() => root.dataset.scrolledStart)).toBe("true");
    expect(cell("number").dataset.pinnedEdge).toBe("start");
  });

  it("holds all of it again as the table widens, and says no other pinning meanwhile", async () => {
    const onColumnPinningChange = vi.fn();
    const { rerender } = render(table(PHONE, { onColumnPinningChange }), { wrapper });
    await frames(3);

    rerender(table(900, { onColumnPinningChange }));
    await expect.poll(afterEachFrame(held)).toEqual(["ledger:select", "ledger:expander", "number", "acts"]);

    await scrolledTo(200);
    expect(from("start", cell("ledger:select"))).toBe(0);
    expect(onColumnPinningChange).not.toHaveBeenCalled();
  });

  it("brings a released column into view as it does any other", async () => {
    const handleRef = createRef<DataTableHandle<Order>>();
    render(
      table(PHONE, {
        handleRef,
        columnPinning: { start: ["number", "supplier", "ordered"], end: [] },
        enableRowSelection: false,
        renderDetailPanel: undefined
      }),
      { wrapper }
    );
    await frames(3);

    expect(held()).toEqual(["number"]);

    await scrolledTo(700);
    expect(from("start", cell("ordered"))).toBeLessThan(0);

    handleRef.current?.scrollToColumn("ordered");
    await frames(3);
    expect(from("start", cell("ordered"))).toBe(Math.round(cell("number").getBoundingClientRect().width));
  });

  it("holds a column that leaves narrow ones room to be seen whole", async () => {
    const days = Array.from({ length: 40 }, (_, index) => column(`d${index}`, 60));

    render(
      table(300, {
        columns: [column("number", 200), ...days],
        columnPinning: { start: ["number"], end: [] },
        enableRowSelection: false,
        renderDetailPanel: undefined
      }),
      { wrapper }
    );
    await frames(3);

    expect(held()).toEqual(["number"]);
  });

  it("leaves what scrolls as much as the host asks", async () => {
    const notes = [column("number", 160), column("note", 300), column("acts", 56)];
    const { rerender } = render(table(PHONE, { columns: notes, scrollingMinWidth: 200 }), { wrapper });
    await expect.poll(afterEachFrame(held)).toEqual(["number"]);

    rerender(table(PHONE, { columns: notes, scrollingMinWidth: 0 }));
    await expect.poll(afterEachFrame(held)).toEqual(["ledger:select", "ledger:expander", "number", "acts"]);
  });

  it("tells the host which columns are released, and that none is any more", async () => {
    const onReleasedColumnsChange = vi.fn();
    const pinned = { columnPinning: { start: ["number", "supplier"], end: ["acts"] }, onReleasedColumnsChange };
    const { rerender } = render(table(PHONE, pinned), { wrapper });
    await frames(3);

    expect(onReleasedColumnsChange.mock.calls).toEqual([[["supplier"]]]);

    rerender(table(900, pinned));
    await expect.poll(afterEachFrame(() => onReleasedColumnsChange.mock.calls)).toEqual([[["supplier"]], [[]]]);
  });

  it("leaves the host with none as it leaves the page, whatever width it comes back at", async () => {
    const onReleasedColumnsChange = vi.fn();
    const pinned = { columnPinning: { start: ["number", "supplier"], end: ["acts"] }, onReleasedColumnsChange };
    const { rerender } = render(table(PHONE, pinned), { wrapper });
    await frames(3);

    rerender(null);
    expect(onReleasedColumnsChange.mock.calls).toEqual([[["supplier"]], [[]]]);

    rerender(table(900, pinned));
    await expect.poll(afterEachFrame(held)).toEqual(["ledger:select", "ledger:expander", "number", "supplier", "acts"]);
    expect(onReleasedColumnsChange).toHaveBeenCalledTimes(2);
  });

  it("says in the columns panel which of them there is no room for", async () => {
    const { rerender } = render(<TableAndPanel width={PHONE} />, { wrapper });
    await expect.poll(afterEachFrame(saidReleased)).toEqual([defaultLabels.releasedColumns(["supplier"])]);

    rerender(<TableAndPanel width={900} />);
    await expect.poll(afterEachFrame(saidReleased)).toEqual([]);
  });

  it("draws the columns in view where only those are drawn", async () => {
    const many = [column("number", 160), ...Array.from({ length: 40 }, (_, index) => column(`c${index}`, 150)), column("acts", 56)];

    render(table(PHONE, { columns: many, virtualizedColumns: { overscan: 0 } }), { wrapper });
    await frames(3);

    for (const left of [0, 90, 400, 2950]) {
      await scrolledTo(left);
      await frames(4);

      const room = viewport().getBoundingClientRect();
      const y = cell("number").getBoundingClientRect().top + 8;
      const under = document.elementFromPoint(room.right - 56 - 12, y)?.closest<HTMLElement>("[data-ledger-column-id]");

      expect(under?.dataset.ledgerColumnId, `scrolled to ${left}`).toMatch(/^(?:number|c\d+)$/);
    }
  });
});

describe("the edge of a held column", () => {
  const resizable = [
    { ...column("number", 200), enableResizing: true },
    ...["supplier", "ordered", "due", "total", "state"].map(id => column(id, 150))
  ];
  const wide = {
    columns: resizable,
    columnPinning: { start: ["number"], end: [] },
    enableColumnResizing: true,
    enableRowSelection: false,
    renderDetailPanel: undefined
  };

  it("goes where the pointer does, as far as what scrolls keeps its room, and stays in hand past it", async () => {
    render(table(600, wide), { wrapper });
    await scrolledTo(300);

    const edge = await pressEdge("number");

    await edge.carry(270);
    expect(edgeOf("number")).toBe(470);

    await edge.carry(60);
    expect(edgeOf("number")).toBe(480);
    expect(from("start", head("number"))).toBe(0);

    await edge.carry(-70);
    expect(edgeOf("number")).toBe(460);

    await edge.release();
    expect(from("start", cell("number"))).toBe(0);
    expect(held()).toEqual(["number"]);
  });

  it("brings back what its room was taken from once it is let go of, never while it is dragged", async () => {
    render(table(PHONE, {
      ...wide,
      enableRowSelection: true,
      renderDetailPanel: () => null
    }), { wrapper });
    await scrolledTo(300);
    expect(held()).toEqual(["number"]);

    const edge = await pressEdge("number");

    await edge.carry(-100);
    expect(held()).toEqual(["number"]);
    expect(edgeOf("number")).toBe(100);

    await edge.release();
    expect(held()).toEqual(["ledger:select", "ledger:expander", "number"]);
  });

  it("is fitted no further than that by a double click", async () => {
    const long = [{ ...resizable[0]!, accessorFn: () => "a name far longer than its column ".repeat(8) }, ...resizable.slice(1)];

    render(table(600, { ...wide, columns: long as Array<ColumnDef<Order, any>> }), { wrapper });
    await frames(3);

    await happen(head("number").querySelector("[data-ledger-resizer]")!, new MouseEvent("dblclick", { bubbles: true }));
    expect(edgeOf("number")).toBe(480);
    expect(held()).toEqual(["number"]);
  });

  describe("beside a held column that takes the room to spare", () => {
    const beside = {
      ...wide,
      columns: [
        { ...resizable[0]!, accessorFn: () => "a name far longer than its column ".repeat(8) },
        { ...column("supplier", 100), meta: { grow: true } },
        column("due", 150)
      ] as Array<ColumnDef<Order, any>>,
      columnPinning: { start: ["number", "supplier"], end: [] }
    };

    it("takes all that one gives back, in one drag", async () => {
      render(table(600, beside), { wrapper });
      await frames(3);
      expect(edgeOf("supplier")).toBe(450);

      const edge = await pressEdge("number");

      await edge.carry(100);
      expect(edgeOf("number")).toBe(300);

      await edge.carry(200);
      expect(edgeOf("number")).toBe(380);

      await edge.release();
      expect(held()).toEqual(["number", "supplier"]);
    });

    it("and in one double click", async () => {
      render(table(600, beside), { wrapper });
      await frames(3);

      await happen(head("number").querySelector("[data-ledger-resizer]")!, new MouseEvent("dblclick", { bubbles: true }));
      expect(edgeOf("number")).toBe(380);
      expect(held()).toEqual(["number", "supplier"]);
    });
  });

  describe("given a width there is no room for", () => {
    const given = { ...wide, defaultColumnSizing: { number: 372 } };

    it("is drawn as far as there is, and where it was asked for once the table widens", async () => {
      const tell = vi.fn();
      const { rerender } = render(table(390, { ...given, onReleasedColumnsChange: tell }), { wrapper });
      await scrolledTo(300);

      expect(held()).toEqual(["number"]);
      expect(from("start", cell("number"))).toBe(0);
      expect(edgeOf("number")).toBe(270);

      rerender(table(900, { ...given, onReleasedColumnsChange: tell }));
      await frames(3);
      expect(edgeOf("number")).toBe(372);
      expect(tell, "no column left its edge").not.toHaveBeenCalled();
    });

    it("leaves every other its place first", async () => {
      render(table(390, {
        ...given,
        columnPinning: { start: ["number"], end: ["state"] },
        columns: [...resizable.slice(0, 5), column("state", 56)]
      }), { wrapper });
      await frames(3);

      expect(held()).toEqual(["number", "state"]);
      expect(edgeOf("number")).toBe(214);
    });

    it("stands where it is drawn as it is pressed, goes on from there, and back there by Escape", async () => {
      render(table(390, given), { wrapper });
      await frames(3);

      const edge = await pressEdge("number");

      await edge.carry(0);
      expect(edgeOf("number")).toBe(270);

      await edge.carry(-40);
      expect(edgeOf("number")).toBe(230);

      await happen(globalThis, new KeyboardEvent("keydown", { key: "Escape" }));
      expect(edgeOf("number")).toBe(270);
      expect(held()).toEqual(["number"]);
    });

    it("keeps it where its edge is pressed and let go of, or carried where there is no room", async () => {
      const { rerender } = render(table(390, given), { wrapper });
      await frames(3);

      const edge = await pressEdge("number");

      await edge.carry(0);
      await edge.carry(30);
      await edge.release();
      expect(edgeOf("number")).toBe(270);

      rerender(table(900, given));
      await frames(3);
      expect(edgeOf("number")).toBe(372);
    });

    it.each<{
      what: string;
      pinned: { start: string[]; end: string[] };
      widths: Record<string, number>;
      narrowed: string;
    }>([
      {
        what: "the one after it",
        pinned: { start: ["number", "code"], end: [] },
        widths: { number: 372 },
        narrowed: "code"
      },
      {
        what: "the one before it",
        pinned: { start: ["code", "number"], end: [] },
        widths: { code: 140, number: 372 },
        narrowed: "code"
      },
      {
        what: "one pinned at its side of the end",
        pinned: { start: [], end: ["code", "number"] },
        widths: { number: 372 },
        narrowed: "code"
      },
      {
        what: "one at the other edge",
        pinned: { start: ["number"], end: ["code"] },
        widths: { number: 372 },
        narrowed: "code"
      }
    ])("leaves to what scrolls the room $what gives back, until there is another", async ({
      pinned,
      widths,
      narrowed
    }) => {
      const two = {
        ...wide,
        columnPinning: pinned,
        columns: [resizable[0]!, { ...column("code", 100), enableResizing: true }, ...resizable.slice(1)],
        defaultColumnSizing: widths
      };
      const { rerender } = render(table(500, two), { wrapper });
      await frames(3);

      const [number, code] = widthsOf("number", "code");
      const edge = await pressEdge(narrowed);

      await edge.carry(-30);
      expect(widthsOf("number", "code")).toEqual([number, code! - 30]);

      await edge.release();
      expect(widthsOf("number", "code"), "once the pointer let go").toEqual([number, code! - 30]);

      rerender(table(510, two));
      await frames(3);
      expect(widthsOf("number", "code"), "in a wider table").toEqual([number! + 40, code! - 30]);
    });

    it.each<{ what: string; comeBack: (edge: HeldEdge) => Promise<void> }>([
      { what: "brought back by hand", comeBack: edge => edge.carry(50) },
      {
        what: "given up by Escape",
        comeBack: () => happen(globalThis, new KeyboardEvent("keydown", { key: "Escape" }))
      },
      {
        what: "taken by the browser",
        comeBack: () => happen(globalThis, new PointerEvent("pointercancel", { pointerId: 1 }))
      }
    ])("stands where it stood as its edge was pressed once the drag is $what", async ({ comeBack }) => {
      render(table(500, {
        ...given,
        columnPinning: { start: ["number", "code"], end: [] },
        columns: [resizable[0]!, { ...column("code", 100), enableResizing: true }, ...resizable.slice(1)]
      }), { wrapper });
      await frames(3);

      const other = await pressEdge("code");

      await other.carry(-40);
      await other.release();

      const pressed = widthsOf("number", "code");
      const edge = await pressEdge("number");

      await edge.carry(-50);
      expect(widthsOf("number", "code")).toEqual([pressed[0]! - 50, pressed[1]]);

      await comeBack(edge);
      expect(widthsOf("number", "code"), "in hand or given up").toEqual(pressed);

      await edge.release();
      expect(widthsOf("number", "code"), "let go of").toEqual(pressed);
    });

    it("scrolls by at that width where there is not even room for its own", async () => {
      render(table(300, given), { wrapper });
      await scrolledTo(100);

      expect(held()).toEqual([]);
      expect(edgeOf("number")).toBe(272);
    });
  });
});

describe("a table read from right to left", () => {
  it("holds its columns at the other edges", async () => {
    document.documentElement.dir = "rtl";

    try {
      render(<DirectionProvider initialDirection="rtl">{table(PHONE)}</DirectionProvider>, { wrapper });
      await scrolledTo(-300);

      expect(held()).toEqual(["number", "acts"]);
      expect(from("end", cell("number"))).toBe(0);
      expect(from("start", cell("acts"))).toBe(0);
    } finally {
      document.documentElement.dir = "ltr";
    }
  });
});

describe("a header over several columns", () => {
  const grouped: Array<ColumnDef<Order, any>> = [
    {
      id: "order",
      header: "Order",
      columns: [column("number", 160), column("supplier", 150)]
    },
    {
      id: "dates",
      header: "Dates",
      columns: [column("ordered", 150), column("due", 150)]
    },
    column("total", 150),
    column("state", 150)
  ];

  it("stays over the pinned columns it stands over as the rest scrolls", async () => {
    render(
      table(500, {
        columns: grouped,
        columnPinning: { start: ["number", "supplier"], end: [] },
        enableRowSelection: false,
        renderDetailPanel: undefined
      }),
      { wrapper }
    );
    await frames(3);
    await scrolledTo(120);

    expect(from("start", head("order"))).toBe(0);
    expect(from("start", cell("number"))).toBe(0);
    expect(Math.round(head("order").getBoundingClientRect().width)).toBe(310);
  });

  it("is parted where only some of them are held, so that each stands under its own", async () => {
    render(
      table(PHONE, {
        columns: grouped,
        columnPinning: { start: ["number", "supplier"], end: [] },
        enableRowSelection: false,
        renderDetailPanel: undefined
      }),
      { wrapper }
    );
    await frames(3);

    expect(held()).toEqual(["number"]);
    await scrolledTo(300);

    const over = (columnId: string) => {
      const box = head(columnId).getBoundingClientRect();
      const group = head("order").closest("tr")!.getBoundingClientRect();

      return document.elementFromPoint(box.left + box.width / 2, group.top + group.height / 2)?.textContent;
    };

    expect(over("number")).toBe("Order");
    expect(over("due")).toBe("Dates");
    expect(Math.round(head("order").getBoundingClientRect().width)).toBe(160);
  });
});
