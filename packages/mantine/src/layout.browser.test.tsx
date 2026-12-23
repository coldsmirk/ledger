/**
 * What only a table that is laid out can show: where a thing comes to rest as it is scrolled into view, the
 * widths a table is first seen at, and that a tightened width cuts nothing.
 */
import type { ReactNode } from "react";

import type { ColumnDef, DataTableHandle } from "./types";

import { MantineProvider } from "@mantine/core";
import { render, screen } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { DataTable } from "./data-table";

import "@mantine/core/styles.css";
import "./styles.css";

interface Shipment {
  id: string;
  name: string;
  note: string;
}

const shipments: Shipment[] = Array.from({ length: 300 }, (_, index) => {
  return {
    id: `row-${index}`,
    name: `Row ${index}`,
    note: index === 0 ? "short" : "a note of quite some length in every other row"
  };
});

const getRowId = ({ id }: Shipment) => id;

function wrapper({ children }: { children: ReactNode }) {
  return <MantineProvider>{children}</MantineProvider>;
}

function part<Found extends Element = HTMLElement>(selector: string): Found {
  const found = document.querySelector<Found>(selector);

  if (found === null) {
    throw new Error(`Nothing is drawn for ${selector}.`);
  }

  return found;
}

const viewport = () => part(".ledger-scroller [data-scrollarea-viewport]");

const place = (selector: string) => part(selector).getBoundingClientRect();

/**
 * The next `count` frames, each drawn and past.
 */
async function frames(count: number): Promise<void> {
  for (let frame = 0; frame < count; frame += 1) {
    await new Promise(resolve => {
      requestAnimationFrame(resolve);
    });
  }
}

/**
 * A cell that draws a button of this name, which a browser scrolls for by other rules than a text box.
 */
function button(name: string) {
  return () => (
    <button
      aria-label={name}
      type="button"
      style={{
        width: 24,
        height: 24,
        padding: 0
      }}
    />
  );
}

describe("a control in what is pinned, or beneath it", () => {
  const boxes = ["one", "two", "three", "four", "five", "six"].map<ColumnDef<Shipment, any>>(name => {
    return {
      id: name,
      header: name,
      size: 160,
      accessorFn: () => name,
      cell: name === "three" || name === "five"
        ? button(name)
        : () => <input aria-label={name} style={{ width: 120 }} />
    };
  });
  const columns: Array<ColumnDef<Shipment, any>> = [
    {
      id: "first",
      header: "",
      size: 120,
      cell: button("start")
    },
    ...boxes,
    {
      id: "last",
      header: "",
      size: 48,
      cell: button("end")
    }
  ];

  async function draw() {
    render(
      <DataTable
        enableColumnPinning
        enableRowPinning
        enableSorting
        columnPinning={{ start: ["first"], end: ["last"] }}
        columns={columns}
        data={shipments.slice(0, 40)}
        getRowId={getRowId}
        h={300}
        rowPinning={{ top: ["row-0", "row-1"], bottom: ["row-2"] }}
        w={600}
      />,
      { wrapper }
    );
    await frames(3);
  }

  it.each([
    { what: "a column pinned at the start", of: `[data-row-id="row-9"] [aria-label="start"]` },
    { what: "a column pinned at the end", of: `[data-row-id="row-9"] [aria-label="end"]` },
    { what: "a row pinned at the top", of: `[data-row-id="row-1"] [aria-label="start"]` },
    { what: "a row pinned at the bottom", of: `[data-row-id="row-2"] [aria-label="start"]` }
  ])("scrolls nothing as it takes the focus in $what", async ({ of }) => {
    await draw();
    viewport().scrollTo(200, 200);
    await frames(2);
    part(of).focus();
    await frames(2);

    expect([viewport().scrollLeft, viewport().scrollTop]).toEqual([200, 200]);
  });

  it("comes to rest clear of what is pinned, reached by Tab along a row and up from beneath one", async () => {
    await draw();
    part(`[data-row-id="row-6"] [aria-label="start"]`).focus();

    for (const name of ["one", "two", "three", "four", "five", "six"]) {
      await userEvent.tab();
      await frames(2);

      const box = document.activeElement!.getBoundingClientRect();

      expect(document.activeElement?.getAttribute("aria-label")).toBe(name);
      expect(box.left, name).toBeGreaterThanOrEqual(place(`[data-row-id="row-6"] [aria-label="start"]`).right);
      expect(box.right, name).toBeLessThanOrEqual(place(`[data-row-id="row-6"] [data-pinned="end"]`).left);
      expect(box.bottom, name).toBeLessThanOrEqual(place(`[data-row-id="row-2"]`).top);
    }
  });

  it("is brought out from beneath a column as it takes the focus, but not from under a pointer that presses it", async () => {
    await draw();
    // The fifth column's button stands wholly beneath the column pinned at the end.
    viewport().scrollLeft = 200;
    await frames(2);

    const covered = part(`[data-row-id="row-6"] [aria-label="five"]`);

    covered.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    covered.focus();
    await frames(3);
    expect(viewport().scrollLeft).toBe(200);

    covered.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    covered.blur();
    covered.focus();
    await frames(3);
    expect(covered.getBoundingClientRect().right).toBeLessThanOrEqual(place(`[data-row-id="row-6"] [data-pinned="end"]`).left);
  });

  it("takes the body along as it is reached by Tab along the header", async () => {
    await draw();
    part("th[data-ledger-column-id=\"one\"] button").focus();

    for (const name of ["two", "three", "four", "five", "six"]) {
      await userEvent.tab();
      await frames(2);

      const head = place(`th[data-ledger-column-id="${name}"]`);

      expect(place(`[data-row-id="row-6"] [data-ledger-column-id="${name}"]`).left, name).toBe(head.left);
      expect(head.right, name).toBeLessThanOrEqual(place("th[data-pinned=\"end\"]").left);
    }
  });
});

