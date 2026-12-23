/**
 * The room the sideways bar has beneath the last row (docs/sizing.md#room-for-the-sideways-bar), and how
 * far a table scrolls sideways.
 */
import type { ReactNode } from "react";

import type { DataTableProps } from "./data-table-props";
import type { ColumnDef, DataTableHandle } from "./types";

import { MantineProvider } from "@mantine/core";
import { render } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { DataTable } from "./data-table";

import "@mantine/core/styles.css";
import "./styles.css";

interface Order {
  id: string;
  number: string;
}

const orders: Order[] = Array.from({ length: 40 }, (_, index) => {
  return { id: `order-${index}`, number: `PO2026${index}` };
});

function column(id: string, size: number): ColumnDef<Order, any> {
  return {
    id,
    header: id,
    size,
    accessorFn: ({ number }) => `${id} ${number}`
  };
}

const COLUMNS = ["number", "supplier", "ordered", "due"].map(id => column(id, 150));

/**
 * Mantine's own scrollbar, 12 px, which is as much as the bar is given.
 */
const BAR = 12;

function wrapper({ children }: { children: ReactNode }) {
  return <MantineProvider>{children}</MantineProvider>;
}

/**
 * A table 300 px high of rows that are 40, whose four columns take 600 px of `width`: whole pixels, so that
 * a row brought to an edge stands at it and not some part of one off.
 */
function table(width: number, props: Partial<DataTableProps<Order>> = {}) {
  return (
    <DataTable<Order>
      columnGrow={false}
      columns={COLUMNS}
      data={orders}
      getRowId={({ id }) => id}
      h={300}
      rowHeight={40}
      w={width}
      withColumnHeaders={false}
      {...props as object}
    />
  );
}

const root = () => document.querySelector<HTMLElement>(".ledger-root")!;

const viewport = () => document.querySelector<HTMLElement>(".ledger-scroller > [data-scrollarea-viewport]")!;

const row = (index: number) => document.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(`order-${index}`)}"]`)!;

/**
 * How far a row's end stands above the viewport's, less than none where it is cut.
 */
function above(drawn: HTMLElement): number {
  return Math.round(viewport().getBoundingClientRect().bottom - drawn.getBoundingClientRect().bottom);
}

async function frames(count: number): Promise<void> {
  for (let frame = 0; frame < count; frame += 1) {
    await new Promise(resolve => {
      requestAnimationFrame(resolve);
    });
  }
}

/**
 * How far past the end of a row, a length less than none, the edge of the column it holds is drawn.
 */
function edgePast(drawn: HTMLElement): string {
  return getComputedStyle(drawn.querySelector("[data-pinned-edge]")!, "::after").bottom;
}

/**
 * What a cell draws beneath its row: how far down, the line it begins with, and the ground it covers with.
 */
function footOf(drawn: HTMLElement, columnId: string): { height: string; line: string; ground: string } | null {
  const foot = getComputedStyle(drawn.querySelector(`[data-ledger-column-id="${CSS.escape(columnId)}"]`)!, "::before");

  return foot.content === "none"
    ? null
    : {
        height: foot.height,
        line: foot.borderLeftWidth,
        ground: foot.backgroundColor
      };
}

const CLEAR = "rgba(0, 0, 0, 0)";
const BODY = "rgb(255, 255, 255)";

async function scrolledDownTo(top: number): Promise<void> {
  viewport().scrollTo({ top });
  await frames(3);
}

