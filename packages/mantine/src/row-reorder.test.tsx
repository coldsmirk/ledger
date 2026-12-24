import type { ColumnDef, DataTableRowReorder, UseDataTableOptions } from "./types";

import { MantineProvider } from "@mantine/core";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { describe, expect, it, vi } from "vitest";

import { DataTable } from "./data-table";
import { zhCN } from "./locales";
import { pointerDropEdge } from "./row-reorder";

interface Item {
  id: string;
  name: string;
  stock: number;
}

const items: Item[] = [
  {
    id: "1",
    name: "Wireless Mouse",
    stock: 10
  },
  {
    id: "2",
    name: "Projector",
    stock: 20
  },
  {
    id: "3",
    name: "Webcam",
    stock: 30
  }
];

const getRowId = (item: Item) => item.id;

const columns: Array<ColumnDef<Item, any>> = [
  { accessorKey: "name", header: "Name" },
  { accessorKey: "stock", header: "Stock" }
];

function view(options: {
  onRowReorder?: (reorder: DataTableRowReorder<Item>) => void;
  enableRowOrdering?: boolean;
  enableRowPinning?: boolean;
  defaultRowPinning?: { top: string[]; bottom: string[] };
  defaultSorting?: Array<{ id: string; desc: boolean }>;
  getSubRows?: (item: Item) => Item[] | undefined;
  enableActiveRow?: boolean;
  defaultActiveRowId?: string;
  onActiveRowIdChange?: (id: string | null) => void;
}) {
  return (
    <StrictMode>
      <MantineProvider>
        <DataTable
          columns={columns}
          data={items}
          getRowId={getRowId}
          {...options}
          enableRowOrdering={options.enableRowOrdering ?? true}
        />
      </MantineProvider>
    </StrictMode>
  );
}

const handles = () => screen.queryAllByLabelText(/^Drag to reorder /) as HTMLButtonElement[];
const handle = (index: number) => handles()[index] as HTMLButtonElement;
const announcer = () => document.querySelector("[role=\"status\"]") as HTMLElement;
const rowOf = (element: HTMLElement) => element.closest("tr") as HTMLTableRowElement;

Element.prototype.scrollIntoView ??= () => undefined;

const FRAME_MS = 16;

/**
 * Advances the fake clock by `ms` a frame at a time, each inside `act`: a render a timer schedules
 * happens before the next frame, as in a browser, so a transition that mounts on the frame after
 * a delay has mounted. One `act` around the whole advance would flush that render only as it ends.
 */
function advanceByFrames(ms: number): void {
  for (let passed = 0; passed < ms; passed += FRAME_MS) {
    act(() => vi.advanceTimersByTime(FRAME_MS));
  }
}

/**
 * Past a Mantine tooltip's 500 ms `openDelay` and its transition's entry, on the fake clock: a
 * tooltip that would open is in the DOM by then.
 */
function passTooltipOpening(): void {
  advanceByFrames(700);
}

describe("row ordering gate", () => {
  it("injects one handle per row when the switch and the handler are both present", () => {
    render(view({ onRowReorder: vi.fn() }));

    expect(handles()).toHaveLength(3);
  });

  it("injects nothing without the handler — there is nowhere for a move to land", () => {
    render(view({}));

    expect(handles()).toHaveLength(0);
  });

  it("injects nothing while the switch is off", () => {
    render(view({ enableRowOrdering: false, onRowReorder: vi.fn() }));

    expect(handles()).toHaveLength(0);
  });

  it("injects nothing for tree data", () => {
    render(view({ getSubRows: () => undefined, onRowReorder: vi.fn() }));

    expect(handles()).toHaveLength(0);
  });

  it("gives pinned rows no handle — their order is pinning state, not data order", () => {
    render(view({
      defaultRowPinning: { bottom: ["3"], top: ["1"] },
      enableRowPinning: true,
      onRowReorder: vi.fn()
    }));

    expect(handles()).toHaveLength(1);
  });

  it("keeps every handle while enableRowPinning is off, whatever rowPinning holds", () => {
    render(view({ defaultRowPinning: { bottom: [], top: ["1"] }, onRowReorder: vi.fn() }));

    expect(handles()).toHaveLength(3);
  });

  it("disables the handles while sorting controls the visible order", () => {
    const onRowReorder = vi.fn();
    render(view({ defaultSorting: [{ desc: false, id: "name" }], onRowReorder }));

    const first = handle(0);
    expect(first.getAttribute("aria-disabled")).toBe("true");

    fireEvent.keyDown(first, { key: " " });
    expect(first.hasAttribute("aria-pressed")).toBe(false);
    fireEvent.keyDown(first, { key: " " });
    expect(onRowReorder).not.toHaveBeenCalled();
  });
});