describe("a row scrolled to", () => {
  it.each([
    { virtualizedRows: true, align: "start" },
    { virtualizedRows: true, align: "center" },
    { virtualizedRows: true, align: "end" },
    { virtualizedRows: false, align: "start" },
    { virtualizedRows: false, align: "center" },
    { virtualizedRows: false, align: "end" }
  ] as const)("comes to the $align of what the pinned rows leave, virtualizedRows $virtualizedRows", async ({ virtualizedRows, align }) => {
    const handle = createRef<DataTableHandle<Shipment>>();

    render(
      <DataTable
        enableRowPinning
        columns={[{ accessorKey: "name", header: "Name" }]}
        data={shipments}
        getRowId={getRowId}
        h={400}
        handleRef={handle}
        rowPinning={{ top: ["row-0", "row-1", "row-3"], bottom: ["row-2"] }}
        virtualizedRows={virtualizedRows}
        w={600}
      />,
      { wrapper }
    );
    await frames(3);
    handle.current?.scrollToRow("row-150", { align });
    await expect.poll(() => document.querySelector("[data-row-id=\"row-150\"]")).not.toBeNull();
    await frames(12);

    const row = place("[data-row-id=\"row-150\"]");
    const above = row.top - place("[data-row-id=\"row-3\"]").bottom;
    const below = place("[data-row-id=\"row-2\"]").top - row.bottom;
    const free = above + below;
    const wanted = {
      start: 0,
      center: free / 2,
      end: free
    }[align];

    // Rows are a fraction of a pixel tall past the whole, and a scroll stops at whole ones.
    expect(Math.abs(above - wanted)).toBeLessThanOrEqual(3);
  });
});

describe("the first frame a table with fitted columns is seen in", () => {
  const columns: Array<ColumnDef<Shipment, any>> = [
    {
      accessorKey: "name",
      header: "N",
      meta: { autosize: true }
    },
    {
      accessorKey: "note",
      header: "L",
      meta: { autosize: true }
    }
  ];

  it.each([
    { what: "every row drawn", props: { data: shipments.slice(0, 12) } },
    { what: "a window of rows", props: { virtualizedRows: true } },
    {
      what: "a window of rows beside a pinned one",
      props: {
        virtualizedRows: true,
        enableRowPinning: true,
        rowPinning: { top: ["row-0"], bottom: [] }
      }
    },
    { what: "a window of columns", props: { virtualizedColumns: true, data: shipments.slice(0, 12) } },
    { what: "windows of both", props: { virtualizedRows: true, virtualizedColumns: true } }
  ])("has the widths it keeps, with $what", async ({ props }) => {
    const seen = new Set<string>();
    let watching = true;

    const watch = () => {
      const widths = [...document.querySelectorAll(".ledger-header th[data-ledger-column-id]")].map(head => Math.round(head.getBoundingClientRect().width));

      if (document.querySelector("[data-row-id]") !== null) {
        seen.add(widths.join(" "));
      }

      if (watching) {
        requestAnimationFrame(watch);
      }
    };

    requestAnimationFrame(watch);
    render(
      <DataTable
        columnGrow={false}
        columns={columns}
        data={shipments}
        getRowId={getRowId}
        h={300}
        w={900}
        {...props}
      />,
      { wrapper }
    );
    // Past the settling of a window, which is when a width read too late would come.
    await frames(24);
    watching = false;

    expect([...seen]).toHaveLength(1);
  });
});

