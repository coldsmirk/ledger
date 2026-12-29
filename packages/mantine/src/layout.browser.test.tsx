/**
 * What only a table that is laid out can show: where a thing comes to rest as it is scrolled into view, the
 * widths a table is first seen at, and that a tightened width cuts nothing.
 */
import type { ReactNode } from "react";

import type { ColumnDef, DataTableHandle } from "./types";

import { DirectionProvider, MantineProvider } from "@mantine/core";
import { render, screen } from "@testing-library/react";
import { createContext, createRef, use } from "react";
import { describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { DataTable } from "./data-table";
import { afterEachFrame, frames } from "./frames.testing";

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

const offsets = () => [viewport().scrollLeft, viewport().scrollTop];

const place = (selector: string) => part(selector).getBoundingClientRect();

/**
 * The control of this name in a row.
 */
const control = (row: string, name: string) => part(`[data-row-id="${row}"] [aria-label="${name}"]`);

type Side = "left" | "right" | "top" | "bottom";

/**
 * The frames after which a focused control is where it stays, the browser's own scroll to it among them.
 */
const AT_REST = 6;

/**
 * How far the edge of `box` at `side` stands clear of `cover`, pinned there: less than nothing where it is
 * beneath it.
 */
function clearance(box: Element, cover: Element, side: Side): number {
  const inner = box.getBoundingClientRect();
  const outer = cover.getBoundingClientRect();

  return {
    left: inner.left - outer.right,
    right: outer.left - inner.right,
    top: inner.top - outer.bottom,
    bottom: outer.top - inner.bottom
  }[side];
}

/**
 * Scrolls the table until 10 pixels of `box` are beneath `cover`, once the control focused before is at rest.
 */
async function slipBeneath(box: Element, cover: Element, side: Side): Promise<void> {
  await frames(AT_REST);

  const distance = clearance(box, cover, side) + 10;

  viewport().scrollBy({
    left: side === "left" ? distance : side === "right" ? -distance : 0,
    top: side === "top" ? distance : side === "bottom" ? -distance : 0
  });
  await frames(2);
}

/**
 * A cell that draws a text of this name that is edited where it stands. Firefox never says of one that it is
 * pressed (`:active`).
 */
function editable(name: string) {
  return () => <div contentEditable suppressContentEditableWarning aria-label={name} role="textbox" style={{ width: 120 }}>{name}</div>;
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
  // What is drawn in a column but a text box.
  const DRAWN: Partial<Record<string, ReturnType<typeof button>>> = {
    three: button("three"),
    four: editable("four"),
    five: button("five")
  };
  const boxes = ["one", "two", "three", "four", "five", "six"].map<ColumnDef<Shipment, any>>(name => {
    return {
      id: name,
      header: name,
      size: 160,
      accessorFn: () => name,
      cell: DRAWN[name] ?? (() => <input aria-label={name} style={{ width: 120 }} />)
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

  /**
   * Draws the table in a page that is taller than what is seen of it, and reads from `direction`.
   */
  async function draw(direction: "ltr" | "rtl" = "ltr") {
    render(
      <div
        data-testid="page"
        dir={direction}
        style={{ height: 500, overflow: "auto" }}
      >
        <DirectionProvider detectDirection={false} initialDirection={direction}>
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
          />
        </DirectionProvider>

        <div style={{ height: 900 }} />
      </div>,
      { wrapper }
    );
    await frames(3);
  }

  /**
   * Draws the table with the keyboard at work in it, so that whatever takes the focus next shows it.
   */
  async function drawInUse() {
    await draw();
    control("row-4", "two").focus();
    await userEvent.tab();
    await frames(AT_REST);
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

    expect(offsets()).toEqual([200, 200]);
  });

  it("comes to rest clear of what is pinned, reached by Tab along a row and up from beneath one", async () => {
    await draw();
    control("row-6", "start").focus();

    for (const name of ["one", "two", "three", "four", "five", "six"]) {
      await userEvent.tab();
      await frames(AT_REST);

      const box = document.activeElement!;

      expect(box.getAttribute("aria-label")).toBe(name);
      expect(clearance(box, part("[data-row-id=\"row-6\"] [data-pinned=\"start\"]"), "left"), name).toBeGreaterThan(-1);
      expect(clearance(box, part("[data-row-id=\"row-6\"] [data-pinned=\"end\"]"), "right"), name).toBeGreaterThan(-1);
      expect(clearance(box, part("[data-row-id=\"row-2\"]"), "bottom"), name).toBeGreaterThan(-1);
    }
  });

  it.each<{
    what: string;
    direction: "ltr" | "rtl";
    pinned: string;
    side: Side;
    row: string;
    from: string;
    name: string;
  }>([
    {
      what: "the column pinned at the start",
      direction: "ltr",
      pinned: "[data-row-id=\"row-4\"] [data-pinned=\"start\"]",
      side: "left",
      row: "row-4",
      from: "two",
      name: "three"
    },
    {
      what: "the column pinned at the start",
      direction: "rtl",
      pinned: "[data-row-id=\"row-4\"] [data-pinned=\"start\"]",
      side: "right",
      row: "row-4",
      from: "two",
      name: "three"
    },
    {
      what: "the column pinned at the end",
      direction: "ltr",
      pinned: "[data-row-id=\"row-4\"] [data-pinned=\"end\"]",
      side: "right",
      row: "row-4",
      from: "four",
      name: "five"
    },
    {
      what: "the column pinned at the end",
      direction: "rtl",
      pinned: "[data-row-id=\"row-4\"] [data-pinned=\"end\"]",
      side: "left",
      row: "row-4",
      from: "four",
      name: "five"
    },
    {
      what: "the rows pinned at the top",
      direction: "ltr",
      pinned: "[data-row-id=\"row-1\"]",
      side: "top",
      row: "row-9",
      from: "two",
      name: "three"
    },
    {
      what: "the row pinned at the bottom",
      direction: "ltr",
      pinned: "[data-row-id=\"row-2\"]",
      side: "bottom",
      row: "row-9",
      from: "two",
      name: "three"
    }
  ])("comes out from beneath $what as the keyboard reaches it ($direction)", async ({
    direction,
    pinned,
    side,
    row,
    from,
    name
  }) => {
    await draw(direction);
    control(row, from).focus({ preventScroll: true });
    await slipBeneath(control(row, name), part(pinned), side);
    expect(clearance(control(row, name), part(pinned), side)).toBeCloseTo(-10, 0);
    await userEvent.tab();
    await frames(AT_REST);

    expect(document.activeElement).toBe(control(row, name));
    expect(clearance(control(row, name), part(pinned), side)).toBeGreaterThan(-1);
  });

  it("stays out of sight where it is given the focus with `preventScroll`", async () => {
    await drawInUse();
    viewport().scrollTo(300, 700);
    part("[data-testid=\"page\"]").scrollTop = 200;
    await frames(2);
    control("row-4", "five").focus({ preventScroll: true });
    await frames(AT_REST);

    expect(document.activeElement?.matches(":focus-visible")).toBe(true);
    expect(offsets()).toEqual([300, 700]);
    expect(part("[data-testid=\"page\"]").scrollTop).toBe(200);
  });

  it("comes out by what is covered of it, and moves nothing around the table", async () => {
    await drawInUse();

    const box = control("row-4", "five");
    const pinned = part("[data-row-id=\"row-4\"] [data-pinned=\"end\"]");

    await slipBeneath(box, pinned, "right");
    // The table is out of sight in its page.
    part("[data-testid=\"page\"]").scrollTop = 400;
    box.focus({ preventScroll: true });
    await frames(AT_REST);

    expect(clearance(box, pinned, "right")).toBeCloseTo(0, 0);
    expect(part("[data-testid=\"page\"]").scrollTop).toBe(400);
  });

  it("stays where it was as its window is left and returned to", async () => {
    await drawInUse();

    const box = control("row-4", "three");
    const pinned = part("[data-row-id=\"row-4\"] [data-pinned=\"start\"]");

    await slipBeneath(box, pinned, "left");
    // As a browser says it: the document holds the control all the while.
    box.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    box.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    await frames(AT_REST);

    expect(clearance(box, pinned, "left")).toBeCloseTo(-10, 0);
  });

  it.each([
    {
      what: "a text box",
      name: "two",
      late: false
    },
    {
      what: "a text box",
      name: "two",
      late: true
    },
    {
      what: "a button",
      name: "three",
      late: false
    },
    {
      what: "a button",
      name: "three",
      late: true
    },
    {
      what: "a text edited where it stands",
      name: "four",
      late: false
    },
    {
      what: "a text edited where it stands",
      name: "four",
      late: true
    }
  ])("stays under a pointer that presses it: $what, the next frame past the press: $late", async ({ name, late }) => {
    await draw();

    const box = control("row-4", name);
    const pinned = part("[data-row-id=\"row-4\"] [data-pinned=\"start\"]");
    const pressed = 80;
    let clicks = 0;

    box.addEventListener("click", () => {
      clicks += 1;
    });
    await slipBeneath(box, pinned, "left");

    const next = vi.spyOn(globalThis, "requestAnimationFrame");

    if (late) {
      next.mockImplementation(callback => Number(setTimeout(() => callback(performance.now()), 2 * pressed)));
    }

    await userEvent.click(box, { delay: pressed, position: { x: 18, y: 10 } });
    await new Promise(resolve => {
      setTimeout(resolve, 2 * pressed);
    });
    next.mockRestore();
    await frames(AT_REST);

    expect(document.activeElement).toBe(box);
    expect(clicks).toBe(1);
    expect(clearance(box, pinned, "left")).toBeCloseTo(-10, 0);
  });

  it("comes out from beneath as a tap on another opens it, once the finger is lifted", async () => {
    await draw();

    const box = control("row-4", "two");
    const opener = control("row-4", "three");
    const pinned = part("[data-row-id=\"row-4\"] [data-pinned=\"start\"]");

    await slipBeneath(box, pinned, "left");
    opener.addEventListener("click", () => box.focus({ preventScroll: true }));

    // A browser says a tap as a mouse's press, its release and its click, one upon the other.
    for (const name of ["mousedown", "mouseup", "click"]) {
      opener.dispatchEvent(new MouseEvent(name, { bubbles: true }));
    }

    await frames(AT_REST);

    expect(document.activeElement).toBe(box);
    expect(clearance(box, pinned, "left")).toBeGreaterThan(-1);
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
    await expect.poll(afterEachFrame(() => document.querySelector("[data-row-id=\"row-150\"]"))).not.toBeNull();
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

describe("what stands in place of the rows", () => {
  const columns: Array<ColumnDef<Shipment, any>> = [{ accessorKey: "name", header: "Name" }];
  const states = [
    {
      what: "no rows",
      rows: 0,
      error: false
    },
    {
      what: "an error and no rows",
      rows: 0,
      error: true
    },
    {
      what: "an error over the rows before it",
      rows: 2,
      error: true
    }
  ];

  async function draw(room: number | undefined, rows: number, error: boolean) {
    render(
      <div style={{ height: room, width: 600 }}>
        <DataTable
          columns={columns}
          data={shipments.slice(0, rows)}
          error={error}
          getRowId={getRowId}
          onRetry={() => undefined}
        />
      </div>,
      { wrapper }
    );
    await frames(3);
  }

  it.each(states)("stands in the middle of a room lower than it would have, with $what", async ({ rows, error }) => {
    await draw(200, rows, error);

    const region = place(".ledger-scroller");
    const said = part(".ledger-empty").firstElementChild!.getBoundingClientRect();

    expect(region.bottom).toBeLessThanOrEqual(place(".ledger-main").bottom);
    expect((said.top + said.bottom) / 2).toBeCloseTo((region.top + region.bottom) / 2, 0);
  });

  it.each(states)("has a readable height where nothing bounds it, with $what", async ({ rows, error }) => {
    await draw(undefined, rows, error);

    expect(place(".ledger-scroller").height).toBe(256);
  });

  it("leaves the rows an error stands over their own height", async () => {
    await draw(undefined, 20, true);

    expect(place(".ledger-scroller").height).toBeGreaterThan(600);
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

it("leaves the words of a cell that cuts them where they are as a link past the cut takes the focus", async () => {
  const linked: Array<ColumnDef<Shipment, any>> = [
    {
      accessorKey: "note",
      header: "Note",
      size: 140,
      cell: ({ getValue }) => (
        <>
          {getValue<string>()}
          {" "}
          <a href="#more">more</a>
        </>
      ),
      meta: { truncate: true }
    }
  ];

  render(<DataTable columnGrow={false} columns={linked} data={shipments.slice(0, 3)} getRowId={getRowId} w={400} />, { wrapper });
  await frames(3);

  const link = part("[data-row-id=\"row-1\"] a");
  const words = link.parentElement!;
  const stood = link.getBoundingClientRect().left;

  expect(words.scrollWidth, "the link is cut off").toBeGreaterThan(words.clientWidth);

  link.focus();
  await frames(AT_REST);
  expect(document.activeElement).toBe(link);
  expect(link.getBoundingClientRect().left).toBe(stood);
});

const TotalContext = createContext("");

TotalContext.displayName = "TotalContext";

function Total() {
  return use(TotalContext);
}

/**
 * The footer's cell of the shipments' ids.
 */
const footed = () => part(".ledger-footer [data-ledger-column-id='id']");

describe("a footer whose total comes after the rows", () => {
  const columns: Array<ColumnDef<Shipment, any>> = [
    {
      accessorKey: "id",
      header: "N",
      footer: () => <Total />,
      meta: { autosize: true }
    },
    { accessorKey: "note", header: "L" }
  ];
  // The one element throughout, so that nothing but the total is drawn anew.
  const table = <DataTable columns={columns} data={shipments.slice(0, 12)} getRowId={getRowId} w={600} />;
  const withTotal = (total: string) => <TotalContext value={total}>{table}</TotalContext>;

  it("has its column as wide as the total, and no narrower as a shorter one takes its place", async () => {
    const { rerender } = render(withTotal("–"), { wrapper });

    await frames(3);

    const { width } = footed().getBoundingClientRect();

    rerender(withTotal("CNY 1,343,454.19"));
    await expect.poll(afterEachFrame(() => footed().getBoundingClientRect().width)).toBeGreaterThan(width);

    const total = document.createRange();

    total.selectNodeContents(footed());

    const whole = footed().getBoundingClientRect().width;

    expect(total.getClientRects()).toHaveLength(1);
    expect(total.getBoundingClientRect().width).toBeLessThan(whole);

    rerender(withTotal("CNY 20.00"));
    await frames(3);
    expect(footed().getBoundingClientRect().width).toBe(whole);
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

    const bar = part("[data-skeleton-bar]");

    expect(getComputedStyle(bar).opacity).toBe("0");
    await expect.poll(afterEachFrame(() => getComputedStyle(bar).opacity)).toBe("1");
  });
});