describe("keyboard reordering", () => {
  it("lifts, steps, announces, and commits arrayMove indexes", () => {
    const onRowReorder = vi.fn();
    render(view({ onRowReorder }));

    const first = handle(0);
    fireEvent.keyDown(first, { key: " " });

    expect(first.getAttribute("aria-pressed")).toBe("true");
    expect(announcer().textContent).toBe("Wireless Mouse lifted, position 1 of 3");

    fireEvent.keyDown(first, { key: "ArrowDown" });

    // From rest the first step skips the no-op position: the row would land at index 1, shown
    // as "after Projector".
    expect(rowOf(handle(1)).dataset.dropSide).toBe("after");
    expect(announcer().textContent).toBe("Moved Wireless Mouse to position 2 of 3");

    fireEvent.keyDown(first, { key: " " });

    expect(onRowReorder).toHaveBeenCalledTimes(1);
    const reorder = onRowReorder.mock.calls[0]![0] as DataTableRowReorder<Item>;
    expect(reorder.fromIndex).toBe(0);
    expect(reorder.toIndex).toBe(1);
    expect(reorder.row.id).toBe("1");
    expect(first.hasAttribute("aria-pressed")).toBe(false);
    expect(announcer().textContent).toBe("Wireless Mouse dropped at position 2 of 3");
  });

  it("jumps to the edges with Home and End", () => {
    const onRowReorder = vi.fn();
    render(view({ onRowReorder }));

    const middle = handle(1);
    fireEvent.keyDown(middle, { key: " " });
    fireEvent.keyDown(middle, { key: "End" });

    expect(rowOf(handle(2)).dataset.dropSide).toBe("after");
    expect(announcer().textContent).toBe("Moved Projector to position 3 of 3");

    fireEvent.keyDown(middle, { key: "Home" });

    expect(rowOf(handle(0)).dataset.dropSide).toBe("before");
    expect(announcer().textContent).toBe("Moved Projector to position 1 of 3");

    fireEvent.keyDown(middle, { key: " " });

    const reorder = onRowReorder.mock.calls[0]![0] as DataTableRowReorder<Item>;
    expect(reorder.fromIndex).toBe(1);
    expect(reorder.toIndex).toBe(0);
  });

  it("stepping into the wall from the first row shows no target", () => {
    const onRowReorder = vi.fn();
    render(view({ onRowReorder }));

    const first = handle(0);
    fireEvent.keyDown(first, { key: " " });
    fireEvent.keyDown(first, { key: "ArrowUp" });

    expect(document.querySelector("[data-drop-side]")).toBeNull();

    // Dropping without a target is a drop back in place — announced, never committed.
    fireEvent.keyDown(first, { key: " " });
    expect(onRowReorder).not.toHaveBeenCalled();
    expect(announcer().textContent).toBe("Wireless Mouse dropped at position 1 of 3");
  });

  it("Escape cancels the lift without committing", () => {
    const onRowReorder = vi.fn();
    render(view({ onRowReorder }));

    const first = handle(0);
    fireEvent.keyDown(first, { key: " " });
    fireEvent.keyDown(first, { key: "ArrowDown" });
    fireEvent.keyDown(first, { key: "Escape" });

    expect(onRowReorder).not.toHaveBeenCalled();
    expect(document.querySelector("[data-drop-side]")).toBeNull();
    expect(first.hasAttribute("aria-pressed")).toBe(false);
    expect(announcer().textContent).toBe("Reorder canceled, Wireless Mouse returned to position 1");
  });

  it("focus leaving the handle abandons the lift", () => {
    const onRowReorder = vi.fn();
    render(view({ onRowReorder }));

    const first = handle(0);
    fireEvent.keyDown(first, { key: " " });
    fireEvent.blur(first);

    expect(onRowReorder).not.toHaveBeenCalled();
    expect(first.hasAttribute("aria-pressed")).toBe(false);
    expect(announcer().textContent).toBe("Reorder canceled, Wireless Mouse returned to position 1");
  });

  it("drops a lifted row on Tab, as the columns panel's grip does, the focus staying on the handle", () => {
    const onRowReorder = vi.fn();
    render(view({ onRowReorder }));

    const first = handle(0);
    first.focus();
    fireEvent.keyDown(first, { key: " " });
    fireEvent.keyDown(first, { key: "ArrowDown" });
    const tab = fireEvent.keyDown(first, { key: "Tab" });

    expect(tab).toBe(false);
    expect(onRowReorder).toHaveBeenCalledWith(expect.objectContaining({ fromIndex: 0, toIndex: 1 }));
    expect(announcer().textContent).toBe("Wireless Mouse dropped at position 2 of 3");
    expect(document.activeElement).toBe(first);
  });

  it("marks the row the keyboard lifted with its channel through data-dragging", () => {
    render(view({ onRowReorder: vi.fn() }));

    const first = handle(0);
    fireEvent.keyDown(first, { key: " " });

    expect(rowOf(first).dataset.dragging).toBe("keyboard");

    fireEvent.keyDown(first, { key: "Escape" });

    expect(rowOf(first).dataset.dragging).toBeUndefined();
  });

  it("uses getRowLabel for reorder announcements", () => {
    const onRowReorder = vi.fn();
    render(
      <StrictMode>
        <MantineProvider>
          <DataTable
            enableRowOrdering
            columns={columns}
            data={items}
            getRowId={getRowId}
            getRowLabel={row => `Line ${row.index + 1}`}
            onRowReorder={onRowReorder}
          />
        </MantineProvider>
      </StrictMode>
    );

    const first = handle(0);
    fireEvent.keyDown(first, { key: " " });
    expect(announcer().textContent).toBe("Line 1 lifted, position 1 of 3");

    fireEvent.keyDown(first, { key: "ArrowDown" });
    expect(announcer().textContent).toBe("Moved Line 1 to position 2 of 3");

    fireEvent.keyDown(first, { key: " " });
    expect(announcer().textContent).toBe("Line 1 dropped at position 2 of 3");
  });

  it("announces flat row reordering in zhCN without English defaults or raw IDs", () => {
    render(
      <StrictMode>
        <MantineProvider>
          <DataTable
            enableRowOrdering
            columns={columns}
            data={items}
            getRowId={getRowId}
            labels={zhCN}
            onRowReorder={vi.fn()}
          />
        </MantineProvider>
      </StrictMode>
    );

    const first = screen.getByLabelText(zhCN.reorderItem("Wireless Mouse")) as HTMLButtonElement;
    expect(first.getAttribute("aria-roledescription")).toBe(zhCN.dragRoleDescription);

    fireEvent.keyDown(first, { key: " " });
    expect(announcer().textContent).toBe("已拿起“Wireless Mouse”，位于第 1 位，共 3 项");

    fireEvent.keyDown(first, { key: "ArrowDown" });
    expect(announcer().textContent).toBe("已将“Wireless Mouse”移至第 2 位，共 3 项");

    fireEvent.keyDown(first, { key: "Escape" });
    expect(announcer().textContent).toBe("已取消移动，“Wireless Mouse”已回到第 1 位");

    fireEvent.keyDown(first, { key: " " });
    fireEvent.keyDown(first, { key: "ArrowDown" });
    fireEvent.keyDown(first, { key: " " });
    expect(announcer().textContent).toBe("已放下“Wireless Mouse”，现位于第 2 位，共 3 项");
  });

  it("announces tree row reordering in zhCN with relational placements through the shared table live region", () => {
    interface Node {
      id: string;
      name: string;
      children?: Node[];
    }

    const treeData: Node[] = [
      {
        id: "a",
        name: "内科",
        children: [{ id: "a1", name: "心内科" }]
      },
      { id: "b", name: "外科" }
    ];
    const treeColumns: Array<ColumnDef<Node, any>> = [{ accessorKey: "name", header: "科室" }];

    render(
      <StrictMode>
        <MantineProvider>
          <DataTable
            enableRowOrdering
            enableTreeRootDrop
            columns={treeColumns}
            data={treeData}
            defaultExpanded={{ a: true }}
            getRowId={node => node.id}
            getSubRows={node => node.children}
            labels={zhCN}
            onTreeRowDrop={vi.fn()}
          />
        </MantineProvider>
      </StrictMode>
    );

    const childHandle = screen.getByLabelText(zhCN.reorderItem("心内科")) as HTMLButtonElement;

    fireEvent.keyDown(childHandle, { key: " " });
    expect(announcer().textContent).toBe("已拿起“心内科”");

    fireEvent.keyDown(childHandle, { key: "Home" });
    expect(announcer().textContent).toBe("移至顶层");

    fireEvent.keyDown(childHandle, { key: "Escape" });
    expect(announcer().textContent).toBe("已取消移动");
  });

  it("never speaks [object Object] or row.id when the leading cell is an object or empty", () => {
    interface ReferenceRow {
      key: string;
      item: { id: string; title: string } | null;
    }

    const referenceRows: ReferenceRow[] = [
      { key: "opaque-row-key-a", item: { id: "rec-1", title: "Bolt" } },
      { key: "opaque-row-key-b", item: null }
    ];
    const referenceColumns: Array<ColumnDef<ReferenceRow, any>> = [
      {
        accessorKey: "item",
        header: "Item",
        cell: ({ getValue }) => (getValue() as { title: string } | null)?.title ?? "—"
      }
    ];

    render(
      <StrictMode>
        <MantineProvider>
          <DataTable
            enableRowOrdering
            columns={referenceColumns}
            data={referenceRows}
            getRowId={row => row.key}
            onRowReorder={vi.fn()}
          />
        </MantineProvider>
      </StrictMode>
    );

    const first = handle(0);
    fireEvent.keyDown(first, { key: " " });
    expect(announcer().textContent).toBe("Row 1 lifted, position 1 of 2");
    expect(announcer().textContent).not.toContain("[object Object]");
    expect(announcer().textContent).not.toContain("opaque-row-key");

    fireEvent.keyDown(first, { key: "ArrowDown" });
    expect(announcer().textContent).toBe("Moved Row 1 to position 2 of 2");

    fireEvent.keyDown(first, { key: " " });
    expect(announcer().textContent).toBe("Row 1 dropped at position 2 of 2");
  });

  it("steps among the rows shown when a pinned row stands apart, handing on indexes into data", () => {
    const onRowReorder = vi.fn<(reorder: DataTableRowReorder<Item>) => void>();
    render(view({
      defaultRowPinning: { bottom: [], top: ["1"] },
      enableRowPinning: true,
      onRowReorder
    }));

    // Projector and Webcam are the rows that move; Webcam lifts from the second place of two.
    const webcam = handle(1);
    fireEvent.keyDown(webcam, { key: " " });
    expect(announcer().textContent).toBe("Webcam lifted, position 2 of 2");

    fireEvent.keyDown(webcam, { key: "ArrowUp" });
    expect(announcer().textContent).toBe("Moved Webcam to position 1 of 2");

    fireEvent.keyDown(webcam, { key: " " });
    expect(onRowReorder).toHaveBeenCalledWith(expect.objectContaining({ fromIndex: 2, toIndex: 1 }));
  });
});

