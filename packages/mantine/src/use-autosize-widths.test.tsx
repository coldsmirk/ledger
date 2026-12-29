import type { ReactNode } from "react";

import type { ColumnDef } from "./types";

import { MantineProvider } from "@mantine/core";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Activity } from "react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { DataTable } from "./data-table";

const ResizeObserverOriginal = ResizeObserver;

interface Payment {
  id: string;
  status: string;
}

const ROW_HEIGHT = 40;

let laidOut = true;
let characterWidth = 10;
let observers: Array<() => void> = [];

/**
 * jsdom lays nothing out. Every element here reports `characterWidth` pixels per character of its
 * text as its content width, and a box only while `laidOut` says the table has one.
 */
class LaidOutElement extends HTMLElement {
  override get scrollWidth(): number {
    const { paddingInlineStart, paddingInlineEnd } = getComputedStyle(this);

    return (this.textContent ?? "").length * characterWidth
      + Number(paddingInlineStart.replace("px", ""))
      + Number(paddingInlineEnd.replace("px", ""));
  }

  // A cell measured at its content's width is exactly as wide as what it holds.
  override get offsetWidth(): number {
    return this.scrollWidth;
  }

  // A viewport is four rows tall.
  override get offsetHeight(): number {
    return this.dataset.rowId === undefined ? 4 * ROW_HEIGHT : ROW_HEIGHT;
  }

  override getClientRects(): DOMRectList {
    return (laidOut ? [this.getBoundingClientRect()] : []) as unknown as DOMRectList;
  }
}

class ObservedResize {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();

  constructor(callback: () => void) {
    observers.push(callback);
  }
}

const layout = Object.getOwnPropertyDescriptors(LaidOutElement.prototype);

beforeEach(() => {
  laidOut = true;
  characterWidth = 10;
  observers = [];
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(layout.scrollWidth!.get!);
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(layout.offsetWidth!.get!);
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(layout.getClientRects!.value as () => DOMRectList);
  vi.stubGlobal("ResizeObserver", ObservedResize);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.stubGlobal("ResizeObserver", ResizeObserverOriginal);
});

const columns: Array<ColumnDef<Payment, any>> = [
  {
    accessorKey: "status",
    header: "State",
    size: 140,
    enableSorting: false,
    meta: { autosize: true }
  }
];

function wrapper({ children }: { children: ReactNode }) {
  return <MantineProvider>{children}</MantineProvider>;
}

function payments(...statuses: string[]): Payment[] {
  return statuses.map((status, index) => {
    return { id: String(index), status };
  });
}

function table(data: Payment[]) {
  return <DataTable columns={columns} data={data} getRowId={row => row.id} />;
}

/**
 * The table in a tab kept alive while another is shown.
 */
function tab(mode: "visible" | "hidden", data: Payment[]) {
  return <Activity mode={mode}>{table(data)}</Activity>;
}

/**
 * Tells the table that its boxes changed, as the browser does once it has laid them out.
 */
function observeResize() {
  act(() => {
    for (const observe of observers) {
      observe();
    }
  });
}

/**
 * Has web fonts arrive, each drawing a character of its text so many pixels wide. jsdom has no
 * `FontFaceSet`; one stands in for it that always has a piece of a font on its way.
 */
function webFonts(): (width: number) => Promise<void> {
  let piece = Promise.withResolvers<void>();
  const fonts = Object.assign(new EventTarget(), {
    status: "loading",
    [Symbol.iterator]: () => [{ status: "loading", loaded: piece.promise }].values()
  });

  Object.defineProperty(document, "fonts", { configurable: true, value: fonts });
  onTestFinished(() => {
    Reflect.deleteProperty(document, "fonts");
  });

  return async width => {
    const landing = piece;

    characterWidth = width;
    piece = Promise.withResolvers();
    await act(async () => {
      landing.resolve();
      await landing.promise;
    });
  };
}

