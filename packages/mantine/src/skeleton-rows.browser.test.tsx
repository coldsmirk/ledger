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

/**
 * The rows wholly in view once the table has them.
 */
function wholeRowsIn(room: number): number {
  const row = document.querySelector<HTMLElement>(".ledger-tbody tr:not([data-skeleton])")!;

  return Math.floor(room / row.offsetHeight);
}

it.each([300, 700, 1100])("fills a body %i px high with as many rows as it will show whole", async height => {
  const { rerender } = render(table({ h: height }), { wrapper });
  await expect.poll(skeletons).toBeGreaterThan(0);

  const drawn = skeletons();
  const room = viewport().clientHeight;

  expect(viewport().scrollHeight).toBeLessThanOrEqual(viewport().clientHeight);

  rerender(table({
    h: height,
    loading: false,
    data: orders
  }));
  expect(drawn).toBe(wholeRowsIn(room));
});

it("follows the body as it grows", async () => {
  const { rerender } = render(table({ h: 300 }), { wrapper });
  const before = skeletons();

  rerender(table({ h: 900 }));
  await expect.poll(skeletons).toBeGreaterThan(before + 8);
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

  for (let frame = 0; frame < 5; frame += 1) {
    await new Promise(resolve => {
      requestAnimationFrame(resolve);
    });
  }

  expect(skeletons()).toBe(8);
});
