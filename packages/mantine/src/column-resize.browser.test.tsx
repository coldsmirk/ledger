/**
 * A column's edge dragged to another width (docs/sizing.md#resizing-interplay): that the line stands where the
 * edge lands, whichever edge it is, and that nothing else of the table stirs until the pointer lets go.
 */
import type { ReactNode } from "react";

import type { DataTableProps } from "./data-table-props";
import type { ColumnDef } from "./types";

import { DirectionProvider, MantineProvider } from "@mantine/core";
import { render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { guideLine, handleOf, pressEdge } from "./column-edge.testing";
import { DataTable } from "./data-table";
import { afterEachFrame, frames } from "./frames.testing";

import "@mantine/core/styles.css";
import "./styles.css";

interface Order {
  id: string;
  number: string;
}

const orders: Order[] = Array.from({ length: 12 }, (_, index) => {
  return { id: `order-${index}`, number: `PO2026${index}` };
});

function column(id: string, size: number, meta: ColumnDef<Order, any>["meta"] = {}): ColumnDef<Order, any> {
  return {
    id,
    header: id,
    footer: id,
    size,
    meta,
    accessorFn: ({ number }) => `${id} ${number}`
  };
}

const columns: Array<ColumnDef<Order, any>> = [
  column("number", 160),
  ...["supplier", "ordered", "due", "total", "state"].map(id => column(id, 150)),
  column("acts", 120)
];

function wrapper({ children }: { children: ReactNode }) {
  return <MantineProvider>{children}</MantineProvider>;
}

/**
 * A framed table with a column held at either edge and more in between than there is room for.
 */
function table(props: Partial<DataTableProps<Order>> = {}) {
  return (
    <DataTable<Order>
      enableColumnResizing
      withTableBorder
      columnGrow={false}
      columnPinning={{ start: ["number"], end: ["acts"] }}
      columns={columns}
      data={orders}
      getRowId={({ id }) => id}
      h={300}
      w={700}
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

const head = (columnId: string) => part(`.ledger-header [data-ledger-column-id="${columnId}"]`);

const cell = (columnId: string) => part(`[data-row-id="order-3"] [data-ledger-column-id="${columnId}"]`);

const isRtl = () => document.documentElement.dir === "rtl";

/**
 * Which side of the screen the edge that moves is on: the end of a column, but the start of one held at the
 * table's end.
 */
const movingSide = (columnId: string) => (head(columnId).dataset.pinned === "end") === isRtl() ? "right" : "left";

const movingEdge = (columnId: string) => Math.round(head(columnId).getBoundingClientRect()[movingSide(columnId)]);

/**
 * The edge the line says: it covers the pixel past it, where the next column's own line would be.
 */
const saidEdge = () => Math.round(guideLine()![isRtl() ? "right" : "left"]);

/**
 * How much the bar of a column's handle shows.
 */
const barOf = (columnId: string) => getComputedStyle(handleOf(head(columnId)), "::after").opacity;

const bars = () => columns.map(({ id }) => barOf(id!)).join(" ");

afterEach(() => {
  document.documentElement.dir = "ltr";
});

describe.each(["ltr", "rtl"] as const)("the edge of a column in a table read %s", dir => {
  function show(props?: Partial<DataTableProps<Order>>) {
    document.documentElement.dir = dir;
    render(<DirectionProvider initialDirection={dir}>{table(props)}</DirectionProvider>, { wrapper });

    return frames(3);
  }

  // Toward the end of the line as it is read.
  const along = dir === "ltr" ? 1 : -1;

  it.each([
    {
      what: "one that scrolls, made wider",
      columnId: "supplier",
      by: 45,
      width: 195
    },
    {
      what: "one that scrolls, made narrower",
      columnId: "supplier",
      by: -45,
      width: 105
    },
    {
      what: "one held at the start",
      columnId: "number",
      by: 45,
      width: 205
    },
    {
      what: "one held at the end, whose start is what moves",
      columnId: "acts",
      by: -45,
      width: 165
    }
  ])("lands where its line stood: $what", async ({
    columnId,
    by,
    width
  }) => {
    await show();

    const pressed = movingEdge(columnId);
    const drawn = head(columnId).offsetWidth;
    const edge = await pressEdge(head(columnId));

    await edge.carry(by * along);
    expect(saidEdge()).toBe(pressed + by * along);
    expect([head(columnId).offsetWidth, cell(columnId).offsetWidth], "while it is in hand").toEqual([drawn, drawn]);

    await edge.release();
    expect(guideLine()).toBeNull();
    expect(movingEdge(columnId)).toBe(pressed + by * along);
    expect([head(columnId).offsetWidth, cell(columnId).offsetWidth]).toEqual([width, width]);
  });

  it("stays under a pointer that stands still as the wheel scrolls the table sideways beneath it", async () => {
    await show();

    const pressed = movingEdge("supplier");
    const edge = await pressEdge(head("supplier"));

    await edge.carry(20 * along);
    await userEvent.wheel(part(".ledger-main"), { delta: { x: 60 * along } });
    await expect.poll(afterEachFrame(() => viewport().scrollLeft)).toBe(60 * along);
    await frames(2);
    expect(saidEdge()).toBe(pressed + 20 * along);

    await edge.release();
    expect(movingEdge("supplier")).toBe(pressed + 20 * along);
    expect(head("supplier").offsetWidth).toBe(230);
  });

  it("has its handle on the side that moves, clear of the filter beside it", async () => {
    const filtered = { filter: "text" } as const;

    await show({
      columns: [
        column("number", 160, filtered),
        column("supplier", 150, { ...filtered, align: "end" }),
        ...columns.slice(2, 6),
        column("acts", 120, filtered),
        column("sum", 120, { ...filtered, align: "end" })
      ],
      columnPinning: { start: ["number"], end: ["acts", "sum"] }
    });

    for (const columnId of ["number", "supplier", "acts", "sum"]) {
      const handle = handleOf(head(columnId)).getBoundingClientRect();
      const actions = head(columnId).querySelector(".ledger-header-actions")!.getBoundingClientRect();

      expect(Math.round(handle[movingSide(columnId)]), columnId).toBe(movingEdge(columnId));
      expect(actions.right <= handle.left || actions.left >= handle.right, `the filter of ${columnId}`).toBe(true);
    }
  });
});

it("is shown by a line from the top of the table to its foot", async () => {
  render(table(), { wrapper });
  await frames(3);

  const edge = await pressEdge(head("supplier"));

  await edge.carry(30);

  const frame = part(".ledger-main").getBoundingClientRect();

  expect(guideLine()).toMatchObject({
    width: 1,
    top: frame.top + 1,
    bottom: frame.bottom - 1
  });
  await edge.release();
});

it.each([
  {
    what: "the rows, where they scroll",
    h: 300,
    rowsBy: 50,
    pageBy: 0
  },
  {
    what: "the page, where the table is as tall as its rows",
    h: "auto",
    rowsBy: 0,
    pageBy: 50
  }
])("leaves the wheel to $what", async ({
  h,
  rowsBy,
  pageBy
}) => {
  render(<div data-page style={{ height: 350, overflow: "auto" }}>{table({ h })}</div>, { wrapper });
  await frames(3);

  const page = part("[data-page]");
  const edge = await pressEdge(head("supplier"));

  await edge.carry(30);
  await userEvent.wheel(page, { delta: { y: 50 } });
  await expect.poll(afterEachFrame(() => [viewport().scrollTop, page.scrollTop])).toEqual([rowsBy, pageBy]);
  await edge.release();
});

it("shows a bar at the edges of the head under the pointer, and at none of the rest", async () => {
  render(table(), { wrapper });
  await frames(3);

  await userEvent.hover(cell("due"));
  await expect.poll(afterEachFrame(bars)).toBe("0 0 0 0 0 0 0");

  await userEvent.hover(head("supplier"));
  await expect.poll(afterEachFrame(bars)).toBe("1 1 0 0 0 0 0");

  // Held at the end, a column is dragged by its start, which is the end of the one before it.
  viewport().scrollTo({ left: 1000 });
  await frames(3);
  await userEvent.hover(head("state"));
  await expect.poll(afterEachFrame(bars)).toBe("0 0 0 0 1 1 1");
});

it("keeps a pointer to itself while it is dragged by one: what that crosses is not hovered", async () => {
  render(table(), { wrapper });
  await frames(3);

  const handle = handleOf(head("supplier"));
  const crossed: EventTarget[] = [];

  const cross = ({ target }: Event) => {
    crossed.push(target!);
  };

  const listening = new AbortController();

  addEventListener("pointerdown", () => addEventListener("pointerover", cross, { capture: true, signal: listening.signal }), { capture: true, once: true });
  addEventListener("pointerup", () => listening.abort(), { capture: true, once: true });

  const landing = cell("ordered").getBoundingClientRect().left + 40;

  await userEvent.dragAndDrop(handle, cell("ordered"), { targetPosition: { x: 40, y: 10 } });
  await frames(3);

  expect(crossed.filter(target => target !== handle)).toEqual([]);
  // Taken by the middle of its handle, the edge is that much past the pointer.
  expect(movingEdge("supplier")).toBe(Math.round(landing) + 4);
});