function translated(statuses: Record<string, string>) {
  return (
    <DataTable
      columns={[{ ...columns[0]!, cell: info => statuses[info.getValue<string>()] }]}
      data={payments("paid", "refunded")}
      getRowId={row => row.id}
    />
  );
}

function columnWidth(container: HTMLElement, columnId: string): string {
  return container.querySelector<HTMLElement>(":scope .ledger-root")!.style.getPropertyValue(`--ledger-col-width-${columnId}`);
}

function statusWidth(container: HTMLElement): string {
  return columnWidth(container, "status");
}

describe("meta.autosize", () => {
  it("fits the column to its widest cell before the first paint", () => {
    const { container } = render(<DataTable columns={columns} data={payments("Paid", "Refunded")} getRowId={row => row.id} />, { wrapper });

    // "Refunded" is 80 wide, the header 50; the fit adds 1px for rounding and 7px of breathing room.
    expect(statusWidth(container)).toBe("88px");
  });

  it("only widens when the same rows come back, and refits when the rows change", () => {
    const { container, rerender } = render(table(payments("Paid", "Refunded")), { wrapper });

    // A refetch of the same rows with shorter values leaves the column where it was…
    rerender(table(payments("Paid", "Paid")));
    expect(statusWidth(container)).toBe("88px");

    // …a longer value widens it…
    rerender(table(payments("Paid", "Partially refunded")));
    expect(statusWidth(container)).toBe("188px");

    // …and different rows are a new view, fitted afresh in both directions.
    rerender(table([{ id: "9", status: "Paid" }]));
    expect(statusWidth(container)).toBe("58px");
  });

  it("only widens while most of the rows it was fitted to are still there, wherever the others come", () => {
    const cut = [{ ...columns[0]!, meta: { autosize: true, truncate: true } }];
    const held = payments("Partially refunded", "Partially refunded", "Partially refunded");
    const more = Array.from({ length: 12 }, (_, index) => {
      return { id: `more-${String(index)}`, status: "Paid" };
    });
    const shown = (data: Payment[]) => <DataTable columns={cut} data={data} getRowId={row => row.id} />;

    // Fitted afresh, the three long values would be outliers past the fence and the column 58px.
    for (const joined of [[...held, ...more], [...more, ...held], [...more, held[2]!, held[0]!]]) {
      const {
        container,
        rerender,
        unmount
      } = render(shown(held), { wrapper });

      expect(statusWidth(container)).toBe("188px");
      rerender(shown(joined));
      expect(statusWidth(container)).toBe("188px");
      unmount();
    }

    // One of the three is another view: a page further, a search that kept one.
    const { container, rerender } = render(shown(held), { wrapper });

    rerender(shown([held[0]!, ...more]));
    expect(statusWidth(container)).toBe("58px");
  });

  it("refits once half of the rows it was fitted to are gone, though they went a few at a time", () => {
    // The longest value stands in the first row to go; a search typed letter by letter keeps 6 of 10, then 4.
    const all = payments("Partially refunded", ...Array.from({ length: 9 }, () => "Paid"));
    const { container, rerender } = render(table(all), { wrapper });

    rerender(table(all.slice(4)));
    expect(statusWidth(container)).toBe("188px");
    rerender(table(all.slice(6)));
    expect(statusWidth(container)).toBe("58px");
  });

  it("keeps its width while the table has no rows, and compares the next with the last there were", () => {
    const { container, rerender } = render(table(payments("Paid", "Refunded")), { wrapper });

    // The page is asked for again, and the host shows nothing meanwhile.
    rerender(table([]));
    expect(statusWidth(container)).toBe("88px");
    rerender(table(payments("Paid", "Paid")));
    expect(statusWidth(container)).toBe("88px");

    // Another page comes after the gap.
    rerender(table([]));
    rerender(table([{ id: "9", status: "Paid" }]));
    expect(statusWidth(container)).toBe("58px");
  });

  it("refits when the column definitions change under the same rows", () => {
    const { container, rerender } = render(translated({ paid: "Paid", refunded: "Refunded" }), { wrapper });

    expect(statusWidth(container)).toBe("88px");

    // A new language is new content, not a refresh: the column narrows to it.
    rerender(translated({ paid: "已付", refunded: "已退" }));
    expect(statusWidth(container)).toBe("58px");
  });

  it("leaves a column the user resized at the user's width", () => {
    const { container } = render(
      <DataTable columns={columns} columnSizing={{ status: 200 }} data={payments("Paid")} getRowId={row => row.id} />,
      { wrapper }
    );

    expect(statusWidth(container)).toBe("200px");
  });

  it("waits for a table with no layout to be laid out before it fits", () => {
    laidOut = false;

    const { container } = render(<DataTable columns={columns} data={payments("Refunded")} getRowId={row => row.id} />, { wrapper });

    // Hidden, every cell would measure zero: the column keeps its size meanwhile.
    expect(statusWidth(container)).toBe("140px");

    laidOut = true;
    observeResize();

    expect(statusWidth(container)).toBe("88px");
  });

  it("takes the fit that was due as a table hidden for a while is shown again, narrowing nothing its reader reads on", () => {
    const { container, rerender } = render(table(payments("Paid", "Refunded")), { wrapper });

    laidOut = false;
    rerender(table(payments("Paid", "Paid")));
    laidOut = true;
    observeResize();

    expect(statusWidth(container)).toBe("88px");
  });

  it("is owed the widths of another view that came while it was hidden, though its rows come again as it is shown", () => {
    const { container, rerender } = render(table(payments("Paid", "Refunded")), { wrapper });

    laidOut = false;
    rerender(table([{ id: "9", status: "Paid" }]));
    laidOut = true;
    rerender(table([{ id: "9", status: "Paid" }]));

    expect(statusWidth(container)).toBe("58px");
  });

  it("is owed them within an Activity too, which takes the table's elements away as it hides it", () => {
    const { container, rerender } = render(tab("visible", payments("Paid", "Refunded")), { wrapper });

    rerender(tab("hidden", payments("Paid", "Refunded")));
    rerender(tab("hidden", [{ id: "9", status: "Paid" }]));
    rerender(tab("visible", [{ id: "9", status: "Paid" }]));

    expect(statusWidth(container)).toBe("58px");
  });

  it("is the user's fit to take when the column does not ask for one", () => {
    const { container } = render(
      <DataTable columns={[{ ...columns[0]!, meta: {} }]} data={payments("Refunded")} getRowId={row => row.id} />,
      { wrapper }
    );

    expect(statusWidth(container)).toBe("140px");
  });
});

