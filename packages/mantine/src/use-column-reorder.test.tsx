import type { ReactNode } from "react";

import type { DataTableLabels } from "./labels";
import type { ColumnDef, UseDataTableOptions } from "./types";

import { MantineProvider } from "@mantine/core";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DataTable } from "./data-table";
import { zhCN } from "./locales";
import { edgeScrollStep } from "./use-column-reorder";

interface Person {
  id: string;
  name: string;
  age: number;
}

const people: Person[] = [
  {
    id: "1",
    name: "Carol",
    age: 30
  }
];

const columns: Array<ColumnDef<Person, any>> = [
  { accessorKey: "name", header: "Name" },
  { accessorKey: "age", header: "Age" }
];

function wrapper({ children }: { children: ReactNode }) {
  return (
    <StrictMode>
      <MantineProvider>{children}</MantineProvider>
    </StrictMode>
  );
}

function renderReorderable(options?: {
  columns?: Array<ColumnDef<Person, any>>;
  labels?: Partial<DataTableLabels>;
  defaultColumnVisibility?: UseDataTableOptions<Person>["defaultColumnVisibility"];
  defaultColumnPinning?: UseDataTableOptions<Person>["defaultColumnPinning"];
}) {
  const onColumnOrderChange = vi.fn();
  const utils = render(
    <DataTable
      enableColumnOrdering
      columns={options?.columns ?? columns}
      data={people}
      defaultColumnPinning={options?.defaultColumnPinning}
      defaultColumnVisibility={options?.defaultColumnVisibility}
      getRowId={person => person.id}
      labels={options?.labels}
      onColumnOrderChange={onColumnOrderChange}
    />,
    { wrapper }
  );
  const header = (id: string) => utils.container.querySelector(`[data-ledger-column-id="${CSS.escape(id)}"]`) as HTMLElement;
  const announcer = () => utils.container.querySelector("[role=\"status\"]") as HTMLElement;
  const scroller = () => utils.container.querySelector(":scope .ledger-scroller [class*='viewport']") as HTMLElement;

  return {
    onColumnOrderChange,
    header,
    announcer,
    scroller,
    unmount: utils.unmount
  };
}

const threeColumns: Array<ColumnDef<Person, any>> = [
  ...columns,
  {
    id: "note",
    header: "Note",
    cell: () => null
  }
];

/**
 * Lays the body's scroller out as 300 px wide over 1000 px of columns, at the left of the page,
 * and answers the scroll it is given.
 */
function layOutScroller(viewport: HTMLElement): { scrollLeft: () => number } {
  let scrollLeft = 0;

  Object.defineProperties(viewport, {
    scrollWidth: { configurable: true, value: 1000 },
    clientWidth: { configurable: true, value: 300 },
    scrollLeft: {
      configurable: true,
      get: () => scrollLeft,
      set: (value: number) => {
        scrollLeft = value;
      }
    }
  });
  vi.spyOn(viewport, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({
    x: 0,
    y: 0,
    width: 300,
    height: 200
  }));

  return { scrollLeft: () => scrollLeft };
}

/**
 * The frames of the next `count` sixtieths of a second.
 */
function runFrames(count: number): void {
  act(() => {
    vi.advanceTimersByTime(count * 16);
  });
}

// jsdom lays nothing out, so the drop-target hit-test is stubbed to the header the test intends.
function stubHitTest(target: Element) {
  document.elementFromPoint = vi.fn(() => target);
}

// The release of a drag listens for its click for a moment: the clock is the test's, so one
// test's release never reaches the next test's click.
beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, "elementFromPoint");
});

