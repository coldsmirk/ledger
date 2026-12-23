/**
 * What is pinned in a table too narrow for all of it (docs/pinning.md#room-for-what-scrolls): which
 * columns stay at their edge, how the others scroll away, and that nothing of it is lost as it widens.
 */
import type { ReactNode } from "react";

import type { DataTableProps } from "./data-table-props";
import type { ColumnDef, DataTableHandle } from "./types";

import { MantineProvider } from "@mantine/core";
import { render } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";

import { DataTable } from "./data-table";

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

async function frames(count: number): Promise<void> {
  for (let frame = 0; frame < count; frame += 1) {
    await new Promise(resolve => {
      requestAnimationFrame(resolve);
    });
  }
}

async function scrolledTo(left: number): Promise<void> {
  viewport().scrollTo({ left });
  await frames(3);
}

function held() {
  return [...document.querySelectorAll<HTMLElement>(`[data-row-id="order-3"] [data-pinned]`)]
    .map(each => each.dataset.ledgerColumnId);
}

describe("a table too narrow for all that is pinned", () => {
  it("holds what names the row and its acts, and lets its own controls scroll away with the rest", async () => {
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
    expect(root.dataset.scrolledStart).toBe("true");
    expect(cell("number").dataset.pinnedEdge).toBe("start");
  });

  it("holds all of it again as the table widens, and says no other pinning meanwhile", async () => {
    const onColumnPinningChange = vi.fn();
    const { rerender } = render(table(PHONE, { onColumnPinningChange }), { wrapper });
    await frames(3);

    rerender(table(900, { onColumnPinningChange }));
    await expect.poll(held).toEqual(["ledger:select", "ledger:expander", "number", "acts"]);

    await scrolledTo(200);
    expect(from("start", cell("ledger:select"))).toBe(0);
    expect(onColumnPinningChange).not.toHaveBeenCalled();
  });

  it("brings a column that let go into view as it does any other", async () => {
    const handleRef = createRef<DataTableHandle<Order>>();
    render(table(PHONE, { handleRef, columnPinning: { start: ["number", "supplier", "ordered"], end: [] } }), { wrapper });
    await frames(3);

    expect(held()).toEqual(["ledger:select", "ledger:expander", "number"]);

    const covered = from("start", cell("number")) + cell("number").getBoundingClientRect().width;

    await scrolledTo(700);
    expect(from("start", cell("ordered"))).toBeLessThan(0);

    handleRef.current?.scrollToColumn("ordered");
    await frames(3);
    expect(from("start", cell("ordered"))).toBe(Math.round(covered));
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
});