/**
 * Sixty payments of which the first four and the thirtieth are long, four of them in view, and a scroll
 * to one of them.
 */
function scrolledPayments() {
  const data = payments(...Array.from({ length: 60 }, (_, index) => index < 4 ? "Partially refunded" : index === 30 ? "Partially refunded twice" : "Paid"));

  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(layout.offsetHeight!.get!);

  const { container } = render(
    <DataTable
      columns={columns}
      data={data}
      getRowId={row => row.id}
      virtualizedRows={{ estimateHeight: ROW_HEIGHT, overscan: 0 }}
    />,
    { wrapper }
  );
  const viewport = container.querySelector<HTMLElement>("[data-scrollarea-viewport]")!;

  return {
    container,
    scrollTo: (index: number) => {
      viewport.scrollTop = index * ROW_HEIGHT;
      fireEvent.scroll(viewport);
    },
    drawn: () => [...container.querySelectorAll<HTMLElement>("[data-row-id]")].map(row => row.dataset.rowId)
  };
}

it("fits a window's rows as they are first drawn, not once a scroll would have settled", () => {
  // As the table mounts, its window has yet to be measured, and holds none of them.
  expect(statusWidth(scrolledPayments().container)).toBe("188px");
});

/**
 * Whether the header draws bars in its words' place.
 */
function headsAreBars(container: HTMLElement): boolean {
  return container.querySelector<HTMLElement>(":scope .ledger-root")!.dataset.skeletonHeader !== undefined;
}

