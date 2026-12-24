/**
 * The veil over rows being read again (docs/rows.md#loading-empty-and-error-states): it lies over the rows
 * alone, so the heads, the footer and the pagination bar take every press meanwhile.
 */
import type { ReactNode } from "react";

import type { DataTableProps } from "./data-table-props";
import type { ColumnDef } from "./types";

import { MantineProvider } from "@mantine/core";
import { render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { DataTable } from "./data-table";
import { frames } from "./frames.testing";

import "@mantine/core/styles.css";
import "./styles.css";

interface Shipment {
  id: string;
  name: string;
  weight: number;
}

const shipments: Shipment[] = Array.from({ length: 60 }, (_, index) => {
  return {
    id: `row-${index}`,
    name: `Row ${index}`,
    weight: index
  };
});

const columns: Array<ColumnDef<Shipment, any>> = [
  {
    accessorKey: "name",
    footer: "Total",
    header: "Name"
  },
  { accessorKey: "weight", header: "Weight" }
];

function wrapper({ children }: { children: ReactNode }) {
  return <MantineProvider>{children}</MantineProvider>;
}

/**
 * What a press at the middle of `element` reaches.
 */
function pressedAt(element: Element): Element | null {
  const {
    left,
    top,
    width,
    height
  } = element.getBoundingClientRect();

  return document.elementFromPoint(left + width / 2, top + height / 2);
}

/**
 * Whether a press at the middle of each match of `selector` reaches it.
 */
function takesPresses(selector: string): boolean[] {
  return [...document.querySelectorAll(selector)].map(element => element.contains(pressedAt(element)));
}

async function drawBusy(props: Partial<DataTableProps<Shipment>>) {
  render(
    <div style={{ height: 420, width: 480 }}>
      <DataTable<Shipment>
        enablePagination
        enableRowPinning
        loading
        columns={columns}
        data={shipments}
        defaultColumnPinning={{ start: ["name"], end: [] }}
        defaultPagination={{ pageIndex: 0, pageSize: 10 }}
        getRowId={shipment => shipment.id}
        rowPinning={{ top: ["row-0"], bottom: [] }}
        {...props as object}
      />
    </div>,
    { wrapper }
  );
  await frames(8);
}

it.each<[string, Partial<DataTableProps<Shipment>>]>([
  ["scrolls by itself", {}],
  ["stands in a page", { scrollbars: "x" }],
  ["is drawn as a list", { listView: true, renderListRow: row => row.original.name }]
])("veils the rows alone where the table %s", async (_way, props) => {
  await drawBusy(props);

  const rows = takesPresses(".ledger-tbody tr[data-row-id]:nth-child(-n+4)");

  expect(rows.length).toBeGreaterThan(0);
  expect(rows).not.toContain(true);
  expect(takesPresses(".ledger-header-cell, .ledger-footer-cell")).not.toContain(false);
  expect(takesPresses("[aria-label=\"Next page\"]")).toEqual([true]);
});

it("hears a head pressed twice while the rows are being read, and no press on a row", async () => {
  const onSortingChange = vi.fn();
  const onRowClick = vi.fn();
  await drawBusy({ onRowClick, onSortingChange });

  const head = document.querySelector<HTMLElement>(".ledger-header [data-ledger-column-id=\"weight\"] button")!;

  await userEvent.click(head);
  await userEvent.click(head);

  expect(onSortingChange.mock.calls.map(([sorting]) => sorting)).toEqual([
    [{ desc: true, id: "weight" }],
    [{ desc: false, id: "weight" }]
  ]);

  // Forced, the press goes where the row is drawn without waiting for the row to take it: the veil does.
  await userEvent.click(document.querySelector(".ledger-tbody tr[data-row-id=\"row-3\"]")!, { force: true });

  expect(onRowClick).not.toHaveBeenCalled();
});