describe("the sideways bar", () => {
  it("has room of its own beneath the last row, where the table scrolls sideways", async () => {
    render(table(400), { wrapper });
    await scrolledDownTo(1e6);

    expect(above(row(39))).toBe(BAR);
    expect(root().dataset.underfilled, "the room is the last row's foot, and the frame closes both").toBeUndefined();
  });

  it("takes none where the columns fit, and none any more once they do", async () => {
    const { rerender } = render(table(700), { wrapper });
    await scrolledDownTo(1e6);
    expect(above(row(39))).toBe(0);
    expect(root().dataset.underfilled).toBeUndefined();

    rerender(table(400));
    await frames(3);
    await scrolledDownTo(1e6);
    expect(above(row(39))).toBe(BAR);

    rerender(table(700));
    await frames(3);
    expect(above(row(39))).toBe(0);
  });

  it.each([
    { width: 400, room: BAR },
    { width: 700, room: 0 }
  ])("ends a table $width px wide that grows to its rows $room px past them", async ({ width, room }) => {
    render(table(width, { h: undefined, scrollbars: "x" }), { wrapper });
    await frames(3);

    expect(above(row(39))).toBe(room);
    expect(root().dataset.underfilled).toBeUndefined();
    expect(viewport().scrollHeight).toBe(viewport().clientHeight);
  });

  it("is what the edge of a held column goes down through, to where the table ends", async () => {
    render(table(400, { defaultColumnPinning: { start: ["number"], end: [] } }), { wrapper });
    await scrolledDownTo(1e6);

    expect(edgePast(row(39))).toBe(`-${BAR}px`);
    expect(edgePast(row(38))).toBe("0px");
  });

  it("is what the lines between columns go down through, and a held column covers there what passes beneath", async () => {
    render(table(440, { withColumnBorders: true, defaultColumnPinning: { start: ["number"], end: ["due"] } }), { wrapper });
    await scrolledDownTo(1e6);

    expect(["number", "supplier", "ordered", "due"].map(id => footOf(row(39), id))).toEqual([
      {
        height: `${BAR}px`,
        line: "0px",
        ground: BODY
      },
      {
        height: `${BAR}px`,
        line: "1px",
        ground: CLEAR
      },
      {
        height: `${BAR}px`,
        line: "1px",
        ground: CLEAR
      },
      {
        height: `${BAR}px`,
        line: "1px",
        ground: BODY
      }
    ]);
    expect(footOf(row(38), "supplier"), "of the last row alone").toBeNull();
  });

  it("parts no columns where nothing parts them in the rows", async () => {
    render(table(400), { wrapper });
    await scrolledDownTo(1e6);

    expect(footOf(row(39), "supplier")).toBeNull();
  });

  it("is no foot of a last row with empty body under it, which takes its separator", async () => {
    render(table(400, {
      data: orders.slice(0, 3),
      defaultColumnPinning: { start: ["number"], end: [] },
      withColumnBorders: true
    }), { wrapper });
    await frames(3);

    expect(root().dataset.underfilled).toBe("true");
    expect(edgePast(row(2))).toBe("0px");
    expect(footOf(row(2), "supplier")?.height).toBe("0px");
  });

  it("leaves a row pinned to the bottom at its edge, and clear of it at the very end", async () => {
    render(table(400, { enableRowPinning: true, defaultRowPinning: { top: [], bottom: ["order-39"] } }), { wrapper });

    for (const top of [0, 200]) {
      await scrolledDownTo(top);
      expect(above(row(39)), `scrolled down ${top}`).toBe(0);
    }

    await scrolledDownTo(1e6);
    expect(above(row(39))).toBe(BAR);
  });

  it.each([
    { what: "rows all drawn", props: {} },
    { what: "rows drawn as they come into view", props: { virtualizedRows: true } }
  ])("lies over no row that is brought into view, of $what", async ({ props }) => {
    const handleRef = createRef<DataTableHandle<Order>>();
    render(table(400, {
      ...props,
      handleRef,
      enableActiveRow: true
    }), { wrapper });
    await frames(3);

    handleRef.current!.scrollToRow("order-20");
    await frames(6);
    expect(above(row(20))).toBe(BAR);

    viewport().focus();

    for (let step = 0; step < 12; step += 1) {
      await userEvent.keyboard("{ArrowDown}");
    }

    await frames(6);

    expect(above(document.querySelector<HTMLElement>("[data-active]")!)).toBeGreaterThanOrEqual(BAR);
  });

  it("gives a table inside a row's panel the room it needs itself, never its host's", async () => {
    const parts = <DataTable columns={[column("part", 150)]} data={orders.slice(0, 2)} w={300} />;

    render(table(400, { defaultExpanded: { "order-0": true }, renderDetailPanel: () => parts }), { wrapper });
    await frames(3);

    const inner = document.querySelector<HTMLElement>(".ledger-detail-panel .ledger-scroller > [data-scrollarea-viewport]")!;

    expect(inner.firstElementChild!.clientHeight).toBe(inner.querySelector("table")!.offsetHeight);
  });
});

it("scrolls sideways no further than its columns go, however long the words in the last of them", async () => {
  const last = { ...column("acts", 56), accessorFn: () => "awordfarlongerthanitscolumn" };

  render(table(400, { columns: [...COLUMNS, last], columnPinning: { start: [], end: ["acts"] } }), { wrapper });
  viewport().scrollTo({ left: 1e6 });
  await frames(3);

  const cell = document.querySelector<HTMLElement>("[data-row-id=\"order-3\"] [data-ledger-column-id=\"acts\"]")!;

  expect(viewport().scrollWidth).toBe(656);
  expect(Math.round(cell.getBoundingClientRect().right)).toBe(Math.round(viewport().getBoundingClientRect().right));
});
