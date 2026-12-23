import type { AutosizeExtent, AutosizeTarget } from "./column-autosize";

import { describe, expect, it } from "vitest";

import { fencedMax, measureColumnWidths, measuredWidth } from "./column-autosize";

describe("fencedMax", () => {
  it("is the widest value when nothing stands apart", () => {
    expect(fencedMax([120, 96, 104, 132, 110])).toBe(132);
  });

  it("leaves out a value past Tukey's upper fence", () => {
    // Q1 102.5, Q3 120, IQR 17.5: the fence stands at 146.25.
    expect(fencedMax([100, 100, 110, 120, 120, 640])).toBe(120);
  });

  it("fences a uniform set at its common value, so one long value among equals is the outlier", () => {
    expect(fencedMax([80, 80, 80, 80, 400])).toBe(80);
  });

  it("keeps every value of a set too small to have quartiles apart", () => {
    expect(fencedMax([90])).toBe(90);
    expect(fencedMax([90, 300])).toBe(300);
  });

  it("is zero for no values", () => {
    expect(fencedMax([])).toBe(0);
  });
});

describe("measuredWidth", () => {
  it("has breathing room over the least that cuts nothing, both up to the most that is asked of it", () => {
    expect(measuredWidth(100)).toEqual({ tight: 100, roomy: 107 });
    expect(measuredWidth(157, 160)).toEqual({ tight: 157, roomy: 160 });
    expect(measuredWidth(240, 160)).toEqual({ tight: 160, roomy: 160 });
  });
});

interface CellSpec {
  width: number;
  colSpan?: number;
  editing?: boolean;
}

/**
 * A rendered table skeleton whose cells report `width` as their content width when measured out of
 * layout (a block at `max-content`), and a column-wide 500 in place — the way a fixed table lays
 * every cell at its column's width.
 */
function renderTable(columns: Record<string, { header?: number; group?: number; body: CellSpec[]; footer?: number }>) {
  const main = document.createElement("div");
  const header = document.createElement("div");
  const body = document.createElement("table");
  const footer = document.createElement("div");

  main.className = "ledger-main";
  header.className = "ledger-header";
  body.className = "ledger-tbody";
  footer.className = "ledger-footer";
  main.append(header, body, footer);

  const cell = (tag: "th" | "td", columnId: string, width: number) => {
    const element = document.createElement(tag);

    element.dataset.ledgerColumnId = columnId;
    Object.defineProperty(element, "scrollWidth", {
      configurable: true,
      get: () => element.style.display === "block" && element.style.width === "max-content" ? width : 500
    });

    return element;
  };

  const headerCell = (columnId: string, width: number) => {
    const th = document.createElement("th");

    th.dataset.ledgerColumnId = columnId;
    Object.defineProperty(th, "scrollWidth", { configurable: true, value: width });
    header.append(th);
  };

  for (const [columnId, spec] of Object.entries(columns)) {
    // The empty cell a group's row draws above a column of no group, under the column's own id.
    if (spec.group !== undefined) {
      headerCell(columnId, spec.group);
    }

    if (spec.header !== undefined) {
      headerCell(columnId, spec.header);
    }

    for (const {
      width,
      colSpan,
      editing
    } of spec.body) {
      const td = cell("td", columnId, width);

      td.colSpan = colSpan ?? 1;

      if (editing) {
        td.dataset.editing = "true";
      }

      body.append(td);
    }

    if (spec.footer !== undefined) {
      footer.append(cell("td", columnId, spec.footer));
    }
  }

  document.body.append(main);

  return main;
}

function target(columnId: string, truncate = false, extent: AutosizeExtent = "content"): AutosizeTarget {
  return {
    columnId,
    extent,
    hasFilter: false,
    truncate
  };
}

/**
 * The width the typical content of each column measured in `main` needs.
 */
function contentWidths(main: HTMLElement, ...targets: AutosizeTarget[]): Record<string, number | undefined> {
  const measured = [...measureColumnWidths(main, targets)];

  return Object.fromEntries(measured.map(([columnId, { content }]) => [columnId, content?.typical]));
}