describe("the heads of a table whose rows are on their way", () => {
  const amount: ColumnDef<Payment, any> = {
    accessorKey: "id",
    header: "No.",
    size: 80
  };

  function awaited(shown: Array<ColumnDef<Payment, any>>, data: Payment[], loading: boolean) {
    return <DataTable columns={shown} data={data} getRowId={row => row.id} loading={loading} />;
  }

  it("are bars until the first rows are read, where a column is as wide as its content", () => {
    const {
      container,
      rerender
    } = render(awaited([...columns, amount], [], true), { wrapper });

    expect(headsAreBars(container)).toBe(true);
    expect(screen.getByRole("columnheader", { name: "State" }), "each keeps its name").toBeDefined();

    rerender(awaited([...columns, amount], payments("Paid", "Refunded"), false));
    expect(headsAreBars(container)).toBe(false);
    expect(statusWidth(container)).toBe("88px");
  });

  it("are words where every column has its width without the rows", () => {
    const { container } = render(awaited([amount], [], true), { wrapper });

    expect(headsAreBars(container)).toBe(false);
  });

  it("are words once rows were read: the columns stay where these put them", () => {
    const { container, rerender } = render(awaited(columns, payments("Paid", "Refunded"), false), { wrapper });

    rerender(awaited(columns, [], true));
    expect(headsAreBars(container)).toBe(false);
  });

  it("are bars again where other columns are asked for before their rows", () => {
    const { container, rerender } = render(awaited(columns, payments("Paid", "Refunded"), false), { wrapper });

    rerender(awaited([{ ...columns[0]!, header: "Condition" }], [], true));
    expect(headsAreBars(container)).toBe(true);
  });

  it("are words over a table that turned out to have no rows", () => {
    const { container, rerender } = render(awaited(columns, [], true), { wrapper });

    rerender(awaited(columns, [], false));
    expect(headsAreBars(container)).toBe(false);
  });
});

describe("a web font that arrives", () => {
  it("has its text read again, and the columns follow it, narrower as well as wider", async () => {
    const arrive = webFonts();
    const { container } = render(table(payments("Paid", "Refunded")), { wrapper });

    expect(statusWidth(container)).toBe("88px");
    await arrive(8);
    expect(statusWidth(container)).toBe("72px");
    await arrive(12);
    expect(statusWidth(container)).toBe("104px");
  });

  it("only widens them once some of what they were read from was replaced", async () => {
    const arrive = webFonts();
    const { container, rerender } = render(table(payments("Paid", "Refunded")), { wrapper });

    // A poll: "Refunded" is no longer there to be read, and says nothing of the column's width now.
    rerender(table(payments("Paid", "Paid")));
    await arrive(8);
    expect(statusWidth(container)).toBe("88px");
    await arrive(18);
    expect(statusWidth(container)).toBe("98px");
  });

  describe("over a window of rows", () => {
    beforeEach(() => {
      vi.useFakeTimers();
      onTestFinished(() => {
        vi.useRealTimers();
      });
    });

    it("narrows no column under its reader, who has scrolled past what it was read from", async () => {
      const arrive = webFonts();
      const {
        container,
        scrollTo,
        drawn
      } = scrolledPayments();

      expect(statusWidth(container)).toBe("188px");
      scrollTo(10);
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(drawn()).not.toContain("0");

      // The characters of these rows bring in another piece of the face.
      await arrive(10);
      expect(statusWidth(container)).toBe("188px");
    });

    it("is read as the scroll that asked for it settles", async () => {
      const arrive = webFonts();
      const {
        container,
        scrollTo,
        drawn
      } = scrolledPayments();

      act(() => {
        vi.advanceTimersByTime(1000);
      });
      scrollTo(29);
      expect(drawn()).toContain("30");
      await arrive(10);
      expect(statusWidth(container)).toBe("188px");
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(statusWidth(container)).toBe("248px");
    });

    it("has the text of the first rows read again, though their widths are settling", async () => {
      const arrive = webFonts();
      const { container } = scrolledPayments();

      await arrive(8);
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(statusWidth(container)).toBe("152px");
    });
  });
});

