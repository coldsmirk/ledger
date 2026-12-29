/**
 * That measured widths follow a web font that lands after them (docs/sizing.md#measured-widths). Each engine says
 * in its own way that one is on its way, and WebKit never says that it has landed.
 */
import type { ReactNode } from "react";

import type { ColumnDef } from "./types";

import { MantineProvider } from "@mantine/core";
import { render } from "@testing-library/react";
import { expect, it, onTestFinished, vi } from "vitest";

import { DataTable } from "./data-table";
import { afterEachFrame, frames } from "./frames.testing";

import "@mantine/core/styles.css";
import "./styles.css";

interface Payment {
  id: string;
  status: string;
}

const columns: Array<ColumnDef<Payment>> = [
  {
    accessorKey: "status",
    header: "State",
    enableSorting: false,
    meta: { autosize: true, grow: false }
  }
];

const payments: Payment[] = ["Paid", "Refunded"].map(status => {
  return { id: status, status };
});

function wrapper({ children }: { children: ReactNode }) {
  return <MantineProvider>{children}</MantineProvider>;
}

/**
 * A table whose text asks for the font `family`.
 */
function table(family: string) {
  return (
    <div style={{ fontFamily: `"${family}", monospace` }}>
      <DataTable<Payment> columns={columns} data={payments} getRowId={({ id }) => id} w={600} />
    </div>
  );
}

const FONT_FILE = new URL("wide.testing.woff2", import.meta.url).href;

/**
 * Has the page know of a font `family`. In it every character of ASCII is a bar two of the font's sizes wide, or
 * so much of that as `size-adjust` says.
 */
function declareFont(family: string, descriptors: string, file = `${FONT_FILE}?${family}`): void {
  const sheet = document.createElement("style");

  sheet.textContent = `@font-face { font-family: "${family}"; src: url("${file}") format("woff2"); ${descriptors} }`;
  document.head.append(sheet);
  onTestFinished(() => {
    sheet.remove();
  });
}

/**
 * The font's file as a URL that holds it.
 */
async function heldFont(): Promise<string> {
  const response = await fetch(FONT_FILE);
  const reader = new FileReader();
  const read = new Promise(resolve => {
    reader.addEventListener("load", resolve);
  });

  reader.readAsDataURL(await response.blob());
  await read;

  return String(reader.result);
}

const cell = () => document.querySelector<HTMLElement>("[data-row-id=Refunded] [data-ledger-column-id=status]")!;

const columnWidth = () => cell().getBoundingClientRect().width;

/**
 * What the column comes to where each character of "Refunded" is `ems` wide: the cell's type is 14px, its padding
 * 10px on either side, and a fit adds 8px.
 */
const fitted = (ems: number) => 8 * ems * 14 + 20 + 8;

it.each([
  {
    display: "swap",
    size: "100%",
    ems: 2
  },
  {
    display: "swap",
    size: "25%",
    ems: 0.5
  },
  {
    display: "block",
    size: "100%",
    ems: 2
  }
])("follow a font on its way as they were first taken, drawn $ems em wide (font-display: $display)", async ({
  display,
  size,
  ems
}) => {
  const family = `first-${display}-${String(ems)}`;

  // An older Safari tells of no font at all.
  vi.spyOn(document.fonts, "addEventListener").mockReturnValue();
  onTestFinished(() => {
    vi.restoreAllMocks();
  });
  declareFont(family, `font-display: ${display}; size-adjust: ${size};`);
  render(table(family), { wrapper });
  await expect.poll(afterEachFrame(columnWidth)).toBeCloseTo(fitted(ems), 0);
});

it("follow a font whose style sheet comes after them", async () => {
  render(table("late"), { wrapper });
  await frames(3);
  expect(columnWidth()).toBeLessThan(fitted(2));

  declareFont("late", "font-display: swap;");
  await expect.poll(afterEachFrame(columnWidth)).toBeCloseTo(fitted(2), 0);
});

it("follow a font that such a style sheet holds, landed by the time the page tells of it", async () => {
  const file = await heldFont();

  render(table("held"), { wrapper });
  await frames(3);
  expect(columnWidth()).toBeLessThan(fitted(2));

  declareFont("held", "font-display: swap;", file);
  await expect.poll(afterEachFrame(columnWidth)).toBeCloseTo(fitted(2), 0);
});
