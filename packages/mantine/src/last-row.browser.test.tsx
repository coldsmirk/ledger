/**
 * The last row: the separator it takes while empty body follows it (docs/styling.md#borders), and the marks a
 * host draws on its cells, which stay as they are on any other row's.
 */
import type { ReactNode } from "react";

import type { DataTableProps } from "./data-table-props";
import type { ColumnDef } from "./types";

import { MantineProvider } from "@mantine/core";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DataTable } from "./data-table";

import "@mantine/core/styles.css";
import "./styles.css";

interface Order {
  id: string;
  number: string;
}

const orders: Order[] = Array.from({ length: 6 }, (_, index) => {
  return { id: `order-${index}`, number: `PO2026${index}` };
});

function column(id: string, meta: ColumnDef<Order, any>["meta"] = {}): ColumnDef<Order, any> {
  return {
    id,
    header: id,
    size: 150,
    meta,
    accessorFn: ({ number }) => `${id} ${number}`
  };
}

/**
 * What a host draws on the cells of two columns: a dot before the words of one, a ground under the other's.
 */
const DOTTED = "td.dotted::before { content: \"\"; display: inline-block; width: 8px; height: 8px; background: red; }";
const GROUND = "linear-gradient(to right, rgb(255, 200, 200), rgb(200, 200, 255))";

const COLUMNS = [
  column("number"),
  column("supplier", { cellProps: { className: "dotted" } }),
  column("ordered", { cellProps: { style: { backgroundImage: GROUND } } }),
  column("due")
];

function wrapper({ children }: { children: ReactNode }) {
  return (
    <MantineProvider>
      <style>{DOTTED}</style>
      {children}
    </MantineProvider>
  );
}

/**
 * A table of six rows, each 40 px high unless `props` say otherwise, whose four columns take 600 px.
 */
function table(props: Partial<DataTableProps<Order>>) {
  return (
    <DataTable<Order>
      columnGrow={false}
      columns={COLUMNS}
      data={orders}
      getRowId={({ id }) => id}
      rowHeight={40}
      w={700}
      withColumnHeaders={false}
      {...props as object}
    />
  );
}

const root = () => document.querySelector<HTMLElement>(".ledger-root")!;

const rows = () => [...document.querySelectorAll<HTMLElement>(".ledger-row")];

async function frames(count: number): Promise<void> {
  for (let frame = 0; frame < count; frame += 1) {
    await new Promise(resolve => {
      requestAnimationFrame(resolve);
    });
  }
}

function cellOf(row: HTMLElement, columnId: string): HTMLElement {
  return row.querySelector<HTMLElement>(`[data-ledger-column-id="${CSS.escape(columnId)}"]`)!;
}

/**
 * The widths of the lines under the rows, the first row's first.
 */
function separators(): string[] {
  return rows().map(row => getComputedStyle(cellOf(row, "number")).borderBottomWidth);
}

/**
 * Whether the last row had its separator in each of `count` frames.
 */
async function hadItsSeparator(count: number): Promise<boolean[]> {
  const had: boolean[] = [];

  for (let frame = 0; frame < count; frame += 1) {
    await frames(1);
    had.push(separators().at(-1) === "1px");
  }

  return had;
}

const EVERY_ROW = ["1px", "1px", "1px", "1px", "1px", "1px"];
const ALL_BUT_THE_LAST = [...EVERY_ROW.slice(1), "0px"];

/**
 * Six rows 40 px high, and six as high as the words in them, with how much higher each is by its separator.
 */
const HEIGHTS = [
  {
    what: "of a height of their own",
    rowHeight: 40,
    taller: 0
  },
  {
    what: "as high as their words",
    rowHeight: undefined,
    taller: 1
  }
];

describe("the last row's separator", () => {
  it.each(HEIGHTS)("makes it a row like any other over empty body, of rows $what", async ({ rowHeight }) => {
    render(table({ h: 500, rowHeight }), { wrapper });
    await frames(3);

    const heights = rows().map(row => row.getBoundingClientRect().height.toFixed(2));

    expect(separators()).toEqual(EVERY_ROW);
    expect(new Set(heights).size, heights.join(", ")).toBe(1);
  });

  it.each(HEIGHTS)("is not drawn where the rows fill the body, of rows $what", async ({ rowHeight, taller }) => {
    const { rerender } = render(table({ h: undefined, rowHeight }), { wrapper });
    await frames(3);
    const filled = root().offsetHeight;
    expect(separators()).toEqual(ALL_BUT_THE_LAST);

    // Taken by five rows with a body under them, and given up as a sixth fills it.
    rerender(table({
      data: orders.slice(0, 5),
      h: filled,
      rowHeight
    }));
    await frames(3);
    expect(separators()).toEqual(EVERY_ROW.slice(1));

    rerender(table({ h: filled, rowHeight }));
    await frames(3);
    expect(separators()).toEqual(ALL_BUT_THE_LAST);

    rerender(table({ h: filled + 2, rowHeight }));
    await frames(3);
    expect(separators()).toEqual(EVERY_ROW);
    expect(rows().at(-1)!.getBoundingClientRect().bottom - rows()[0]!.getBoundingClientRect().top).toBeCloseTo(filled + taller, 0);
  });

  it.each(HEIGHTS)("comes or stays away, and never flickers, of rows $what in a body hardly taller", async ({ rowHeight }) => {
    const { rerender } = render(table({ h: undefined, rowHeight }), { wrapper });
    await frames(3);
    const filled = root().offsetHeight;

    for (const more of [1, 2, 3, 2, 1, 0]) {
      rerender(table({ h: filled + more, rowHeight }));
      await frames(3);

      expect(new Set(await hadItsSeparator(6)).size, `${more} px more than the rows`).toBe(1);
    }
  });
});

/**
 * How a row's cells are painted where a host draws on them: the dot before one's words, the ground of another.
 */
function hostMarks(row: HTMLElement): Record<string, string> {
  const dot = getComputedStyle(cellOf(row, "supplier"), "::before");
  const ground = getComputedStyle(cellOf(row, "ordered"));

  return {
    dot: [dot.content, dot.display, dot.position, dot.width, dot.height, dot.borderLeftWidth].join(" "),
    ground: [ground.backgroundImage, ground.backgroundSize, ground.backgroundRepeat, ground.backgroundPosition].join(" ")
  };
}

describe("a mark a host draws on a cell", () => {
  it.each([
    { where: "that ends at its rows", props: { withTableBorder: true } },
    { where: "with empty body under them", props: { h: 500 } },
    { where: "with lines between its columns", props: { withColumnBorders: true } },
    {
      where: "with such lines and empty body",
      props: {
        h: 500,
        w: 400,
        withColumnBorders: true
      }
    },
    { where: "that scrolls sideways", props: { w: 400 } }
  ])("is drawn on the last row as on the first, in a table $where", async ({ props }) => {
    render(table(props), { wrapper });
    await frames(3);

    const [first, last] = [rows()[0]!, rows().at(-1)!];

    expect(hostMarks(last)).toEqual(hostMarks(first));
    expect(hostMarks(first).dot).toContain("8px 8px");
  });

  it("gives up its `::before` alone, where the lines between columns go down past the last row", async () => {
    render(table({ w: 400, withColumnBorders: true }), { wrapper });
    await frames(3);

    const [first, last] = [hostMarks(rows()[0]!), hostMarks(rows().at(-1)!)];

    expect(last.ground).toBe(first.ground);
    expect(last.dot).not.toBe(first.dot);
  });
});