interface Account {
  id: string;
  customer: string;
  branch: string;
}

/**
 * An account of each of `customers`, all of one branch.
 */
function accounts(...customers: string[]): Account[] {
  return customers.map(customer => {
    return {
      id: customer,
      customer,
      branch: "Main"
    };
  });
}

const SHIPPING = accounts("Northern Harbour Shipping");

function accountColumns(meta: ColumnDef<Account, any>["meta"]): Array<ColumnDef<Account, any>> {
  return ["customer", "branch"].map(key => {
    return {
      accessorKey: key,
      header: key === "customer" ? "Customer" : "Branch",
      minSize: 60,
      enableSorting: false,
      meta
    };
  });
}

/**
 * Columns that want their content, give way where the room runs short, and share what is left alike.
 */
const FLEXIBLE: ColumnDef<Account, any>["meta"] = {
  autosize: true,
  shrink: true,
  grow: true
};

function accountTable(columns: Array<ColumnDef<Account, any>>, data: Account[]) {
  return <DataTable columns={columns} data={data} getRowId={row => row.id} />;
}

/**
 * The width of the table's viewport, which jsdom gives none.
 */
function inViewport(width: number) {
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(width);
}

/**
 * The customer's and the branch's widths.
 */
function accountWidths(container: HTMLElement): readonly string[] {
  return [columnWidth(container, "customer"), columnWidth(container, "branch")];
}

/**
 * The customer's and the branch's widths as the table is first drawn in a viewport `width` wide.
 */
function drawnWidths(width: number, columns: Array<ColumnDef<Account, any>>, data = SHIPPING): readonly string[] {
  inViewport(width);

  return accountWidths(render(accountTable(columns, data), { wrapper }).container);
}

describe("a fitted column that shrinks and grows", () => {
  const flexible = accountColumns(FLEXIBLE);

  it("has the room its content needs before any is shared", () => {
    // "Northern Harbour Shipping" needs 258, "Branch" 68: they fit in 360, the 34 left shared alike.
    expect(drawnWidths(360, flexible)).toEqual(["275px", "85px"]);
  });

  it("gives way where the room runs short, down to its minimum, and then the table scrolls", () => {
    expect(drawnWidths(200, flexible)).toEqual(["132px", "68px"]);
    expect(drawnWidths(100, flexible)).toEqual(["60px", "60px"]);
    // The headers need 88 and 68, which is all the room there is and more.
    expect(drawnWidths(100, accountColumns({ ...FLEXIBLE, minSizeFromHeader: true }))).toEqual(["88px", "68px"]);
  });

  it("holds the names of one column before the one long branch of another", () => {
    const data = ["1", "2", "3", "4", "5"].map(id => {
      return {
        id,
        customer: "Northern Harbour Shipping",
        branch: id === "5" ? "Main Street, second floor" : "Main"
      };
    });

    // The names whole at 258, "Branch" at 68; the 34 left go to the long branch, and leave it cut.
    expect(drawnWidths(360, accountColumns({ ...FLEXIBLE, truncate: true }), data)).toEqual(["258px", "102px"]);
  });

  it("gives up its breathing room before the table scrolls, and no more of it than that takes", () => {
    const fitted = accountColumns({ autosize: true, grow: false });

    // They need 251 and 61, and stand at 258 and 68 where there is the room.
    expect(drawnWidths(320, fitted)).toEqual(["255px", "65px"]);
    expect(drawnWidths(311, fitted)).toEqual(["258px", "68px"]);
  });

  it("shares a new width of the viewport out with nothing measured again", () => {
    inViewport(200);

    const { container } = render(accountTable(flexible, SHIPPING), { wrapper });

    // What the cells would say of themselves now is not asked: only the viewport is.
    characterWidth = 20;
    inViewport(360);
    observeResize();

    expect(accountWidths(container)).toEqual(["275px", "85px"]);
  });
});