describe("useColumnReorder", () => {
  it("commits a drag past the threshold onto the target's far side", () => {
    const { onColumnOrderChange, header } = renderReorderable();
    stubHitTest(header("age"));

    fireEvent.pointerDown(header("name"), { button: 0, clientX: 10 });
    fireEvent.pointerMove(document, { clientX: 60 });
    fireEvent.pointerUp(document);

    expect(onColumnOrderChange).toHaveBeenLastCalledWith(["age", "name"]);
  });

  it("drops at no head of another table, though its columns go by the same ids", () => {
    const { onColumnOrderChange, header } = renderReorderable();
    const other = renderReorderable();
    stubHitTest(other.header("age"));

    fireEvent.pointerDown(header("name"), { button: 0, clientX: 10 });
    fireEvent.pointerMove(document, { clientX: 60 });
    fireEvent.pointerUp(document);

    expect(onColumnOrderChange).not.toHaveBeenCalled();
    expect(other.onColumnOrderChange).not.toHaveBeenCalled();
  });

  it("abandons a canceled drag instead of committing it on the next pointerup", () => {
    const { onColumnOrderChange, header } = renderReorderable();
    stubHitTest(header("age"));

    fireEvent.pointerDown(header("name"), { button: 0, clientX: 10 });
    fireEvent.pointerMove(document, { clientX: 60 });
    fireEvent.pointerCancel(document);

    // The stray pointerup of a later, unrelated interaction must find no session to commit.
    fireEvent.pointerUp(document);
    expect(onColumnOrderChange).not.toHaveBeenCalled();

    // And no click suppression leaks onto the next real header interaction.
    fireEvent.click(screen.getByRole("button", { name: "Name" }));
    expect(header("name").getAttribute("aria-sort")).toBe("ascending");
  });

  it("swallows the click the release of a drag produces", () => {
    const { header } = renderReorderable();
    stubHitTest(header("name"));

    fireEvent.pointerDown(header("name"), { button: 0, clientX: 10 });
    fireEvent.pointerMove(document, { clientX: 60 });
    fireEvent.pointerUp(document);
    fireEvent.click(screen.getByRole("button", { name: "Name" }));

    expect(header("name").hasAttribute("aria-sort")).toBe(false);
  });

  it("leaves the next header click alone when the release of a drag produced none on a label", () => {
    const { header } = renderReorderable();
    stubHitTest(header("age"));

    // A press that ends on another header clicks their common ancestor, never a label.
    fireEvent.pointerDown(header("name"), { button: 0, clientX: 10 });
    fireEvent.pointerMove(document, { clientX: 60 });
    fireEvent.pointerUp(document);
    vi.runOnlyPendingTimers();

    fireEvent.click(screen.getByRole("button", { name: "Name" }));
    expect(header("name").getAttribute("aria-sort")).toBe("ascending");
  });

  it("gives a drag up on Escape, whose release commits nothing and still swallows its click", () => {
    const { onColumnOrderChange, header } = renderReorderable();
    stubHitTest(header("age"));

    fireEvent.pointerDown(header("name"), { button: 0, clientX: 10 });
    fireEvent.pointerMove(document, { clientX: 60 });
    expect(header("name").dataset.dragging).toBe("true");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(header("name").dataset.dragging).toBeUndefined();

    fireEvent.pointerMove(document, { clientX: 80 });
    fireEvent.pointerUp(document);
    fireEvent.click(screen.getByRole("button", { name: "Name" }));

    expect(onColumnOrderChange).not.toHaveBeenCalled();
    expect(header("name").hasAttribute("aria-sort")).toBe(false);
  });

  it("clears the text a press selected once it becomes a drag", () => {
    const { header } = renderReorderable();
    stubHitTest(header("age"));

    fireEvent.pointerDown(header("name"), { button: 0, clientX: 10 });
    getSelection()?.selectAllChildren(header("name"));
    fireEvent.pointerMove(document, { clientX: 60 });

    expect(getSelection()?.rangeCount).toBe(0);

    fireEvent.pointerUp(document);
  });

  it("ignores a nested pointerdown while a drag session is live", () => {
    const { header } = renderReorderable();
    const adds = vi.spyOn(globalThis, "addEventListener");
    const moveListeners = () => adds.mock.calls.filter(([type]) => type === "pointermove").length;

    fireEvent.pointerDown(header("name"), { button: 0, clientX: 10 });
    const afterFirst = moveListeners();

    fireEvent.pointerDown(header("name"), { button: 0, clientX: 10 });
    expect(moveListeners()).toBe(afterFirst);

    fireEvent.pointerUp(document);
  });

  it("refuses header drag from or onto a column declaring enableOrdering: false", () => {
    const onColumnOrderChange = vi.fn();
    const withActions: Array<ColumnDef<Person, any>> = [
      ...columns,
      {
        id: "actions",
        header: "Actions",
        enableOrdering: false,
        cell: () => null
      }
    ];
    const utils = render(
      <DataTable
        enableColumnOrdering
        columns={withActions}
        data={people}
        getRowId={person => person.id}
        onColumnOrderChange={onColumnOrderChange}
      />,
      { wrapper }
    );
    const header = (id: string) => utils.container.querySelector(`[data-ledger-column-id="${CSS.escape(id)}"]`) as HTMLElement;

    // Dragging the non-orderable column itself starts no reorder session.
    stubHitTest(header("name"));
    fireEvent.pointerDown(header("actions"), { button: 0, clientX: 10 });
    fireEvent.pointerMove(document, { clientX: 60 });
    fireEvent.pointerUp(document);
    expect(onColumnOrderChange).not.toHaveBeenCalled();

    // Dropping an orderable column onto the non-orderable column is ignored.
    stubHitTest(header("actions"));
    fireEvent.pointerDown(header("name"), { button: 0, clientX: 10 });
    fireEvent.pointerMove(document, { clientX: 60 });
    fireEvent.pointerUp(document);
    expect(onColumnOrderChange).not.toHaveBeenCalled();

    // Reordering the data columns keeps `actions` anchored at the trailing edge.
    stubHitTest(header("age"));
    fireEvent.pointerDown(header("name"), { button: 0, clientX: 10 });
    fireEvent.pointerMove(document, { clientX: 60 });
    fireEvent.pointerUp(document);
    expect(onColumnOrderChange).toHaveBeenLastCalledWith(["age", "name", "actions"]);
  });

  it.each([
    [
      "en",
      undefined,
      "Full name",
      ["Full name lifted, position 1 of 2", "Moved Full name to position 2 of 2", "Full name dropped at position 2 of 2"]
    ],
    [
      "zh-CN",
      zhCN,
      "姓名",
      ["已拿起“姓名”，位于第 1 位，共 2 项", "已将“姓名”移至第 2 位，共 2 项", "已放下“姓名”，现位于第 2 位，共 2 项"]
    ]
  ])("says each step of a drag in %s, naming the column by its header", (_locale, labels, title, expected) => {
    const named: Array<ColumnDef<Person, any>> = [
      {
        id: "col_full_name",
        accessorKey: "name",
        header: () => <span>{title}</span>,
        meta: { label: title }
      },
      { accessorKey: "age", header: "Age" }
    ];
    const { header, announcer } = renderReorderable({ columns: named, labels });
    const said: string[] = [];
    stubHitTest(header("col_full_name"));

    fireEvent.pointerDown(header("col_full_name"), { button: 0, clientX: 10 });
    fireEvent.pointerMove(document, { clientX: 16 });
    said.push(announcer().textContent);
    stubHitTest(header("age"));
    fireEvent.pointerMove(document, { clientX: 60 });
    said.push(announcer().textContent);
    fireEvent.pointerUp(document);
    said.push(announcer().textContent);

    expect(said).toEqual(expected);
  });

  it("says a drag given up on Escape put the column back at its place", () => {
    const { header, announcer } = renderReorderable();
    stubHitTest(header("age"));

    fireEvent.pointerDown(header("name"), { button: 0, clientX: 10 });
    fireEvent.pointerMove(document, { clientX: 60 });
    fireEvent.keyDown(document, { key: "Escape" });

    expect(announcer().textContent).toBe("Reorder canceled, Name returned to position 1");
    fireEvent.pointerUp(document);
  });

  it("says a drag the browser cancels put the column back at its place", () => {
    const { header, announcer } = renderReorderable();
    stubHitTest(header("age"));

    fireEvent.pointerDown(header("name"), { button: 0, clientX: 10 });
    fireEvent.pointerMove(document, { clientX: 60 });
    fireEvent.pointerCancel(document);

    expect(announcer().textContent).toBe("Reorder canceled, Name returned to position 1");
  });

  it("counts the columns shown, a hidden one keeping its slot in the order the drop edits", () => {
    const {
      onColumnOrderChange,
      header,
      announcer
    } = renderReorderable({
      columns: threeColumns,
      defaultColumnVisibility: { name: false }
    });
    const said: string[] = [];
    stubHitTest(header("age"));

    fireEvent.pointerDown(header("age"), { button: 0, clientX: 10 });
    fireEvent.pointerMove(document, { clientX: 16 });
    said.push(announcer().textContent);
    stubHitTest(header("note"));
    fireEvent.pointerMove(document, { clientX: 60 });
    said.push(announcer().textContent);
    fireEvent.pointerUp(document);
    said.push(announcer().textContent);

    expect(said).toEqual(["Age lifted, position 1 of 2", "Moved Age to position 2 of 2", "Age dropped at position 2 of 2"]);
    expect(onColumnOrderChange).toHaveBeenLastCalledWith(["name", "note", "age"]);
  });

  it("holds the page and commits a second drag as it did the first", () => {
    const { onColumnOrderChange, header } = renderReorderable();

    for (const [dragged, target, order] of [["name", "age", ["age", "name"]], ["age", "name", ["name", "age"]]] as const) {
      stubHitTest(header(target));
      fireEvent.pointerDown(header(dragged), { button: 0, clientX: 10 });
      fireEvent.pointerMove(document, { clientX: 60 });
      expect(document.body.dataset.ledgerDragging).toBe("");

      fireEvent.pointerUp(document);
      expect(document.body.dataset.ledgerDragging).toBeUndefined();
      expect(onColumnOrderChange).toHaveBeenLastCalledWith(order);
      vi.runOnlyPendingTimers();
    }
  });

  it("lets go of the page, its listeners and its frame when it unmounts mid-drag", () => {
    const {
      onColumnOrderChange,
      header,
      scroller,
      unmount
    } = renderReorderable({ columns: threeColumns });
    const scroll = layOutScroller(scroller());
    stubHitTest(header("age"));

    fireEvent.pointerDown(header("name"), { button: 0, clientX: 10 });
    fireEvent.pointerMove(document, { clientX: 295 });
    runFrames(1);
    unmount();
    const scrolledTo = scroll.scrollLeft();
    runFrames(4);
    fireEvent.pointerUp(document);

    expect(scrolledTo).toBeGreaterThan(0);
    expect(scroll.scrollLeft()).toBe(scrolledTo);
    expect(document.body.dataset.ledgerDragging).toBeUndefined();
    expect(onColumnOrderChange).not.toHaveBeenCalled();
  });

  it("holds the page while a drag runs, adding no style element", () => {
    const { header } = renderReorderable();
    const styles = document.querySelectorAll("style").length;
    stubHitTest(header("age"));

    fireEvent.pointerDown(header("name"), { button: 0, clientX: 10 });
    fireEvent.pointerMove(document, { clientX: 60 });

    expect(document.body.dataset.ledgerDragging).toBe("");
    expect(document.querySelectorAll("style")).toHaveLength(styles);

    fireEvent.pointerUp(document);

    expect(document.body.dataset.ledgerDragging).toBeUndefined();
  });

  it("leaves a touch that drifts during its hold to the page", () => {
    const { onColumnOrderChange, header } = renderReorderable();
    stubHitTest(header("age"));

    fireEvent.pointerDown(header("name"), {
      button: 0,
      clientX: 10,
      clientY: 10,
      pointerType: "touch"
    });
    fireEvent.pointerMove(document, {
      clientX: 25,
      clientY: 10,
      pointerType: "touch"
    });
    act(() => {
      vi.advanceTimersByTime(300);
    });
    fireEvent.pointerUp(document, { pointerType: "touch" });

    expect(header("name").dataset.dragging).toBeUndefined();
    expect(onColumnOrderChange).not.toHaveBeenCalled();
  });

  it("lifts a touch held still for 250 ms, and not before", () => {
    const { onColumnOrderChange, header } = renderReorderable();
    stubHitTest(header("age"));

    fireEvent.pointerDown(header("name"), {
      button: 0,
      clientX: 10,
      clientY: 10,
      pointerType: "touch"
    });
    act(() => {
      vi.advanceTimersByTime(249);
    });
    expect(header("name").dataset.dragging).toBeUndefined();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(header("name").dataset.dragging).toBe("true");

    fireEvent.pointerMove(document, {
      clientX: 60,
      clientY: 10,
      pointerType: "touch"
    });
    fireEvent.pointerUp(document, { pointerType: "touch" });
    expect(onColumnOrderChange).toHaveBeenLastCalledWith(["age", "name"]);
  });
});