describe("measureColumnWidths", () => {
  it("measures every column in one pass, each by its widest cell and the pixel rounding may have taken", () => {
    const main = renderTable({
      status: { header: 52, body: [{ width: 40 }, { width: 76 }] },
      code: { header: 30, body: [{ width: 20 }] }
    });

    expect(contentWidths(main, target("status"), target("code"))).toEqual({ status: 77, code: 31 });
    main.remove();
  });

  it("fits a truncating column's body to its typical content but its header and footer whole", () => {
    const main = renderTable({
      note: {
        header: 60,
        body: [100, 100, 110, 120, 120, 640].map(width => {
          return { width };
        })
      },
      total: {
        header: 40,
        body: [80, 80, 80, 80, 400].map(width => {
          return { width };
        }),
        footer: 260
      }
    });

    expect(contentWidths(main, target("note", true), target("total", true))).toEqual({ note: 121, total: 261 });
    main.remove();
  });

  it("holds every cell of a column that does not truncate, an outlier included", () => {
    const main = renderTable({
      badge: {
        body: [80, 80, 80, 80, 400].map(width => {
          return { width };
        })
      }
    });

    expect(contentWidths(main, target("badge"))).toEqual({ badge: 401 });
    main.remove();
  });

  it("measures neither a spanning cell nor an editor", () => {
    const main = renderTable({
      name: { body: [{ width: 90 }, { width: 900, colSpan: 3 }, { width: 400, editing: true }] }
    });

    expect(contentWidths(main, target("name"))).toEqual({ name: 91 });
    main.remove();
  });

  it("measures a header target by its header alone, however wide its cells and footer", () => {
    const main = renderTable({
      rate: {
        header: 96,
        body: [{ width: 40 }, { width: 300 }],
        footer: 260
      },
      note: { body: [{ width: 300 }] }
    });

    expect(measureColumnWidths(main, [target("rate", false, "header"), target("note", false, "header")]).get("rate")?.header).toBe(97);
    expect(measureColumnWidths(main, [target("note", false, "header")]).size).toBe(0);
    main.remove();
  });

  it("measures a column's own header, never the empty cell a group's row draws above it", () => {
    const main = renderTable({
      name: {
        group: 640,
        header: 96,
        body: [{ width: 40 }]
      }
    });

    expect(measureColumnWidths(main, [target("name")]).get("name")).toEqual({ header: 97, content: { typical: 97, widest: 97 } });
    main.remove();
  });

  it("measures the table's own cells, none of a table one of its rows draws under the same names", () => {
    const main = renderTable({ name: { header: 52, body: [{ width: 40 }] } });

    main.querySelector("table")!.append(renderTable({
      name: {
        header: 260,
        body: [{ width: 400 }],
        footer: 300
      }
    }));

    expect(measureColumnWidths(main, [target("name")]).get("name")).toEqual({ header: 53, content: { typical: 53, widest: 53 } });
    main.remove();
  });

  it("tells a content target's header, its typical content and its widest apart", () => {
    const main = renderTable({
      name: {
        header: 96,
        body: [100, 100, 110, 120, 120, 640].map(width => {
          return { width };
        })
      },
      headless: { body: [{ width: 40 }] }
    });

    expect(measureColumnWidths(main, [target("name", true), target("headless")])).toEqual(new Map([
      [
        "name",
        { header: 97, content: { typical: 121, widest: 641 } }
      ],
      [
        "headless",
        { header: undefined, content: { typical: 41, widest: 41 } }
      ]
    ]));
    main.remove();
  });

  it("has no entry for a column with nothing rendered, and gives every cell its styles back", () => {
    const main = renderTable({ shown: { body: [{ width: 60 }] } });
    const cell = main.querySelector<HTMLElement>("td")!;

    cell.style.width = "12px";

    expect(contentWidths(main, target("shown"), target("windowed-out"))).toEqual({ shown: 61 });
    expect(cell.style.width).toBe("12px");
    expect(cell.style.display).toBe("");
    expect(cell.style.whiteSpace).toBe("");
    main.remove();
  });
});