const FITTED = accountColumns({ autosize: true });

/**
 * The accounts in columns fitted to what they hold, those of `columnSizing` at the user's widths.
 */
function fittedTable(columnSizing: Record<string, number>, data: Account[]) {
  return <DataTable columns={FITTED} columnSizing={columnSizing} data={data} getRowId={row => row.id} />;
}

describe("a column the user gives a width", () => {
  it("leaves the others as they were measured, and is measured again once it is given back", () => {
    inViewport(100);

    // The same row again with a shorter name: the column stays as wide as it was.
    const renamed = SHIPPING.map(account => {
      return { ...account, customer: "Harbour" };
    });
    const { container, rerender } = render(fittedTable({}, SHIPPING), { wrapper });

    rerender(fittedTable({}, renamed));
    expect(accountWidths(container)).toEqual(["258px", "68px"]);

    rerender(fittedTable({ branch: 90 }, renamed));
    expect(accountWidths(container)).toEqual(["258px", "90px"]);

    rerender(fittedTable({}, renamed));
    expect(accountWidths(container)).toEqual(["258px", "68px"]);
  });

  it("leaves the columns before it where they stood through a while the table is hidden", () => {
    const shared = accountColumns({ autosize: true, grow: true });
    const sized = (columnSizing: Record<string, number>) => <DataTable columns={shared} columnSizing={columnSizing} data={SHIPPING} getRowId={row => row.id} />;
    inViewport(400);

    const { container, rerender } = render(sized({}), { wrapper });

    // "Northern Harbour Shipping" needs 258, "Branch" 68, and the 74 left are shared alike.
    expect(accountWidths(container)).toEqual(["295px", "105px"]);
    rerender(sized({ branch: 90 }));
    expect(accountWidths(container)).toEqual(["295px", "90px"]);

    laidOut = false;
    inViewport(0);
    observeResize();
    laidOut = true;
    inViewport(400);
    observeResize();

    expect(accountWidths(container)).toEqual(["295px", "90px"]);
  });

  it("leaves the columns before it where they stood as a web font arrives", async () => {
    const arrive = webFonts();
    const shared = accountColumns({ autosize: true, grow: true });
    const sized = (columnSizing: Record<string, number>) => <DataTable columns={shared} columnSizing={columnSizing} data={SHIPPING} getRowId={row => row.id} />;
    inViewport(400);

    const { container, rerender } = render(sized({}), { wrapper });

    rerender(sized({ branch: 90 }));
    // The name needs 233 now: given out anew, the room would leave it 310.
    await arrive(9);
    expect(accountWidths(container)).toEqual(["295px", "90px"]);
  });

  it("moves no column before it where it is the only one measured, and moves none once it is given back", () => {
    inViewport(600);

    const oneMeasured: Array<ColumnDef<Account, any>> = [
      {
        id: "first",
        accessorKey: "customer",
        size: 100
      },
      {
        id: "measured",
        accessorKey: "branch",
        header: "B",
        enableSorting: false,
        meta: { autosize: true }
      },
      {
        id: "last",
        accessorKey: "customer",
        size: 100
      }
    ];
    const sized = (columnSizing: Record<string, number>) => (
      <DataTable
        columnGrow
        columns={oneMeasured}
        columnSizing={columnSizing}
        data={SHIPPING}
        getRowId={row => row.id}
      />
    );
    const { container, rerender } = render(sized({}), { wrapper });
    const widths = () => oneMeasured.map(({ id }) => columnWidth(container, id!));

    // "Main" needs 48; the 352 left are shared alike, the remainder to the first.
    expect(widths()).toEqual(["218px", "165px", "217px"]);

    rerender(sized({ last: 60 }));
    rerender(sized({ last: 60, measured: 170 }));
    expect(widths()).toEqual(["218px", "170px", "60px"]);

    rerender(sized({ last: 60 }));
    expect(widths()).toEqual(["218px", "165px", "60px"]);
  });
});

