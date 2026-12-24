/**
 * How many skeleton rows a table draws while its first rows are on their way
 * (docs/rows.md#before-the-first-rows).
 */
import type { ReactNode } from "react";

import type { DataTableProps } from "./data-table-props";
import type { ColumnDef } from "./types";

import { MantineProvider } from "@mantine/core";
import { render } from "@testing-library/react";
import { expect, it } from "vitest";

import { DataTable } from "./data-table";

import "@mantine/core/styles.css";
import "./styles.css";

interface Order {
  id: string;
  number: string;
}

const columns: Array<ColumnDef<Order>> = [
  {
    accessorKey: "number",
    header: "Number",
    size: 200
  }
];

const orders: Order[] = Array.from({ length: 60 }, (_, index) => {
  return { id: `order-${index}`, number: `PO2026${index}` };
});

function wrapper({ children }: { children: ReactNode }) {
  return <MantineProvider>{children}</MantineProvider>;
}

function table(props: Partial<DataTableProps<Order>>) {
  return <DataTable<Order> loading columns={columns} data={[]} w={400} {...props as object} />;
}

const skeletons = () => document.querySelectorAll("tr[data-skeleton]").length;

const viewport = () => document.querySelector<HTMLElement>(".ledger-scroller [data-scrollarea-viewport]")!;

const root = () => document.querySelector<HTMLElement>(".ledger-root")!;

/**
 * The rows in view once the table has them, the one its edge cuts among them.
 */
function rowsIn(room: number): number {
  const rows = [...document.querySelectorAll<HTMLElement>(".ledger-tbody tr:not([data-skeleton])")];
  const { top } = viewport().getBoundingClientRect();

  return rows.filter(row => row.getBoundingClientRect().top - top < room).length;
}

/**
 * Where the held cells of the first row matching `rowSelector` stand.
 */
function heldAt(rowSelector: string): ReadonlyArray<{ left: number; width: number; edge: string | undefined }> {
  return [...document.querySelector(rowSelector)!.querySelectorAll<HTMLElement>("[data-pinned]")].map(cell => {
    const { left, width } = cell.getBoundingClientRect();

    return {
      left: Math.round(left),
      width: Math.round(width),
      edge: cell.dataset.pinnedEdge
    };
  });
}

async function settled(): Promise<void> {
  for (let frame = 0; frame < 5; frame += 1) {
    await new Promise(resolve => {
      requestAnimationFrame(resolve);
    });
  }
}

it.each([
  { height: 300, rowHeight: undefined },
  { height: 700, rowHeight: undefined },
  { height: 1100, rowHeight: undefined },
  { height: 904, rowHeight: 36.4 }
])("fills a body $height px high with as many rows of $rowHeight as it will show, and no more", async ({ height, rowHeight }) => {
  const { rerender } = render(table({ h: height, rowHeight }), { wrapper });
  await settled();

  const drawn = skeletons();
  const room = viewport().clientHeight;

  expect(viewport().scrollHeight).toBeGreaterThanOrEqual(room);

  rerender(table({
    h: height,
    rowHeight,
    loading: false,
    data: orders
  }));
  expect(drawn).toBe(rowsIn(room));
});

it("lets nothing be scrolled down to while the last row is cut", async () => {
  const { rerender } = render(table({ h: 300 }), { wrapper });
  await settled();

  expect(viewport().scrollHeight).toBeGreaterThan(viewport().clientHeight);
  expect(getComputedStyle(viewport()).overflowY).toBe("hidden");
  expect(viewport().hasAttribute("tabindex")).toBe(false);

  rerender(table({
    h: 300,
    loading: false,
    data: orders
  }));
  await expect.poll(() => getComputedStyle(viewport()).overflowY).toBe("scroll");
  expect(viewport().tabIndex).toBe(0);
});

it("stands at the top of a body scrolled down before, and so do the rows that come", async () => {
  const { rerender } = render(table({
    h: 300,
    loading: false,
    data: orders
  }), { wrapper });
  await settled();
  viewport().scrollTop = 700;
  await settled();

  rerender(table({ h: 300 }));
  await settled();
  expect(viewport().scrollTop).toBe(0);

  rerender(table({
    h: 300,
    loading: false,
    data: orders.slice(20)
  }));
  await settled();
  expect(viewport().scrollTop).toBe(0);
});

it.each([300, 330, 360])("keeps a table at most %i px high as tall as its rows will make it", async mah => {
  const { rerender } = render(table({ mah }), { wrapper });
  await settled();

  expect(root().offsetHeight).toBe(mah);

  rerender(table({
    mah,
    loading: false,
    data: orders
  }));
  await settled();
  expect(root().offsetHeight).toBe(mah);
});

it("follows the body as it grows", async () => {
  const { rerender } = render(table({ h: 300 }), { wrapper });
  const before = skeletons();

  rerender(table({ h: 900 }));
  await expect.poll(skeletons).toBeGreaterThan(before + 8);
});

it("fills a body first shown after a while out of sight", async () => {
  const { rerender } = render(<div style={{ display: "none" }}>{table({ h: 900 })}</div>, { wrapper });
  await settled();

  rerender(<div>{table({ h: 900 })}</div>);
  await expect.poll(() => skeletons() * document.querySelector<HTMLElement>("tr[data-skeleton]")!.offsetHeight)
    .toBeGreaterThanOrEqual(viewport().clientHeight);
});

it("holds at its edges the columns its rows will hold there, however far it is scrolled", async () => {
  const wide = ["number", "supplier", "ordered", "acts"].map((id): ColumnDef<Order> => {
    return {
      id,
      accessorKey: "number",
      header: id,
      size: id === "acts" ? 60 : 160
    };
  });

  render(table({
    h: 300,
    columnGrow: false,
    columns: wide,
    defaultColumnPinning: { start: ["number"], end: ["acts"] }
  }), { wrapper });
  await settled();
  viewport().scrollLeft = 70;
  await settled();

  expect(heldAt("tr[data-skeleton]")).toHaveLength(2);
  expect(heldAt("tr[data-skeleton]")).toEqual(heldAt(".ledger-thead tr"));
});

it.each([1, 7, 20])("stands a table as tall as its %i awaited rows will make it", async count => {
  const { rerender } = render(table({ loadingRowCount: count }), { wrapper });
  await settled();

  expect(skeletons()).toBe(count);
  const height = root().offsetHeight;

  rerender(table({
    loading: false,
    loadingRowCount: count,
    data: orders.slice(0, count)
  }));
  await settled();
  expect(root().offsetHeight).toBe(height);
});

it("fills no more than its body with the rows awaited", async () => {
  const { rerender } = render(table({ h: 300, loadingRowCount: 60 }), { wrapper });
  await settled();

  const drawn = skeletons();
  const room = viewport().clientHeight;

  rerender(table({
    h: 300,
    loading: false,
    data: orders
  }));
  expect(drawn).toBe(rowsIn(room));
});

it("draws no more than a page brings", () => {
  render(table({
    h: 900,
    enablePagination: true,
    defaultPagination: { pageIndex: 0, pageSize: 5 }
  }), { wrapper });

  expect(skeletons()).toBe(5);
});

it.each([
  { what: "a table with no height of its own", props: {} },
  { what: "a table that scrolls sideways alone", props: { h: 900, scrollbars: "x" } }
] as const)("counts by the page size in $what, and stays at it", async ({ props }) => {
  render(table({
    ...props,
    enablePagination: true,
    defaultPagination: { pageIndex: 0, pageSize: 8 }
  }), { wrapper });

  await settled();

  expect(skeletons()).toBe(8);
});