/**
 * A drag of Name carried into the scroller's end band, where each frame scrolls it.
 */
function dragNameToTheEdge(options?: { defaultColumnPinning?: UseDataTableOptions<Person>["defaultColumnPinning"] }) {
  const reorderable = renderReorderable({ columns: threeColumns, ...options });
  const scroll = layOutScroller(reorderable.scroller());
  stubHitTest(reorderable.header("age"));

  fireEvent.pointerDown(reorderable.header("name"), { button: 0, clientX: 10 });
  fireEvent.pointerMove(document, { clientX: 295 });

  return { ...reorderable, scroll };
}

describe("a header drag near the scroller's edge", () => {
  it("aims again at the header a pointer held still comes over as the scroll moves it", () => {
    const { header, scroll } = dragNameToTheEdge();
    expect(header("age").dataset.dropSide).toBeDefined();

    // The scroll of the next frame brings Note under the pointer, which has not moved.
    stubHitTest(header("note"));
    runFrames(2);

    expect(scroll.scrollLeft()).toBeGreaterThan(0);
    expect(header("note").dataset.dropSide).toBeDefined();
    expect(header("age").dataset.dropSide).toBeUndefined();
    fireEvent.pointerUp(document);
  });

  it("scrolls along the center zone alone: a pinned zone stands still over the scroll", () => {
    const { scroll } = dragNameToTheEdge({ defaultColumnPinning: { start: ["name", "age"], end: [] } });

    runFrames(4);

    expect(scroll.scrollLeft()).toBe(0);
    fireEvent.pointerUp(document);
  });

  it.each([
    ["a drop", () => fireEvent.pointerUp(document)],
    ["Escape", () => fireEvent.keyDown(document, { key: "Escape" })],
    ["pointercancel", () => fireEvent.pointerCancel(document)]
  ])("stops scrolling once %s ends the drag", (_end, end) => {
    const { scroll } = dragNameToTheEdge();

    runFrames(1);
    end();
    const scrolledTo = scroll.scrollLeft();
    runFrames(4);
    fireEvent.pointerUp(document);

    expect(scrolledTo).toBeGreaterThan(0);
    expect(scroll.scrollLeft()).toBe(scrolledTo);
  });
});

describe("edgeScrollStep", () => {
  it.each([
    ["in the middle", 200, 0],
    ["at the start edge", 100, -12],
    ["halfway into the start band", 120, -6],
    ["halfway into the end band", 480, 6],
    ["past the end edge", 520, 12]
  ])("scrolls a 100–500 px scroller %s by %i px a frame", (_where, x, step) => {
    expect(edgeScrollStep(x, 100, 500)).toBe(step);
  });
});