describe("columnGrow", () => {
  const sized = accountColumns({}).map(column => {
    return { ...column, size: 100 };
  });

  it.each([
    // The branch has no width of its own.
    {
      columnGrow: undefined,
      columns: [sized[0]!, accountColumns({})[1]!],
      widths: ["100px", "300px"]
    },
    {
      columnGrow: undefined,
      columns: sized,
      widths: ["200px", "200px"]
    },
    {
      columnGrow: false,
      columns: sized,
      widths: ["100px", "100px"]
    },
    {
      columnGrow: true,
      columns: [sized[0]!, accountColumns({ grow: false })[1]!],
      widths: ["340px", "60px"]
    },
    {
      columnGrow: false,
      columns: [sized[0]!, accountColumns({ grow: true })[1]!],
      widths: ["100px", "300px"]
    }
  ])("$columnGrow is what each column does that does not say for itself", ({
    columnGrow,
    columns,
    widths
  }) => {
    inViewport(400);

    const { container } = render(
      <DataTable columnGrow={columnGrow} columns={columns} data={SHIPPING} getRowId={row => row.id} />,
      { wrapper }
    );

    expect(accountWidths(container)).toEqual(widths);
  });

  it.each([
    { selectionColumn: undefined, width: "24px" },
    { selectionColumn: { maxSize: 60, meta: { grow: true } }, width: "60px" }
  ])("leaves an injected column at the width of what it holds, unless its override grows: $width", ({ selectionColumn, width }) => {
    inViewport(400);

    const { container } = render(
      <DataTable
        columnGrow
        enableRowSelection
        columns={sized}
        data={SHIPPING}
        getRowId={row => row.id}
        selectionColumn={selectionColumn}
      />,
      { wrapper }
    );

    expect(columnWidth(container, "ledger_3a_select")).toBe(width);
  });
});

/**
 * The account's columns with no minimum of their own.
 */
function floored(meta: ColumnDef<Account, any>["meta"]): Array<ColumnDef<Account, any>> {
  return accountColumns(meta).map(column => {
    return { ...column, minSize: undefined };
  });
}

interface Rate {
  id: string;
  buying: string;
  selling: string;
}

describe("meta.minSizeFromContent", () => {
  it.each([
    { minSizeFromContent: true, widths: ["258px", "68px"] },
    { minSizeFromContent: 160, widths: ["160px", "68px"] },
    { minSizeFromContent: false, widths: ["80px", "80px"] }
  ])("is the widest cell, or that many pixels of it: $minSizeFromContent", ({ minSizeFromContent, widths }) => {
    // "Northern Harbour Shipping" needs 258 and "Branch" 68, which is past the room.
    expect(drawnWidths(100, floored({ minSizeFromContent }))).toEqual(widths);
  });

  it("holds whole the one name in five that stands out under the number, and leaves what is past it to the ellipsis", () => {
    const names = ["Harbour A", "Harbour B", "Harbour C", "Harbour D"];
    const columns = floored({
      autosize: true,
      truncate: true,
      shrink: true,
      minSizeFromContent: 160
    });

    // Four names need 98 and one 148: past the fence of a column that truncates, under the number.
    expect(drawnWidths(100, columns, accounts(...names, "Harbour East E"))).toEqual(["148px", "68px"]);
    expect(drawnWidths(100, columns, accounts(...names, "Northern Harbour Shipping"))).toEqual(["160px", "68px"]);
  });

  it("is bounded by a user's resize", () => {
    inViewport(100);

    const { container } = render(
      <DataTable columns={floored({ minSizeFromContent: 160 })} columnSizing={{ customer: 50 }} data={SHIPPING} getRowId={row => row.id} />,
      { wrapper }
    );

    expect(columnWidth(container, "customer")).toBe("50px");
  });
});

