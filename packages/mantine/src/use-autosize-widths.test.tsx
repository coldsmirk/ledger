import type { ReactNode } from "react";

import type { ColumnDef } from "./types";

import { MantineProvider } from "@mantine/core";
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { DataTable } from "./data-table";

const ResizeObserverOriginal = ResizeObserver;

interface Payment {
  id: string;
  status: string;
}

let laidOut = true;
let characterWidth = 10;
let observers: Array<() => void> = [];

/**
 * jsdom lays nothing out. Every element here reports `characterWidth` pixels per character of its
 * text as its content width, and a box only while `laidOut` says the table has one.
 */
class LaidOutElement extends HTMLElement {
  override get scrollWidth(): number {
    return (this.textContent ?? "").length * characterWidth;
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

function translated(statuses: Record<string, string>) {
  return (
    <DataTable
      columns={[{ ...columns[0]!, cell: info => statuses[info.getValue<string>()] }]}
      data={payments("paid", "refunded")}
      getRowId={row => row.id}
    />
  );
}

function statusWidth(container: HTMLElement): string {
  return container.querySelector<HTMLElement>(":scope .ledger-root")!.style.getPropertyValue("--ledger-col-width-status");
}

describe("meta.autosize", () => {
  it("fits the column to its widest cell before the first paint", () => {
    const { container } = render(<DataTable columns={columns} data={payments("Paid", "Refunded")} getRowId={row => row.id} />, { wrapper });

    // "Refunded" is 80 wide, the header 50; the fit adds the 8px slack.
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
    act(() => {
      for (const observe of observers) {
        observe();
      }
    });

    expect(statusWidth(container)).toBe("88px");
  });

  it("is the user's fit to take when the column does not ask for one", () => {
    const { container } = render(
      <DataTable columns={[{ ...columns[0]!, meta: {} }]} data={payments("Refunded")} getRowId={row => row.id} />,
      { wrapper }
    );

    expect(statusWidth(container)).toBe("140px");
  });
});

interface Rate {
  id: string;
  buying: string;
  selling: string;
}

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

function columnWidth(container: HTMLElement, columnId: string): string {
  return container.querySelector<HTMLElement>(":scope .ledger-root")!.style.getPropertyValue(`--ledger-col-width-${columnId}`);
}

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

    // "Buying rate" is 110 wide, plus the 8px slack; the 140-wide cell is the column's to clip.
    expect(columnWidth(container, "buying")).toBe("118px");
  });

  it("is the table's default for its columns, and a column's own word overrides it", () => {
    const { container } = render(
      <DataTable columnMinSizeFromHeader columns={rateColumns} data={rates} getRowId={row => row.id} />,
      { wrapper }
    );

    expect(columnWidth(container, "buying")).toBe("118px");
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

  it("measures the header again once a web font has loaded", () => {
    const fonts = new EventTarget();

    // jsdom has no `FontFaceSet`; an event target stands in for the one event the table hears.
    Object.defineProperty(document, "fonts", { configurable: true, value: fonts });
    onTestFinished(() => {
      Reflect.deleteProperty(document, "fonts");
    });

    const { container } = render(
      <DataTable columnMinSizeFromHeader columns={rateColumns} data={rates} getRowId={row => row.id} />,
      { wrapper }
    );

    expect(columnWidth(container, "buying")).toBe("118px");

    // The face that loaded sets the label wider than the fallback did.
    characterWidth = 12;
    act(() => {
      fonts.dispatchEvent(new Event("loadingdone"));
    });

    expect(columnWidth(container, "buying")).toBe("140px");
  });
});