/**
 * The words whose box is narrower than they are.
 */
function cut(): string[] {
  return [...document.querySelectorAll<HTMLElement>("[data-row-id] [data-truncate], th [data-truncate]")]
    .filter(box => {
      const text = document.createRange();

      text.selectNodeContents(box);

      return text.getBoundingClientRect().width > box.getBoundingClientRect().width + 0.02;
    })
    .map(box => box.textContent ?? "");
}

describe("a table with room for its content and none to breathe", () => {
  const words = ["Invoice", "Customs declaration", "WMWM quarterly", "Aarhus", "Paid", "0.5 %", "Partially refunded", "fjord"];
  const columns = words.map<ColumnDef<Record<string, string>, any>>((word, index) => {
    return {
      accessorKey: `c${index}`,
      header: word,
      meta: { autosize: true, truncate: true }
    };
  });
  const data = [Object.fromEntries(words.map((word, index) => [`c${index}`, word]))];

  it.each([
    { withColumnBorders: false, enableSorting: false },
    { withColumnBorders: true, enableSorting: false },
    { withColumnBorders: true, enableSorting: true }
  ])("cuts none of it: withColumnBorders $withColumnBorders, enableSorting $enableSorting", async props => {
    const table = (width: number) => <div style={{ width }}><DataTable columnGrow={false} columns={columns} data={data} getRowId={() => "1"} {...props} /></div>;
    const { rerender } = render(table(2400), { wrapper });

    await frames(3);

    const roomy = [...document.querySelectorAll("th[data-ledger-column-id]")].reduce((sum, head) => sum + head.getBoundingClientRect().width, 0);

    // Seven pixels of breathing room a column.
    rerender(table(Math.ceil(roomy) - 7 * words.length));
    await frames(4);

    expect(viewport().scrollWidth).toBe(viewport().clientWidth);
    expect(cut()).toEqual([]);
  });
});

/**
 * The words of the heads, each in its own box.
 */
function words(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>("th [data-truncate]")];
}

describe("the heads of a table whose rows are on their way", () => {
  const columns: Array<ColumnDef<Shipment, any>> = [
    {
      accessorKey: "name",
      header: "Name",
      meta: { autosize: true }
    },
    {
      accessorKey: "note",
      header: "Note",
      meta: { autosize: true }
    },
    {
      accessorKey: "id",
      header: "Number",
      meta: { autosize: true }
    }
  ];
  const table = (data: Shipment[], loading: boolean) => (
    <DataTable
      columns={columns}
      data={data}
      getRowId={getRowId}
      h={300}
      loading={loading}
      w={900}
    />
  );

  it("show no word before it stands where it stays, and keep each name for a screen reader", async () => {
    const { rerender } = render(table([], true), { wrapper });

    await frames(2);
    expect(words().map(word => getComputedStyle(word).color)).toEqual(["rgba(0, 0, 0, 0)", "rgba(0, 0, 0, 0)", "rgba(0, 0, 0, 0)"]);
    expect(screen.getByRole("columnheader", { name: "Number" })).toBeDefined();

    rerender(table(shipments.slice(0, 12), false));

    const first = words().map(word => word.getBoundingClientRect().left);

    expect(words().map(word => getComputedStyle(word).color)).not.toContain("rgba(0, 0, 0, 0)");
    await frames(12);
    expect(words().map(word => word.getBoundingClientRect().left)).toEqual(first);
  });

  it("come in with their skeleton after a pause, so that a quick answer shows none of it", async () => {
    render(table([], true), { wrapper });

    const bar = part("[data-skeleton] .mantine-Skeleton-root");

    expect(getComputedStyle(bar).opacity).toBe("0");
    await expect.poll(() => getComputedStyle(bar).opacity).toBe("1");
  });
});