describe("injected columns", () => {
  it.each([
    { padding: 0, width: "40px" },
    { padding: 12, width: "64px" }
  ])("is as wide as what it holds between its cells' own inline padding of $padding", ({ padding, width }) => {
    const { container } = render(
      <DataTable
        enableRowSelection
        columns={columns}
        data={payments("Paid")}
        getRowId={row => row.id}
        selectionColumn={{ cell: () => <span>abcd</span> }}
        styles={{ selectionCell: { paddingInlineStart: padding, paddingInlineEnd: padding } }}
      />,
      { wrapper }
    );

    expect(columnWidth(container, "ledger_3a_select")).toBe(width);
  });

  it("is read from the first row that draws a control, since every row draws the same", () => {
    const { container } = render(
      <DataTable
        enableRowSelection
        columns={columns}
        data={payments("Paid", "Paid", "Paid")}
        getRowId={row => row.id}
        selectionColumn={{ cell: ({ row }) => row.index === 0 ? null : <span>{"ab".repeat(row.index)}</span> }}
      />,
      { wrapper }
    );

    expect(columnWidth(container, "ledger_3a_select")).toBe("20px");
  });

  it("holds the action target where none of its cells shows anything measured", () => {
    const { container } = render(<DataTable enableRowSelection columns={columns} data={payments("Paid")} getRowId={row => row.id} />, { wrapper });

    expect(columnWidth(container, "ledger_3a_select")).toBe("24px");
  });
});

const rateColumns: Array<ColumnDef<Rate, any>> = [
  {
    accessorKey: "buying",
    header: "Buying rate",
    size: 60,
    enableSorting: false
  },
  {
    accessorKey: "selling",
    header: "Selling rate",
    size: 60,
    enableSorting: false,
    meta: { minSizeFromHeader: false }
  }
];

const rates: Rate[] = [
  {
    id: "1",
    buying: "7.123456789012",
    selling: "7.1"
  }
];

describe("meta.minSizeFromHeader", () => {
  it("holds the column at its header, whatever its cells hold", () => {
    const { container } = render(
      <DataTable
        columns={[{ ...rateColumns[0]!, meta: { minSizeFromHeader: true } }]}
        data={rates}
        getRowId={row => row.id}
      />,
      { wrapper }
    );

    // "Buying rate" is 110 wide, plus 1px for rounding and 7px of breathing room; the 140-wide cell is the column's to clip.
    expect(columnWidth(container, "buying")).toBe("118px");
  });

  it.each([
    { columnMinSizeFromHeader: true, buying: "118px" },
    { columnMinSizeFromHeader: 90, buying: "90px" }
  ])("is the table's default for its columns, $columnMinSizeFromHeader, and a column's own word overrides it", ({ columnMinSizeFromHeader, buying }) => {
    const { container } = render(
      <DataTable columnMinSizeFromHeader={columnMinSizeFromHeader} columns={rateColumns} data={rates} getRowId={row => row.id} />,
      { wrapper }
    );

    expect(columnWidth(container, "buying")).toBe(buying);
    expect(columnWidth(container, "selling")).toBe("60px");
  });

  it("leaves the library's default as it was: a column that does not ask keeps its size", () => {
    const { container } = render(<DataTable columns={rateColumns} data={rates} getRowId={row => row.id} />, { wrapper });

    expect(columnWidth(container, "buying")).toBe("60px");
  });

  it("is bounded by a user's resize", () => {
    const { container } = render(
      <DataTable columnMinSizeFromHeader columns={rateColumns} columnSizing={{ buying: 70 }} data={rates} getRowId={row => row.id} />,
      { wrapper }
    );

    expect(columnWidth(container, "buying")).toBe("70px");
  });

  it("measures the header again once a web font has loaded", async () => {
    const arrive = webFonts();
    const { container } = render(
      <DataTable columnMinSizeFromHeader columns={rateColumns} data={rates} getRowId={row => row.id} />,
      { wrapper }
    );

    expect(columnWidth(container, "buying")).toBe("118px");

    // The face that loaded sets the label wider than the fallback did.
    await arrive(12);
    expect(columnWidth(container, "buying")).toBe("140px");
  });
});