describe("the handle", () => {
  // Each case: what the table is given beyond its rows, and the names its handles carry, in the
  // consumer's own words for the grip.
  const namings: Array<[string, Partial<UseDataTableOptions<Item>>, string[]]> = [
    ["getRowLabel", { getRowLabel: row => `Item ${row.original.id}` }, ["Move Item 1", "Move Item 2", "Move Item 3"]],
    ["its leading cell", {}, ["Move Wireless Mouse", "Move Projector", "Move Webcam"]],
    [
      "its place among the rows shown, where its leading cell holds no text",
      {
        columns: [
          {
            id: "tags",
            accessorFn: item => { return { id: item.id }; },
            header: "Tags",
            cell: () => null
          },
          ...columns
        ]
      },
      ["Move Row 1", "Move Row 2", "Move Row 3"]
    ],
    [
      "its place among the rows shown, a row pinned above counted",
      {
        columns: [
          {
            id: "tags",
            accessorFn: item => { return { id: item.id }; },
            header: "Tags",
            cell: () => null
          },
          ...columns
        ],
        enableRowPinning: true,
        defaultRowPinning: { top: ["3"], bottom: [] }
      },
      ["Move Row 2", "Move Row 3"]
    ]
  ];

  it.each(namings)("names a handle by the row it moves: by %s", (_by, options, names) => {
    render(
      <StrictMode>
        <MantineProvider>
          <DataTable
            enableRowOrdering
            columns={columns}
            data={items}
            getRowId={getRowId}
            labels={{ reorderItem: item => `Move ${item}` }}
            onRowReorder={vi.fn()}
            {...options}
          />
        </MantineProvider>
      </StrictMode>
    );

    expect(screen.getAllByLabelText(/^Move /).map(handle => handle.getAttribute("aria-label"))).toEqual(names);
  });

  it("names a handle that can be dragged for assistive technology, with no tooltip to stand under the pointer", () => {
    render(view({ onRowReorder: vi.fn() }));

    const first = handle(0);
    const instructions = document.querySelector(`#${CSS.escape(first.getAttribute("aria-describedby") ?? "")}`);

    expect(first.getAttribute("aria-roledescription")).toBe("draggable");
    expect(instructions?.textContent).toContain("Press Space or Enter to lift");
    expect(first.hasAttribute("title")).toBe(false);

    vi.useFakeTimers();

    try {
      fireEvent.mouseEnter(first);
      fireEvent.focus(first);
      passTooltipOpening();

      // Under jsdom a tooltip carries an inline `display: none`: only a query that counts hidden
      // elements would find one.
      expect(screen.queryByRole("tooltip", { hidden: true })).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("says on a handle that cannot be dragged why, as its tooltip", () => {
    render(view({ defaultSorting: [{ desc: false, id: "name" }], onRowReorder: vi.fn() }));
    vi.useFakeTimers();

    try {
      fireEvent.mouseEnter(handle(0));
      passTooltipOpening();

      expect(screen.getByText("Clear sorting, filters, and grouping to reorder rows")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("the handles' place in the tab sequence", () => {
  it("puts every handle in the tab sequence where there is no current row: nothing else reaches it", () => {
    render(view({ onRowReorder: vi.fn() }));

    expect(handles().map(button => button.tabIndex)).toEqual([0, 0, 0]);
  });

  it("puts the current row's handle alone in the tab sequence, the body being the table's one stop", () => {
    render(view({
      onRowReorder: vi.fn(),
      enableActiveRow: true,
      defaultActiveRowId: "2"
    }));

    expect(handles().map(button => button.tabIndex)).toEqual([-1, 0, -1]);
  });

  it("puts no handle in the tab sequence before a row is current", () => {
    render(view({ onRowReorder: vi.fn(), enableActiveRow: true }));

    expect(handles().map(button => button.tabIndex)).toEqual([-1, -1, -1]);
  });

  it("makes a handle's row current as the handle takes the focus, and moves the stop with it", () => {
    const onActiveRowIdChange = vi.fn();
    render(view({
      onRowReorder: vi.fn(),
      enableActiveRow: true,
      defaultActiveRowId: "1",
      onActiveRowIdChange
    }));

    fireEvent.focus(handle(2));

    expect(onActiveRowIdChange).toHaveBeenLastCalledWith("3");
    expect(handles().map(button => button.tabIndex)).toEqual([-1, -1, 0]);
  });
});

function band(top: number, bottom: number) {
  return { bottom, top };
}

const measure = (row: { top: number; bottom: number }) => row;

describe("pointerDropEdge", () => {
  const rows = [band(0, 40), band(40, 80), band(80, 120)];

  it("splits a row at its midline", () => {
    expect(pointerDropEdge(rows, measure, 10)).toEqual({ row: rows[0], side: "before" });
    expect(pointerDropEdge(rows, measure, 30)).toEqual({ row: rows[0], side: "after" });
  });

  it("reads above every row as before the first and below every row as after the last", () => {
    expect(pointerDropEdge(rows, measure, -5)).toEqual({ row: rows[0], side: "before" });
    expect(pointerDropEdge(rows, measure, 500)).toEqual({ row: rows[2], side: "after" });
  });

  it("gives the gap between two rows to the row above", () => {
    const gapped = [band(0, 40), band(60, 100)];

    expect(pointerDropEdge(gapped, measure, 50)).toEqual({ row: gapped[0], side: "after" });
  });

  it("never lands on a zero-height row", () => {
    const collapsed = [band(0, 40), band(40, 40), band(40, 80)];

    expect(pointerDropEdge(collapsed, measure, 41)).toEqual({ row: collapsed[2], side: "before" });
    expect(pointerDropEdge([band(0, 0)], measure, 10)).toBeNull();
  });
});

describe("pointer reordering", () => {
  const pointer = {
    isPrimary: true,
    pointerId: 1,
    pointerType: "mouse"
  };

  function pressAndMove(row: number): void {
    fireEvent.pointerDown(handle(row), {
      ...pointer,
      button: 0,
      clientX: 10,
      clientY: 10
    });
    fireEvent.pointerMove(document, {
      ...pointer,
      clientX: 10,
      clientY: 30
    });
  }

  function release(): void {
    fireEvent.pointerUp(document, {
      ...pointer,
      clientX: 10,
      clientY: 30
    });
  }

  it("holds the page while a row drag runs, adding no style element", async () => {
    render(view({ onRowReorder: vi.fn() }));
    const styles = document.querySelectorAll("style").length;

    pressAndMove(0);
    await waitFor(() => expect(document.body.dataset.ledgerDragging).toBe(""));
    expect(document.querySelectorAll("style")).toHaveLength(styles);

    release();
    await waitFor(() => expect(document.body.dataset.ledgerDragging).toBeUndefined());
  });

  it("says a row drag's lift and its drop", async () => {
    render(view({ onRowReorder: vi.fn() }));

    pressAndMove(0);
    await waitFor(() => expect(announcer().textContent).toBe("Wireless Mouse lifted, position 1 of 3"));

    release();
    await waitFor(() => expect(announcer().textContent).toBe("Wireless Mouse dropped at position 1 of 3"));
  });

  it("holds the page through a second drag as it did the first", async () => {
    render(view({ onRowReorder: vi.fn() }));

    for (const row of [0, 1]) {
      pressAndMove(row);
      await waitFor(() => expect(document.body.dataset.ledgerDragging).toBe(""));

      release();
      await waitFor(() => expect(document.body.dataset.ledgerDragging).toBeUndefined());
    }
  });

  it("lets the page go when the table unmounts mid-drag", async () => {
    const { unmount } = render(view({ onRowReorder: vi.fn() }));

    pressAndMove(0);
    await waitFor(() => expect(document.body.dataset.ledgerDragging).toBe(""));
    unmount();

    expect(document.body.dataset.ledgerDragging).toBeUndefined();
  });
});
