/**
 * What a list view looks like once it is laid out (docs/list-view.md): as wide as its room, with
 * nothing to scroll sideways, and keeping the row at the top as a table turns into a list and back.
 */
import type { ReactNode } from "react";

import type { ColumnDef, Row } from "./types";

import { MantineProvider } from "@mantine/core";
import { render } from "@testing-library/react";
import { expect, it } from "vitest";

import { DataTable } from "./data-table";

import "@mantine/core/styles.css";
import "./styles.css";

interface Order {
  id: string;
  number: string;
  supplier: string;
}

const columns: Array<ColumnDef<Order>> = ["number", "supplier", "a", "b", "c", "d"].map(id => {
  return {
    id,
    accessorFn: order => id === "supplier" ? order.supplier : order.number,
    header: id,
    size: 200
  };
});

const orders: Order[] = Array.from({ length: 200 }, (_, index) => {
  return {
    id: `order-${index}`,
    number: `PO2026${index}`,
    supplier: `Supplier ${index}`
  };
});

function listRow(row: Row<Order>): ReactNode {
  return (
    <div style={{ minWidth: 0 }}>
      <div>{row.original.number}</div>
      <div>{row.original.supplier}</div>
    </div>
  );
}

function table(listView: boolean, props: { virtualizedRows?: boolean; h?: number } = {}) {
  return (
    <DataTable<Order>
      enableRowSelection
      columns={columns}
      data={orders}
      getRowId={order => order.id}
      h={props.h ?? 400}
      listView={listView}
      renderListRow={listRow}
      virtualizedRows={props.virtualizedRows ?? false}
      w={390}
    />
  );
}

function wrapper({ children }: { children: ReactNode }) {
  return <MantineProvider>{children}</MantineProvider>;
}

const viewport = () => document.querySelector<HTMLElement>(".ledger-scroller [data-scrollarea-viewport]")!;

/**
 * The id of the row standing at the top of the body.
 */
function topRow(): string | undefined {
  const { top } = viewport().getBoundingClientRect();

  const rows = [...document.querySelectorAll<HTMLElement>(".ledger-tbody tr[data-row-id]")];

  return rows.find(row => row.getBoundingClientRect().bottom > top + 1)?.dataset.rowId;
}

async function settled(): Promise<void> {
  for (let frame = 0; frame < 8; frame += 1) {
    await new Promise(resolve => {
      requestAnimationFrame(resolve);
    });
  }
}

it("takes the room it has, with nothing to scroll sideways, and gives the columns back", async () => {
  const { rerender } = render(table(true), { wrapper });
  await settled();

  expect(viewport().scrollWidth).toBe(viewport().clientWidth);

  const row = document.querySelector<HTMLElement>(".ledger-tbody tr[data-row-id]")!;
  const [select, list] = [...row.querySelectorAll<HTMLElement>("td")];

  expect(select!.getBoundingClientRect().width + list!.getBoundingClientRect().width).toBeCloseTo(viewport().clientWidth, 0);

  rerender(table(false));
  await settled();

  expect(viewport().scrollWidth).toBeGreaterThan(viewport().clientWidth);
});

it.each([{ virtualizedRows: false }, { virtualizedRows: true }])(
  "keeps the row at the top as the table turns into a list and back, virtualized: $virtualizedRows",
  async ({ virtualizedRows }) => {
    const { rerender } = render(table(false, { virtualizedRows }), { wrapper });
    await settled();

    viewport().scrollTop = 1800;
    await expect.poll(topRow).not.toBe("order-0");
    await settled();
    const read = topRow();

    rerender(table(true, { virtualizedRows }));
    await expect.poll(topRow).toBe(read);

    rerender(table(false, { virtualizedRows }));
    await expect.poll(topRow).toBe(read);
  }
);

it("stays at its beginning where it stood there", async () => {
  const { rerender } = render(table(false), { wrapper });
  await settled();

  rerender(table(true));
  await settled();

  expect(viewport().scrollTop).toBe(0);
});
