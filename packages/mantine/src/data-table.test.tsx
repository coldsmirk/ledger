import type { ReactNode } from "react";

import type { ColumnDef, DataTableHandle } from "./types";

import { MantineProvider } from "@mantine/core";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { createRef, StrictMode } from "react";
import { createPortal } from "react-dom";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { DataTable } from "./data-table";
import { resolveVirtualDisplayIndex } from "./display-snapshot";
import { textEditor } from "./editors";
import { defaultLabels } from "./labels";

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
  },
  {
    id: "2",
    name: "Alice",
    age: 25
  },
  {
    id: "3",
    name: "Bob",
    age: 40
  }
];

const columns: Array<ColumnDef<Person, any>> = [
  { accessorKey: "name", header: "Name" },
  { accessorKey: "age", header: "Age" }
];

const getRowId = (person: Person) => person.id;

// StrictMode mirrors real applications: its simulated unmounts caught a live editor bug once.
function wrapper({ children }: { children: ReactNode }) {
  return (
    <StrictMode>
      <MantineProvider>{children}</MantineProvider>
    </StrictMode>
  );
}

/**
 * The widths of the blocks `pinning` pins at the start and at the end, and that of the name's column.
 */
function pinnedWidths(pinning: { start: string[]; end: string[] }): string[] {
  const { container } = render(
    <DataTable columns={columns} data={people} defaultColumnPinning={pinning} getRowId={getRowId} />,
    { wrapper }
  );
  const { style } = container.querySelector<HTMLElement>(".ledger-root")!;

  return ["--ledger-pinned-start-width", "--ledger-pinned-end-width", "--ledger-col-width-name"].map(name => style.getPropertyValue(name));
}

describe("DataTable", () => {
  it("renders rows under the kebab-case class contract with parity attributes", () => {
    const { container } = render(
      <DataTable striped columns={columns} data={people} getRowId={getRowId} />,
      { wrapper }
    );

    expect(container.querySelector(".ledger-root")).toBeTruthy();
    expect(container.querySelector<HTMLElement>(".ledger-root")?.dataset.striped).toBe("odd");
    expect(container.querySelectorAll(":scope .ledger-tbody .ledger-row")).toHaveLength(3);
    expect(container.querySelector<HTMLElement>("[data-row-id=\"1\"]")?.dataset.parity).toBe("odd");
    expect(container.querySelector<HTMLElement>("[data-row-id=\"2\"]")?.dataset.parity).toBe("even");
  });

  it("cycles aria-sort through header clicks", () => {
    const { container } = render(<DataTable columns={columns} data={people} getRowId={getRowId} />, {
      wrapper
    });

    const headerButton = screen.getByRole("button", { name: "Name" });
    const th = container.querySelector("[data-ledger-column-id=\"name\"]");

    // Regression: the sort control must be a NATIVE button — Mantine's UnstyledButton carries
    // an unlayered font-size that defeats the layered `font: inherit` on the header label.
    expect(headerButton.className).not.toContain("mantine-focus-auto");

    fireEvent.click(headerButton);
    expect(th?.getAttribute("aria-sort")).toBe("ascending");

    fireEvent.click(headerButton);
    expect(th?.getAttribute("aria-sort")).toBe("descending");

    fireEvent.click(headerButton);
    expect(th?.getAttribute("aria-sort")).toBeNull();
  });

  it("shows the empty state and the loading skeletons", () => {
    const { container, rerender } = render(
      <DataTable columns={columns} data={[]} getRowId={getRowId} />,
      { wrapper }
    );

    // The default is a rich Mantine EmptyState overlaid on the body region (data-empty scopes
    // the region's min-height floor).
    expect(container.querySelector<HTMLElement>(".ledger-root")?.dataset.empty).toBe("true");
    expect(container.querySelector(":scope .ledger-empty .mantine-EmptyState-root")).toBeTruthy();
    expect(screen.getByText("No data")).toBeTruthy();
    // A table owns only rows: the panel is the one cell of a row spanning every column, its
    // live region inside the cell.
    const status = screen.getByRole("status");
    const cell = status.closest(".ledger-empty") as HTMLElement;
    expect(cell.getAttribute("role")).toBe("cell");
    expect(cell.getAttribute("aria-colspan")).toBe("2");
    expect(cell.parentElement?.getAttribute("role")).toBe("row");

    rerender(<DataTable columns={columns} data={[]} emptyState="nothing here" getRowId={getRowId} />);

    expect(screen.getByText("nothing here")).toBeTruthy();
    expect(container.querySelector(":scope .mantine-EmptyState-root")).toBeNull();

    rerender(<DataTable loading columns={columns} data={[]} getRowId={getRowId} />);

    expect(screen.queryByText("nothing here")).toBeNull();
    expect(document.querySelectorAll(".ledger-tbody .ledger-row").length).toBeGreaterThan(0);
  });

  it("shows no-results instead of no-data while a filter is active", () => {
    const filtered = render(
      <DataTable
        enableGlobalFilter
        columns={columns}
        data={people}
        defaultGlobalFilter="zzz-no-match"
        getRowId={getRowId}
      />,
      { wrapper }
    );

    expect(screen.getByText("No matching records")).toBeTruthy();
    filtered.unmount();

    render(<DataTable columns={columns} data={[]} getRowId={getRowId} />, { wrapper });

    expect(screen.getByText("No data")).toBeTruthy();
  });

  it("names the ARIA table itself, leaving the root wrapper anonymous", () => {
    const { container } = render(
      <DataTable aria-label="People" columns={columns} data={people} getRowId={getRowId} />,
      { wrapper }
    );

    expect(screen.getByRole("table", { name: "People" }).className).toContain("ledger-main");
    expect(container.querySelector<HTMLElement>(":scope .ledger-root")?.getAttribute("aria-label")).toBeNull();
  });

  it("renders the error panel over stale rows and wires the retry button", () => {
    const onRetry = vi.fn();
    const { container } = render(
      <DataTable error columns={columns} data={people} getRowId={getRowId} onRetry={onRetry} />,
      { wrapper }
    );

    expect(screen.getByText("Couldn't load data")).toBeTruthy();
    // Stale rows stay mounted beneath the scrim.
    expect(container.querySelectorAll(":scope .ledger-tbody .ledger-row")).toHaveLength(3);
    expect(container.querySelector(":scope .ledger-empty[data-variant=\"error\"][data-over-rows]")).toBeTruthy();
    expect(screen.getByRole("alert").closest(".ledger-empty")?.getAttribute("role")).toBe("cell");

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("numbers the error panel's row after the body's last under virtualized rows", () => {
    const { container } = render(
      <DataTable error virtualizedRows columns={columns} data={people} getRowId={getRowId} />,
      { wrapper }
    );

    // One header row, three body rows, then the panel's row: the count matches the DOM.
    expect(screen.getByRole("table").getAttribute("aria-rowcount")).toBe("5");
    expect(container.querySelector(":scope .ledger-empty")?.parentElement?.getAttribute("aria-rowindex")).toBe("5");
  });

  it("replaces the trailing loader with the load-more error row and retries onEndReached", () => {
    const onEndReached = vi.fn();
    const { container } = render(
      <DataTable
        loadMoreError
        columns={columns}
        data={people}
        getRowId={getRowId}
        onEndReached={onEndReached}
      />,
      { wrapper }
    );

    const alert = screen.getByRole("alert");

    expect(alert.textContent).toBe("Couldn't load more rows");
    // The alert rides inside the cell — announcing it must not cost the row its only cell.
    expect(container.querySelector(":scope .ledger-loader-row [role=\"cell\"]")?.contains(alert)).toBe(true);

    // Message and button share one flex line. Left as inline boxes they align on the baseline,
    // which never quite centres a text run against a button — and drifts whenever either
    // changes height.
    const line = container.querySelector(":scope .ledger-loader-row-content");
    const retry = screen.getByRole("button", { name: "Retry" });
    expect(line?.contains(alert)).toBe(true);
    expect(line?.contains(retry)).toBe(true);

    fireEvent.click(retry);
    expect(onEndReached).toHaveBeenCalledTimes(1);
  });

  it("tracks the active row from clicks and the viewport keyboard", () => {
    // jsdom has no scrollIntoView; the keyboard path calls it after each move.
    Element.prototype.scrollIntoView ??= () => undefined;

    const onActiveRowIdChange = vi.fn();
    const onRowActivate = vi.fn();
    const onRowClick = vi.fn();
    const { container } = render(
      <DataTable
        enableActiveRow
        columns={columns}
        data={people}
        getRowId={getRowId}
        onActiveRowIdChange={onActiveRowIdChange}
        onRowActivate={onRowActivate}
        onRowClick={onRowClick}
      />,
      { wrapper }
    );

    const rowFor = (id: string) => container.querySelector<HTMLElement>(`:scope [data-row-id="${CSS.escape(id)}"]`);

    fireEvent.click(rowFor("2")?.querySelector(":scope td") as Element);
    expect(rowFor("2")?.dataset.active).toBe("true");
    expect(onActiveRowIdChange).toHaveBeenLastCalledWith("2");
    // A click is both — the literal event and an activation.
    expect(onRowClick).toHaveBeenCalledTimes(1);
    expect(onRowActivate).toHaveBeenCalledTimes(1);

    const viewport = container.querySelector(":scope .ledger-scroller [tabindex=\"0\"]") as HTMLElement;
    expect(viewport).toBeTruthy();

    fireEvent.keyDown(viewport, { key: "ArrowDown" });
    expect(rowFor("3")?.dataset.active).toBe("true");
    expect(rowFor("2")?.dataset.active).toBeUndefined();

    fireEvent.keyDown(viewport, { key: "Home" });
    expect(rowFor("1")?.dataset.active).toBe("true");

    onRowClick.mockClear();
    onRowActivate.mockClear();
    fireEvent.keyDown(viewport, { key: "Enter" });
    expect((onRowActivate.mock.calls[0]?.[0] as { id: string }).id).toBe("1");
    // Enter is not a click: the pointer-only handler must never see a synthesized MouseEvent.
    expect(onRowClick).not.toHaveBeenCalled();
    expect((onRowActivate.mock.calls[0]?.[1] as { type: string }).type).toBe("keydown");
  });

  it("leaves a click on a control inside a row, or in a portal opened from one, to that control", () => {
    const onActiveRowIdChange = vi.fn();
    const onRowActivate = vi.fn();
    const onRowClick = vi.fn();
    const onRowContextMenu = vi.fn();
    const onRowDoubleClick = vi.fn();
    const withControls: Array<ColumnDef<Person, any>> = [
      ...columns,
      {
        id: "actions",
        header: "Actions",
        cell: ({ row }) => (
          <span>
            <a href={`#person-${row.id}`}>Open</a>
            <button type="button">Edit</button>
            <span role="menuitem" tabIndex={-1}>Archive</span>
            {createPortal(<button type="button">{`Menu item ${row.id}`}</button>, document.body)}
          </span>
        )
      }
    ];
    const { container } = render(
      <DataTable
        enableActiveRow
        columns={withControls}
        data={people}
        getRowId={getRowId}
        onActiveRowIdChange={onActiveRowIdChange}
        onRowActivate={onRowActivate}
        onRowClick={onRowClick}
        onRowContextMenu={onRowContextMenu}
        onRowDoubleClick={onRowDoubleClick}
      />,
      { wrapper }
    );

    const controls = [
      screen.getAllByRole("link", { name: "Open" })[0],
      screen.getAllByRole("button", { name: "Edit" })[0],
      screen.getAllByRole("menuitem", { name: "Archive" })[0],
      // Outside the row's DOM, yet React bubbles its click through the cell that rendered it.
      screen.getByRole("button", { name: "Menu item 1" })
    ] as HTMLElement[];

    for (const control of controls) {
      fireEvent.click(control);
      fireEvent.contextMenu(control);
      fireEvent.doubleClick(control);
    }

    expect(onRowClick).not.toHaveBeenCalled();
    expect(onRowActivate).not.toHaveBeenCalled();
    expect(onRowContextMenu).not.toHaveBeenCalled();
    expect(onRowDoubleClick).not.toHaveBeenCalled();
    expect(onActiveRowIdChange).not.toHaveBeenCalled();

    // The rest of the row is still the row's.
    fireEvent.click(screen.getByText("Carol"));
    expect(onRowClick).toHaveBeenCalledTimes(1);
    expect(onRowActivate).toHaveBeenCalledTimes(1);
    expect(onActiveRowIdChange).toHaveBeenLastCalledWith("1");

    // A key pressed in a portal opened from a cell is the portal's: the cursor stays put.
    const viewport = container.querySelector(":scope .ledger-scroller [tabindex=\"0\"]") as HTMLElement;
    expect(viewport).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("button", { name: "Menu item 1" }), { key: "ArrowDown" });
    expect(onActiveRowIdChange).toHaveBeenCalledTimes(1);
  });

  it("does not take the click that ends a text selection in a row for a click on the row", () => {
    const onRowActivate = vi.fn();
    const onRowClick = vi.fn();
    const onRowContextMenu = vi.fn();
    const onRowDoubleClick = vi.fn();

    render(
      <DataTable
        columns={columns}
        data={people}
        getRowId={getRowId}
        onRowActivate={onRowActivate}
        onRowClick={onRowClick}
        onRowContextMenu={onRowContextMenu}
        onRowDoubleClick={onRowDoubleClick}
      />,
      { wrapper }
    );

    const name = screen.getByText("Carol");
    const selection = document.getSelection() as Selection;

    // Dragged across "Carol": the release selected text, it chose no row — nor does the menu
    // opened over the selection, which is for copying it.
    selection.selectAllChildren(name);
    fireEvent.click(name);
    fireEvent.contextMenu(name);
    expect(onRowClick).not.toHaveBeenCalled();
    expect(onRowActivate).not.toHaveBeenCalled();
    expect(onRowContextMenu).not.toHaveBeenCalled();

    // A double-click selects the word it lands on as its own effect; it is still the row's.
    fireEvent.doubleClick(name);
    expect(onRowDoubleClick).toHaveBeenCalledTimes(1);

    // A selection elsewhere on the page is not this row's.
    selection.selectAllChildren(screen.getByText("Alice"));
    fireEvent.click(name);
    expect(onRowClick).toHaveBeenCalledTimes(1);

    selection.removeAllRanges();
    fireEvent.click(name);
    expect(onRowClick).toHaveBeenCalledTimes(2);
    expect(onRowActivate).toHaveBeenCalledTimes(2);
  });

  it("keeps the rows enableActiveRow's predicate rejects out of the cursor's reach and out of activation", () => {
    Element.prototype.scrollIntoView ??= () => undefined;

    const onActiveRowIdChange = vi.fn();
    const onRowActivate = vi.fn();
    const crew: Person[] = [
      ...people,
      {
        id: "4",
        name: "Dan",
        age: 50
      }
    ];
    const { container } = render(
      <DataTable
        columns={columns}
        data={crew}
        // Rows 1 and 4, the edges, cannot be current.
        enableActiveRow={row => row.id !== "1" && row.id !== "4"}
        getRowId={getRowId}
        onActiveRowIdChange={onActiveRowIdChange}
        onRowActivate={onRowActivate}
      />,
      { wrapper }
    );

    const rowFor = (id: string) => container.querySelector<HTMLElement>(`:scope [data-row-id="${CSS.escape(id)}"]`) as HTMLElement;
    const viewport = container.querySelector(":scope .ledger-scroller [tabindex=\"0\"]") as HTMLElement;

    // Entering the rows lands on the first that can be current; the keys never stop on the others.
    fireEvent.keyDown(viewport, { key: "ArrowDown" });
    expect(onActiveRowIdChange).toHaveBeenLastCalledWith("2");
    fireEvent.keyDown(viewport, { key: "End" });
    expect(onActiveRowIdChange).toHaveBeenLastCalledWith("3");
    fireEvent.keyDown(viewport, { key: "ArrowDown" });
    expect(rowFor("3").dataset.active).toBe("true");
    fireEvent.keyDown(viewport, { key: "Home" });
    expect(onActiveRowIdChange).toHaveBeenLastCalledWith("2");
    fireEvent.keyDown(viewport, { key: "ArrowUp" });
    expect(rowFor("2").dataset.active).toBe("true");

    // A click on a rejected row neither moves the cursor nor activates it, so it reads as inert.
    const moves = onActiveRowIdChange.mock.calls.length;
    fireEvent.click(rowFor("4").querySelector(":scope td") as Element);
    expect(onActiveRowIdChange).toHaveBeenCalledTimes(moves);
    expect(onRowActivate).not.toHaveBeenCalled();
    expect(rowFor("4").dataset.clickable).toBeUndefined();
    expect(rowFor("3").dataset.clickable).toBe("true");

    fireEvent.click(rowFor("3").querySelector(":scope td") as Element);
    expect(onRowActivate).toHaveBeenCalledTimes(1);
    expect(rowFor("3").dataset.active).toBe("true");
  });

  it("still fires the literal onRowClick on a row the predicate rejects, but never activates it by Enter", () => {
    const onRowActivate = vi.fn();
    const onRowClick = vi.fn();
    const { container } = render(
      <DataTable
        activeRowId="1"
        columns={columns}
        data={people}
        enableActiveRow={row => row.id !== "1"}
        getRowId={getRowId}
        onRowActivate={onRowActivate}
        onRowClick={onRowClick}
      />,
      { wrapper }
    );

    const row = container.querySelector<HTMLElement>(":scope [data-row-id=\"1\"]") as HTMLElement;

    // A click is a click: the pointer-only handler sees it, the activation does not happen.
    fireEvent.click(row.querySelector(":scope td") as Element);
    expect(onRowClick).toHaveBeenCalledTimes(1);
    expect(onRowActivate).not.toHaveBeenCalled();
    expect(row.dataset.clickable).toBe("true");

    // Controlled onto a row the predicate rejects, the cursor shows — but Enter activates nothing.
    const viewport = container.querySelector(":scope .ledger-scroller [tabindex=\"0\"]") as HTMLElement;
    fireEvent.keyDown(viewport, { key: "Enter" });
    expect(onRowActivate).not.toHaveBeenCalled();
  });

  it("makes the viewport a focus stop while its content scrolls, so the keyboard can scroll it", () => {
    const { container, unmount } = render(<DataTable columns={columns} data={people} getRowId={getRowId} />, { wrapper });
    const viewport = () => container.querySelector(":scope .ledger-scroller [role=\"rowgroup\"]") as HTMLElement;

    // Content that fits: no stop, so Tab is never spent on a region with nothing to scroll, and
    // nothing focuses it to need a name.
    expect(viewport().hasAttribute("tabindex")).toBe(false);
    expect(viewport().hasAttribute("aria-label")).toBe(false);
    unmount();

    // jsdom lays nothing out, so the overflow is stated: the content is taller than the viewport.
    const scrollHeight = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(600);
    const clientHeight = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(200);

    try {
      const overflowing = render(<DataTable columns={columns} data={people} getRowId={getRowId} />, { wrapper });
      const stop = overflowing.container.querySelector(":scope .ledger-scroller [role=\"rowgroup\"]") as HTMLElement;

      expect(stop.getAttribute("tabindex")).toBe("0");
      // A focused row group left unnamed is named by the browser from the text of all its rows.
      expect(stop.getAttribute("aria-label")).toBe(defaultLabels.rows);
      overflowing.unmount();

      // The consumer's own name for it stands.
      const named = render(<DataTable columns={columns} data={people} getRowId={getRowId} viewportProps={{ "aria-label": "People rows" }} />, { wrapper });
      const consumerStop = named.container.querySelector(":scope .ledger-scroller [role=\"rowgroup\"]") as HTMLElement;

      expect(consumerStop.getAttribute("aria-label")).toBe("People rows");
    } finally {
      scrollHeight.mockRestore();
      clientHeight.mockRestore();
    }
  });

  it("holds overscroll on each axis the body scrolls, and lets the wheel go on along one it does not", () => {
    // Rubber-band overscroll would translate the body past the clamped scroll position the
    // header and footer mirror read, shearing the regions apart, so a body that scrolls does not
    // bounce. A body grown to its rows in a scrolling page scrolls nothing up and down: holding
    // that axis would keep the page still under the pointer.
    const fitting = render(<DataTable columns={columns} data={people} getRowId={getRowId} />, { wrapper });
    const fittingViewport = fitting.container.querySelector<HTMLElement>(":scope .ledger-scroller [role=\"rowgroup\"]")!;

    expect(fittingViewport.style.overscrollBehaviorX).toBe("auto");
    expect(fittingViewport.style.overscrollBehaviorY).toBe("auto");
    fitting.unmount();

    // jsdom lays nothing out, so the overflow is stated: wider than the viewport, never taller.
    const scrollWidth = vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(2000);
    const clientWidth = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);

    try {
      const wide = render(<DataTable columns={columns} data={people} getRowId={getRowId} />, { wrapper });
      const wideViewport = wide.container.querySelector<HTMLElement>(":scope .ledger-scroller [role=\"rowgroup\"]")!;

      expect(wideViewport.style.overscrollBehaviorX).toBe("none");
      expect(wideViewport.style.overscrollBehaviorY).toBe("auto");
      wide.unmount();
    } finally {
      scrollWidth.mockRestore();
      clientWidth.mockRestore();
    }

    const scrollHeight = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(600);
    const clientHeight = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(200);

    try {
      const tall = render(<DataTable columns={columns} data={people} getRowId={getRowId} />, { wrapper });
      const tallViewport = tall.container.querySelector<HTMLElement>(":scope .ledger-scroller [role=\"rowgroup\"]")!;

      expect(tallViewport.style.overscrollBehaviorX).toBe("auto");
      expect(tallViewport.style.overscrollBehaviorY).toBe("none");
    } finally {
      scrollHeight.mockRestore();
      clientHeight.mockRestore();
    }
  });

  it("marks a body whose rows end above its bottom edge, so the last row takes its separator", () => {
    // A body that fits its rows exactly closes on its own edge, and the last row stays open.
    const fitting = render(<DataTable columns={columns} data={people} getRowId={getRowId} />, { wrapper });

    expect(fitting.container.querySelector<HTMLElement>(".ledger-root")?.dataset.underfilled).toBeUndefined();
    fitting.unmount();

    // jsdom lays nothing out, so the room is stated: a 600px body holding 200px of rows.
    const clientHeight = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
    const offsetHeight = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(200);

    try {
      const { container } = render(<DataTable columns={columns} data={people} getRowId={getRowId} />, { wrapper });

      expect(container.querySelector<HTMLElement>(".ledger-root")?.dataset.underfilled).toBe("true");
    } finally {
      clientHeight.mockRestore();
      offsetHeight.mockRestore();
    }
  });

  it("describes the row-navigation focus stop and speaks each move of the current row", () => {
    const { container } = render(
      <DataTable enableActiveRow columns={columns} data={people} getRowId={getRowId} />,
      { wrapper }
    );

    // The focus stop is the body's row group, the one role a table lets it take, named on its
    // own; the description has to be on the focused element to ever be read.
    const viewport = container.querySelector(":scope .ledger-scroller [tabindex=\"0\"]") as HTMLElement;
    expect(viewport.getAttribute("role")).toBe("rowgroup");
    expect(viewport.getAttribute("aria-label")).toBe(defaultLabels.rows);

    const hintId = viewport.getAttribute("aria-describedby") as string;
    expect(hintId).toBeTruthy();
    expect(container.querySelector(`#${CSS.escape(hintId)}`)?.textContent).toBe(defaultLabels.rowNavigation);

    // The consumer owns the table's own description; the hint never lands there.
    const main = container.querySelector(":scope .ledger-main") as HTMLElement;
    expect(main.hasAttribute("aria-describedby")).toBe(false);

    // Focus never leaves the viewport, so the live region is the only thing that reports the move.
    const announcer = container.querySelector(":scope [aria-live=\"polite\"]") as HTMLElement;
    expect(announcer).toBeTruthy();
    expect(announcer.textContent).toBe("");

    fireEvent.click(container.querySelector(":scope [data-row-id=\"2\"] td") as Element);
    expect(announcer.textContent).toBe(defaultLabels.currentRow("Alice", 2, people.length));

    fireEvent.keyDown(viewport, { key: "ArrowDown" });
    expect(announcer.textContent).toBe(defaultLabels.currentRow("Bob", 3, people.length));
  });

  it("re-speaks the current row when sorting moves it", () => {
    const { container } = render(
      <DataTable enableActiveRow columns={columns} data={people} getRowId={getRowId} />,
      { wrapper }
    );

    const announcer = container.querySelector(":scope [aria-live=\"polite\"]") as HTMLElement;

    fireEvent.click(container.querySelector(":scope [data-row-id=\"2\"] td") as Element);
    expect(announcer.textContent).toBe(defaultLabels.currentRow("Alice", 2, 3));

    // Same row, new position: an id-only dependency would leave the stale line standing.
    fireEvent.click(screen.getByRole("button", { name: "Name" }));
    expect(announcer.textContent).toBe(defaultLabels.currentRow("Alice", 1, 3));
  });

  it("re-speaks the current row when the leading column is hidden", () => {
    const handle = createRef<DataTableHandle<Person>>();
    const { container } = render(
      <DataTable
        enableActiveRow
        columns={columns}
        data={people}
        getRowId={getRowId}
        handleRef={handle}
      />,
      { wrapper }
    );

    const announcer = container.querySelector(":scope [aria-live=\"polite\"]") as HTMLElement;

    fireEvent.click(container.querySelector(":scope [data-row-id=\"2\"] td") as Element);
    expect(announcer.textContent).toBe(defaultLabels.currentRow("Alice", 2, 3));

    // The row never moves — but the cell that names it does, so the announcement is stale
    // unless the visible column set is a dependency in its own right.
    act(() => handle.current?.table.getColumn("name")?.toggleVisibility(false));
    expect(announcer.textContent).toBe(defaultLabels.currentRow("25", 2, 3));
  });

  it("hides the resize handle from assistive tech — the columns panel is its keyboard route", () => {
    const { container } = render(
      <DataTable enableColumnResizing columns={columns} data={people} getRowId={getRowId} />,
      { wrapper }
    );

    const resizer = container.querySelector(":scope [data-ledger-resizer]");
    expect(resizer).toBeTruthy();
    expect(resizer?.getAttribute("aria-hidden")).toBe("true");
    expect(resizer?.hasAttribute("tabindex")).toBe(false);
  });

  it("fires onRowClick with the row, but not from the selection checkbox", () => {
    const onRowClick = vi.fn();
    const { container } = render(
      <DataTable
        enableRowSelection
        columns={columns}
        data={people}
        getRowId={getRowId}
        onRowClick={onRowClick}
      />,
      { wrapper }
    );

    fireEvent.click(screen.getByText("Carol"));
    expect(onRowClick).toHaveBeenCalledTimes(1);
    expect(onRowClick.mock.calls[0]?.[0]?.original).toEqual(people[0]);

    const rowCheckbox = container.querySelectorAll("input[type=\"checkbox\"]")[1];
    expect(rowCheckbox).toBeTruthy();
    fireEvent.click(rowCheckbox as Element);

    // The covenant (§10.5): selection never triggers onRowClick.
    expect(onRowClick).toHaveBeenCalledTimes(1);
    expect(container.querySelector<HTMLElement>("[data-row-id=\"1\"]")?.dataset.selected).toBe("true");
  });

  it("select-all covers the page and clears back", () => {
    const { container } = render(
      <DataTable enableRowSelection columns={columns} data={people} getRowId={getRowId} />,
      { wrapper }
    );

    const headerCheckbox = container.querySelector("input[type=\"checkbox\"]");
    fireEvent.click(headerCheckbox as Element);

    expect(container.querySelectorAll("[data-selected]")).toHaveLength(3);

    fireEvent.click(headerCheckbox as Element);
    expect(container.querySelectorAll("[data-selected]")).toHaveLength(0);
  });

  it("reserves the rows' estimated height while the virtual viewport has none, so the table can grow into it", () => {
    // jsdom lays nothing out: the viewport reads 0px tall, as it does under a max height or an
    // indefinite parent before the first window — which therefore holds no row at all.
    const { container } = render(
      <DataTable virtualizedRows columns={columns} data={people} getRowId={getRowId} />,
      { wrapper }
    );

    expect(container.querySelectorAll(":scope .ledger-tbody [data-row-id]")).toHaveLength(0);

    // Three rows at the default size's estimate (37px at `sm`): the body claims their height, the
    // viewport takes it, and the window then fills it in. Nothing claimed would stay 0px forever.
    const spacers = [...container.querySelectorAll<HTMLElement>(":scope .ledger-tbody [data-ledger-spacer]")];
    expect(spacers.map(spacer => spacer.style.height)).toEqual([`${String(people.length * 37)}px`]);
  });

  it("drops the header region and its rows from the ARIA row numbering", () => {
    const { container } = render(
      <DataTable
        virtualizedRows
        columns={columns}
        data={people}
        getRowId={getRowId}
        withColumnHeaders={false}
      />,
      { wrapper }
    );

    expect(container.querySelector(":scope .ledger-header")).toBeNull();
    expect(container.querySelectorAll(":scope .ledger-header-cell")).toHaveLength(0);
    // No header rows to number past, so the count is the three body rows alone.
    expect(screen.getByRole("table").getAttribute("aria-rowcount")).toBe("3");
  });

  it("names every built-in control by what it acts on", () => {
    const named: Array<ColumnDef<Person, any>> = [
      {
        accessorKey: "name",
        header: "Name",
        meta: { filter: "text", edit: textEditor() }
      },
      {
        accessorKey: "age",
        header: "Age",
        meta: { filter: "range" }
      }
    ];
    render(
      <DataTable
        enableEditing
        enablePagination
        enableRowSelection
        columns={named}
        data={people}
        getRowId={getRowId}
        onEditCommit={vi.fn()}
      />,
      { wrapper }
    );

    // Two funnels, two names — a shared "Filter column" would make them indistinguishable.
    expect(screen.getByLabelText("Filter Name")).toBeTruthy();
    expect(screen.getByLabelText("Filter Age")).toBeTruthy();
    expect(screen.getByLabelText("Select all rows")).toBeTruthy();

    // The page-size select points at its own visible text rather than duplicating it.
    const pageSize = screen.getByLabelText("Rows per page");

    expect(pageSize.tagName).toBe("INPUT");
    expect(pageSize.getAttribute("aria-labelledby")).toBe(screen.getByText("Rows per page").id);

    fireEvent.doubleClick(screen.getByText("Carol"));
    expect(screen.getByLabelText("Edit Name")).toBeTruthy();
  });

  it("renders radios in a shared group for single-select, and no select-all", () => {
    const { container } = render(
      <DataTable
        enableRowSelection
        columns={columns}
        data={people}
        enableMultiRowSelection={false}
        getRowId={getRowId}
      />,
      { wrapper }
    );

    const radios = container.querySelectorAll<HTMLInputElement>("input[type=\"radio\"]");

    expect(radios).toHaveLength(3);
    expect(container.querySelectorAll("input[type=\"checkbox\"]")).toHaveLength(0);
    // One group, so the platform's own arrow-key navigation applies.
    expect(new Set([...radios].map(radio => radio.name)).size).toBe(1);

    fireEvent.click(radios[0] as Element);
    fireEvent.click(radios[1] as Element);
    expect(container.querySelectorAll("[data-selected]")).toHaveLength(1);
  });

  it("merges selectionColumn and expanderColumn over the injected defaults", () => {
    const { container } = render(
      <DataTable
        enableRowSelection
        columns={columns}
        data={people}
        expanderColumn={{ maxSize: 60, size: 60 }}
        getRowId={getRowId}
        renderDetailPanel={row => <span>{row.original.name}</span>}
        selectionColumn={{
          maxSize: 72,
          size: 72,
          cell: ({ row }) => <button type="button">{`pick ${row.id}`}</button>
        }}
      />,
      { wrapper }
    );

    // The author's renderer replaces the checkbox…
    expect(screen.getByRole("button", { name: "pick 1" })).toBeTruthy();
    expect(container.querySelectorAll("input[type=\"checkbox\"]")).toHaveLength(1);

    // …while the reserved id, and with it the internal-column treatment, survives.
    const selectionCell = container.querySelector<HTMLElement>(":scope .ledger-selection-cell");

    expect(selectionCell?.dataset.ledgerColumnId).toBe("ledger:select");
    expect(container.querySelector<HTMLElement>(":scope .ledger-expander-cell")).toBeTruthy();

    // …and a raised maxSize alongside size actually widens the injected columns — a size
    // override alone is clamped straight back to the injected 40/36 bounds (docs/selection.md).
    const rootStyle = container.querySelector<HTMLElement>(":scope .ledger-root")!.style;

    expect(rootStyle.getPropertyValue("--ledger-col-width-ledger_3a_select")).toBe("72px");
    expect(rootStyle.getPropertyValue("--ledger-col-width-ledger_3a_expander")).toBe("60px");
  });

  it("renders the pagination bar with the summary and page-size control", () => {
    render(
      <DataTable
        enablePagination
        columns={columns}
        data={people}
        defaultPagination={{ pageIndex: 0, pageSize: 2 }}
        getRowId={getRowId}
      />,
      { wrapper }
    );

    expect(screen.getByText("1–2 of 3")).toBeTruthy();
    expect(document.querySelectorAll(".ledger-tbody .ledger-row")).toHaveLength(2);
  });

  it("never fires onEndReached from an unlaid-out (zero-height) viewport", () => {
    // Regression: a viewport that has not been laid out reads as distance 0 from the bottom
    // and used to trigger a phantom page load on mount.
    const onEndReached = vi.fn();
    vi.useFakeTimers();

    try {
      render(
        <DataTable columns={columns} data={people} getRowId={getRowId} onEndReached={onEndReached} />,
        { wrapper }
      );

      // The table looks for the end a frame after it renders.
      act(() => vi.advanceTimersToNextFrame());

      expect(onEndReached).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("renders header and body as separate presentational tables under one ARIA table", () => {
    const { container } = render(
      <DataTable withTableBorder columns={columns} data={people} getRowId={getRowId} />,
      { wrapper }
    );

    expect(container.querySelector(".ledger-main")?.getAttribute("role")).toBe("table");

    const tables = container.querySelectorAll(".ledger-table");
    expect(tables).toHaveLength(2);
    expect([...tables].every(table => table.getAttribute("role") === "presentation")).toBe(true);

    // The header table holds the thead, the body table the tbody — the scroller owns only the body.
    expect(container.querySelector(":scope .ledger-header .ledger-thead")).toBeTruthy();
    expect(container.querySelector(":scope .ledger-header .ledger-tbody")).toBeNull();
    expect(container.querySelector(":scope .ledger-scroller .ledger-tbody")).toBeTruthy();
    expect(container.querySelector(":scope .ledger-scroller .ledger-thead")).toBeNull();

    // Identical colgroups keep the two layouts pixel-equal.
    const colCounts = [...tables].map(table => table.querySelectorAll("col").length);
    expect(colCounts[0]).toBe(colCounts[1]);

    // Explicit roles restore the semantics the presentational tables gave up.
    expect(container.querySelectorAll("[role=\"columnheader\"]")).toHaveLength(2);
    expect(container.querySelectorAll(":scope .ledger-tbody [role=\"row\"]")).toHaveLength(3);
  });

  it("forwards radius as the --ledger-radius variable and keeps it off the DOM", () => {
    const { container, rerender } = render(
      <DataTable columns={columns} data={people} getRowId={getRowId} radius="md" />,
      { wrapper }
    );

    const root = container.querySelector<HTMLElement>(".ledger-root")!;
    expect(root.style.getPropertyValue("--ledger-radius")).toBe("var(--mantine-radius-md)");
    expect(root.hasAttribute("radius")).toBe(false);

    rerender(<DataTable columns={columns} data={people} getRowId={getRowId} />);
    expect(root.style.getPropertyValue("--ledger-radius")).toBe("");
  });

  it("draws at sm unless told: the type variable, Mantine's Table spacing and the controls a step down", () => {
    const { container, rerender } = render(
      <DataTable enableRowSelection columns={columns} data={people} getRowId={getRowId} />,
      { wrapper }
    );

    const root = container.querySelector<HTMLElement>(".ledger-root")!;
    const table = container.querySelector<HTMLElement>(".ledger-table")!;
    const checkbox = container.querySelector<HTMLElement>(".mantine-Checkbox-root")!;
    expect(root.dataset.size).toBe("sm");
    expect(root.hasAttribute("size")).toBe(false);
    expect(root.style.getPropertyValue("--ledger-font-size")).toBe("var(--mantine-font-size-sm)");
    // Mantine's own Table: 7px over the xs spacing.
    expect(table.style.getPropertyValue("--table-vertical-spacing")).toBe("calc(0.4375rem * var(--mantine-scale))");
    expect(table.style.getPropertyValue("--table-horizontal-spacing")).toBe("calc(0.625rem * var(--mantine-scale))");
    expect(checkbox.style.getPropertyValue("--checkbox-size")).toBe("var(--checkbox-size-xs)");

    rerender(<DataTable enableRowSelection columns={columns} data={people} getRowId={getRowId} size="md" />);

    expect(root.dataset.size).toBe("md");
    expect(root.style.getPropertyValue("--ledger-font-size")).toBe("var(--mantine-font-size-md)");
    expect(table.style.getPropertyValue("--table-vertical-spacing")).toBe("calc(0.5rem * var(--mantine-scale))");
    expect(table.style.getPropertyValue("--table-horizontal-spacing")).toBe("calc(0.75rem * var(--mantine-scale))");
    expect(checkbox.style.getPropertyValue("--checkbox-size")).toBe("var(--checkbox-size-sm)");
  });

  it("lets a spacing prop override the size's padding on its own side alone", () => {
    const { container } = render(
      <DataTable columns={columns} data={people} getRowId={getRowId} size="xs" verticalSpacing="md" />,
      { wrapper }
    );

    const table = container.querySelector<HTMLElement>(".ledger-table")!;
    expect(table.style.getPropertyValue("--table-vertical-spacing")).toBe("var(--mantine-spacing-md)");
    expect(table.style.getPropertyValue("--table-horizontal-spacing")).toBe("calc(0.5rem * var(--mantine-scale))");
  });

  it("hands an editor the control size of the table it opens in", () => {
    const sized: Array<ColumnDef<Person, any>> = [
      {
        accessorKey: "name",
        header: "Name",
        meta: { edit: { render: context => <span data-testid="editor">{context.size}</span> } }
      },
      { accessorKey: "age", header: "Age" }
    ];
    // Editing is gated on a commit handler; the size is the subject, so it hears nothing.
    const onEditCommit = vi.fn();
    const { rerender } = render(
      <DataTable columns={sized} data={people} getRowId={getRowId} onEditCommit={onEditCommit} />,
      { wrapper }
    );

    fireEvent.doubleClick(screen.getByText("Carol"));
    expect(screen.getByTestId("editor").textContent).toBe("xs");

    rerender(<DataTable columns={sized} data={people} getRowId={getRowId} size="lg" onEditCommit={onEditCommit} />);
    expect(screen.getByTestId("editor").textContent).toBe("md");
  });

  it("marks the body's last row, and none while a loader row trails the data", () => {
    const { container, rerender } = render(
      <DataTable columns={columns} data={people} getRowId={getRowId} />,
      { wrapper }
    );

    const lastFlags = () => [...container.querySelectorAll<HTMLElement>(":scope .ledger-tbody .ledger-row")]
      .map(row => Object.hasOwn(row.dataset, "last"));
    expect(lastFlags()).toEqual([false, false, true]);

    rerender(<DataTable loadingMore columns={columns} data={people} getRowId={getRowId} />);
    expect(lastFlags()).toEqual([false, false, false]);
  });

  it("makes a bottom-pinned row the body's last row", () => {
    const { container } = render(
      <DataTable
        enableRowPinning
        columns={columns}
        data={people}
        defaultRowPinning={{ top: [], bottom: ["1"] }}
        getRowId={getRowId}
      />,
      { wrapper }
    );

    const rows = [...container.querySelectorAll<HTMLElement>(":scope .ledger-tbody .ledger-row")];
    expect(rows.map(row => row.dataset.rowId)).toEqual(["2", "3", "1"]);
    expect(rows.map(row => Object.hasOwn(row.dataset, "last"))).toEqual([false, false, true]);
  });

  it("exposes the closing line and footer presence as root attributes", () => {
    const { container, rerender } = render(
      <DataTable withBottomBorder columns={columns} data={people} getRowId={getRowId} />,
      { wrapper }
    );

    const root = container.querySelector<HTMLElement>(".ledger-root")!;
    expect(Object.hasOwn(root.dataset, "withBottomBorder")).toBe(true);
    expect(Object.hasOwn(root.dataset, "withFooter")).toBe(false);

    const withFooter: Array<ColumnDef<Person, any>> = [
      {
        accessorKey: "name",
        header: "Name",
        footer: "Total"
      }
    ];
    rerender(<DataTable columns={withFooter} data={people} getRowId={getRowId} />);
    expect(Object.hasOwn(root.dataset, "withBottomBorder")).toBe(false);
    expect(Object.hasOwn(root.dataset, "withFooter")).toBe(true);
  });

  it("mirrors the body's horizontal scroll onto the header and forwards header wheel", () => {
    // Regression: a sticky in-scroller header made the vertical scrollbar span (and hide
    // under) the header; the split keeps the regions aligned through a scrollLeft mirror.
    const { container } = render(
      <DataTable columns={columns} data={people} getRowId={getRowId} tableMinWidth={2000} />,
      { wrapper }
    );

    const header = container.querySelector<HTMLElement>(".ledger-header");
    const viewport = container.querySelector<HTMLElement>(".mantine-ScrollArea-viewport");
    expect(header).toBeTruthy();
    expect(viewport).toBeTruthy();

    viewport!.scrollLeft = 120;
    fireEvent.scroll(viewport!);
    expect(header!.scrollLeft).toBe(120);

    fireEvent.wheel(header!, { deltaX: 50 });
    expect(viewport!.scrollLeft).toBe(170);

    // Dominant-axis guard: a vertical-leaning wheel is not hijacked.
    fireEvent.wheel(header!, { deltaX: 5, deltaY: 100 });
    expect(viewport!.scrollLeft).toBe(170);
  });

  it("keeps the colgroup in pinned-aware display order", () => {
    // Regression: header cells and row cells render pinned columns first, but
    // getVisibleLeafColumns ignores pinning — a mid-table pinned column drifted onto its
    // neighbor's <col> width until the colgroup followed the same display order.
    const { container } = render(
      <DataTable
        columns={columns}
        data={people}
        defaultColumnPinning={{ start: ["age"], end: [] }}
        getRowId={getRowId}
      />,
      { wrapper }
    );

    const headerOrder = [...container.querySelectorAll<HTMLElement>(":scope .ledger-header th")].map(
      th => th.dataset.ledgerColumnId
    );
    expect(headerOrder).toEqual(["age", "name"]);

    const colOrder = [...container.querySelectorAll<HTMLTableColElement>(":scope .ledger-header col")].map(
      col => col.style.width
    );
    expect(colOrder).toEqual(["var(--ledger-col-width-age)", "var(--ledger-col-width-name)"]);
  });

  it("renders column footers in an always-visible region outside the scroller", () => {
    const withFooter: Array<ColumnDef<Person, any>> = [
      {
        accessorKey: "name",
        header: "Name",
        footer: "Total"
      },
      { accessorKey: "age", header: "Age" }
    ];

    const { container } = render(
      <DataTable columns={withFooter} data={people} getRowId={getRowId} />,
      { wrapper }
    );

    expect(container.querySelectorAll(".ledger-table")).toHaveLength(3);
    expect(container.querySelector(":scope .ledger-footer .ledger-tfoot")).toBeTruthy();
    expect(container.querySelector(":scope .ledger-scroller .ledger-tfoot")).toBeNull();

    const footerCell = container.querySelector(":scope .ledger-footer .ledger-footer-cell");
    expect(footerCell?.textContent).toBe("Total");
    expect(footerCell?.getAttribute("role")).toBe("cell");
    // Regression: a `<th>` takes Mantine's unlayered `text-align: start`, which beat the column's
    // alignment on every total of an end-aligned column. Totals are data, and so are their cells.
    expect(footerCell?.tagName).toBe("TD");
  });

  it("keeps the type and alignment ledger sets out of reach of an unlayered Mantine stylesheet", () => {
    const { container } = render(
      <DataTable enableRowSelection columns={columns} data={people} getRowId={getRowId} size="xl" />,
      { wrapper }
    );

    // Mantine's `Table` sets its own font size; unlayered it beat the size the root hands down,
    // and every `size` drew the same 14px type.
    for (const table of container.querySelectorAll<HTMLElement>(".ledger-table")) {
      expect(table.style.fontSize).toBe("inherit");
    }

    // An injected header's control is centered by the label box, not by the cell's text
    // alignment, which unlayered Mantine pins to `start`.
    const selectAll = container.querySelector(
      ":scope .ledger-header th[data-ledger-column-id=\"ledger:select\"] input"
    );
    expect(selectAll?.closest<HTMLElement>(".ledger-header-label")?.dataset.align).toBe("center");
  });

  it("centres a row's selection control in its cell, as the header centres its own", () => {
    // Regression: a Mantine checkbox is a block whose body is a flex row, which the cell's text
    // alignment cannot move — every row's box stood at the cell's start, two pixels off the
    // header's at the default size. The body carries the class that centres it.
    const multi = render(<DataTable enableRowSelection columns={columns} data={people} getRowId={getRowId} />, { wrapper });
    const boxes = multi.container.querySelectorAll(":scope .ledger-selection-cell input[type=\"checkbox\"]");

    expect(boxes).toHaveLength(people.length);

    for (const box of boxes) {
      expect(box.closest(".ledger-selection-control")).not.toBeNull();
    }

    multi.unmount();

    const single = render(
      <DataTable enableRowSelection columns={columns} data={people} enableMultiRowSelection={false} getRowId={getRowId} />,
      { wrapper }
    );

    for (const radio of single.container.querySelectorAll(":scope .ledger-selection-cell input[type=\"radio\"]")) {
      expect(radio.closest(".ledger-selection-control")).not.toBeNull();
    }
  });

  it("starts every synthetic row with a leading cell, so column borders draw no edge before it", () => {
    // Regression: a column border is drawn before every cell but the leading one, and the
    // synthetic rows never marked theirs — under `withColumnBorders` each skeleton, detail,
    // loader and load-more error row drew a line on the table's leading edge, doubling a frame.
    const loading = render(<DataTable loading withColumnBorders columns={columns} data={[]} getRowId={getRowId} />, { wrapper });
    const skeleton = loading.container.querySelector(":scope .ledger-tbody tr");

    expect(skeleton?.querySelector(":scope > td:first-child")?.hasAttribute("data-leading")).toBe(true);
    expect(skeleton?.querySelector(":scope > td:last-child")?.hasAttribute("data-leading")).toBe(false);
    loading.unmount();

    const loadingMore = render(<DataTable loadingMore withColumnBorders columns={columns} data={people} getRowId={getRowId} />, { wrapper });

    expect(loadingMore.container.querySelector(":scope .ledger-loader-row > td")?.hasAttribute("data-leading")).toBe(true);
    loadingMore.unmount();

    const failed = render(<DataTable loadMoreError withColumnBorders columns={columns} data={people} getRowId={getRowId} />, { wrapper });

    expect(failed.container.querySelector(":scope .ledger-loader-row > td")?.hasAttribute("data-leading")).toBe(true);
    failed.unmount();

    const { container } = render(
      <DataTable
        withColumnBorders
        columns={columns}
        data={people}
        defaultExpanded={{ 1: true }}
        getRowId={getRowId}
        renderDetailPanel={row => row.original.name}
      />,
      { wrapper }
    );

    expect(container.querySelector(":scope .ledger-detail-panel")?.hasAttribute("data-leading")).toBe(true);
  });

  it("shows a group row's grouping cell and aggregates only, and edits none of it", () => {
    interface Member { id: string; team: string; name: string; age: number }

    const members: Member[] = [
      {
        id: "m1",
        team: "Red",
        name: "Ann",
        age: 30
      },
      {
        id: "m2",
        team: "Red",
        name: "Ben",
        age: 40
      },
      {
        id: "m3",
        team: "Blue",
        name: "Cy",
        age: 25
      }
    ];
    const memberColumns: Array<ColumnDef<Member, any>> = [
      { accessorKey: "team", header: "Team" },
      {
        accessorKey: "name",
        header: "Name",
        cell: context => <span data-leaf-name>{String(context.getValue())}</span>,
        meta: { edit: textEditor() }
      },
      {
        accessorKey: "age",
        header: "Age",
        aggregationFn: "sum"
      }
    ];

    const { container } = render(
      <DataTable
        defaultExpanded
        enableGrouping
        columns={memberColumns}
        data={members}
        defaultGrouping={["team"]}
        getRowId={member => member.id}
        onEditCommit={vi.fn()}
      />,
      { wrapper }
    );

    const groupRow = [...container.querySelectorAll(":scope .ledger-tbody .ledger-row")]
      .find(row => row.querySelector(":scope [data-group-cell]")?.textContent?.includes("Red"));
    const nameCell = groupRow?.querySelector<HTMLElement>(":scope td[data-ledger-column-id=\"name\"]");

    // Regression: a column with no aggregate fell through to its leaf renderer over the group's
    // `undefined`, and its cell in the group row was editable — over a row whose `original` is
    // merely its first member.
    expect(nameCell?.querySelector(":scope [data-leaf-name]")).toBeNull();
    expect(nameCell?.dataset.editable).toBeUndefined();
    expect(groupRow?.querySelector(":scope td[data-ledger-column-id=\"age\"]")?.textContent).toBe("70");

    // The members themselves still render and edit as data rows.
    const member = container.querySelector<HTMLElement>(":scope [data-row-id=\"m1\"] td[data-ledger-column-id=\"name\"]");

    expect(member?.querySelector(":scope [data-leaf-name]")?.textContent).toBe("Ann");
    expect(member?.dataset.editable).toBe("true");
  });

  it("tells the stylesheet where the scrolling columns begin and end", () => {
    // A group header's label sticks just past the start-pinned block (docs/styling.md), and what is
    // scrolled into view stops clear of both (docs/pinning.md).
    const [start, end, name] = pinnedWidths({ start: ["name"], end: [] });

    expect(name).toMatch(/^[1-9]\d*px$/);
    expect([start, end]).toEqual([name, "0px"]);
    expect(pinnedWidths({ start: [], end: ["name"] })).toEqual(["0px", name, name]);
  });

  it("skips the footer levels a grouped header mirrors but nothing fills", () => {
    // getFooterGroups() mirrors every header level. With totals only on the leaves the group
    // level came out as an empty row that still drew row and column borders under the totals.
    const grouped: Array<ColumnDef<Person, any>> = [
      {
        id: "who",
        header: "Who",
        columns: [
          {
            accessorKey: "name",
            header: "Name",
            footer: "Total"
          },
          { accessorKey: "age", header: "Age" }
        ]
      }
    ];

    const { container } = render(
      <DataTable withColumnBorders columns={grouped} data={people} getRowId={getRowId} />,
      { wrapper }
    );

    // Two header levels, but only the one footer level that carries a `footer`.
    expect(container.querySelectorAll(":scope .ledger-header .ledger-header-row")).toHaveLength(2);
    expect(container.querySelectorAll(":scope .ledger-footer .ledger-footer-row")).toHaveLength(1);
    expect(container.querySelector(":scope .ledger-footer .ledger-footer-cell")?.textContent).toBe("Total");
  });

  it("does not render a footer region when every footer-bearing column is hidden", () => {
    const withFooter: Array<ColumnDef<Person, any>> = [
      {
        accessorKey: "name",
        header: "Name",
        footer: "Total"
      },
      { accessorKey: "age", header: "Age" }
    ];

    const { container } = render(
      <DataTable
        columns={withFooter}
        data={people}
        defaultColumnVisibility={{ name: false }}
        getRowId={getRowId}
      />,
      { wrapper }
    );

    expect(container.querySelectorAll(".ledger-table")).toHaveLength(2);
    expect(container.querySelector(".ledger-footer")).toBeNull();
  });

  it("invalidates memoized rows for same-id definitions and editing option changes", () => {
    const handle = createRef<DataTableHandle<Person>>();
    const firstCommit = vi.fn();
    const secondCommit = vi.fn();
    const firstColumns: Array<ColumnDef<Person, any>> = [
      {
        accessorKey: "name",
        header: "Name",
        cell: context => `first:${context.getValue()}`,
        meta: { edit: textEditor() }
      }
    ];
    const secondColumns: Array<ColumnDef<Person, any>> = [
      {
        accessorKey: "name",
        header: "Name",
        cell: context => `second:${context.getValue()}`,
        meta: { edit: textEditor() }
      }
    ];

    const { rerender } = render(
      <DataTable
        columns={firstColumns}
        data={people}
        editTrigger="click"
        enableEditing={false}
        getRowId={getRowId}
        handleRef={handle}
        onEditCommit={firstCommit}
      />,
      { wrapper }
    );

    expect(screen.getByText("first:Carol")).toBeTruthy();
    fireEvent.click(screen.getByText("first:Carol"));
    expect(screen.queryByRole("textbox")).toBeNull();

    // Same ids, new renderer/meta definition: the row must not retain its old cells.
    rerender(
      <DataTable
        columns={secondColumns}
        data={people}
        editTrigger="click"
        enableEditing={false}
        getRowId={getRowId}
        handleRef={handle}
        onEditCommit={firstCommit}
      />
    );
    expect(screen.getByText("second:Carol")).toBeTruthy();

    // Keep the column definition stable from here onward so each editing option is independently
    // responsible for invalidating the memoized row.
    rerender(
      <DataTable
        enableEditing
        columns={secondColumns}
        data={people}
        editTrigger="double-click"
        getRowId={getRowId}
        handleRef={handle}
        onEditCommit={firstCommit}
      />
    );
    fireEvent.click(screen.getByText("second:Carol"));
    expect(screen.queryByRole("textbox")).toBeNull();

    rerender(
      <DataTable
        enableEditing
        columns={secondColumns}
        data={people}
        editTrigger="click"
        getRowId={getRowId}
        handleRef={handle}
        onEditCommit={firstCommit}
      />
    );
    fireEvent.click(screen.getByText("second:Carol"));
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });

    rerender(
      <DataTable
        enableEditing
        columns={secondColumns}
        data={people}
        editTrigger="click"
        getRowId={getRowId}
        handleRef={handle}
        onEditCommit={secondCommit}
      />
    );

    fireEvent.click(screen.getByText("second:Carol"));
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "Caroline" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(firstCommit).not.toHaveBeenCalled();
    expect(secondCommit).toHaveBeenCalledTimes(1);
  });

  it("keeps memoized data rows out of column-resize renders", () => {
    const handle = createRef<DataTableHandle<Person>>();
    const renderCell = vi.fn((value: string) => value);
    const measuredColumns: Array<ColumnDef<Person, any>> = [
      {
        accessorKey: "name",
        header: "Name",
        cell: context => renderCell(context.getValue())
      }
    ];

    render(
      <DataTable
        enableColumnResizing
        columns={measuredColumns}
        data={people}
        getRowId={getRowId}
        handleRef={handle}
      />,
      { wrapper }
    );
    const rendersBeforeResize = renderCell.mock.calls.length;

    act(() => handle.current?.table.setColumnSizing({ name: 320 }));

    expect(renderCell).toHaveBeenCalledTimes(rendersBeforeResize);
  });

  it("keeps memoized data rows out of re-renders from inline row handler props", () => {
    const renderCell = vi.fn((value: string) => value);
    const measuredColumns: Array<ColumnDef<Person, any>> = [
      {
        accessorKey: "name",
        header: "Name",
        cell: context => renderCell(context.getValue())
      }
    ];

    const view = render(
      <DataTable columns={measuredColumns} data={people} getRowId={getRowId} onRowClick={() => undefined} />,
      { wrapper }
    );
    const rendersBeforeRerender = renderCell.mock.calls.length;

    // A fresh arrow per render is the common consumer shape — the context depends on the
    // handler's existence, and the stable wrapper absorbs the identity churn.
    view.rerender(
      <DataTable columns={measuredColumns} data={people} getRowId={getRowId} onRowClick={() => undefined} />
    );

    expect(renderCell).toHaveBeenCalledTimes(rendersBeforeRerender);
  });

  it("invalidates column geometry and rows when delimiter-bearing visible ids change", () => {
    const handle = createRef<DataTableHandle<Person>>();
    const collisionColumns: Array<ColumnDef<Person, any>> = [
      {
        id: "a",
        accessorFn: person => person.name,
        header: "A",
        cell: context => `a:${context.getValue()}`
      },
      {
        id: "b,c",
        accessorFn: person => person.name,
        header: "B,C",
        cell: context => `b,c:${context.getValue()}`
      },
      {
        id: "a,b",
        accessorFn: person => person.name,
        header: "A,B",
        cell: context => `a,b:${context.getValue()}`
      },
      {
        id: "c",
        accessorFn: person => person.name,
        header: "C",
        cell: context => `c:${context.getValue()}`
      }
    ];
    const { container } = render(
      <DataTable
        columns={collisionColumns}
        data={people}
        defaultColumnVisibility={{ "a,b": false, c: false }}
        getRowId={getRowId}
        handleRef={handle}
      />,
      { wrapper }
    );
    const firstRowText = () => [...container.querySelectorAll(":scope .ledger-tbody .ledger-row:first-child td")]
      .map(cell => cell.textContent);

    expect(firstRowText()).toEqual(["a:Carol", "b,c:Carol"]);

    act(() => handle.current?.table.setColumnVisibility({ a: false, "b,c": false }));

    expect(firstRowText()).toEqual(["a,b:Carol", "c:Carol"]);
    expect([...container.querySelectorAll<HTMLTableColElement>(":scope .ledger-header col")].map(col => col.style.width))
      .toEqual(["var(--ledger-col-width-a_2c_b)", "var(--ledger-col-width-c)"]);
  });

  it("renders tree expander toggles and the author's cell on parent rows", () => {
    interface Node {
      id: string;
      name: string;
      children?: Node[];
    }

    const treeData: Node[] = [
      {
        id: "a",
        name: "A",
        children: [{ id: "a1", name: "A1" }]
      }
    ];
    const treeColumns: Array<ColumnDef<Node, any>> = [
      {
        accessorKey: "name",
        header: "Name",
        cell: context => `cell:${context.getValue()}`
      }
    ];

    const { container } = render(
      <DataTable
        columns={treeColumns}
        data={treeData}
        getRowId={node => node.id}
        getSubRows={node => node.children}
      />,
      { wrapper }
    );

    // Regression: TanStack's cell.getIsAggregated() is true for ANY row with subRows — a
    // grouping concept leaking into trees — and the aggregated branch swallowed the expander
    // button and bypassed the author's cell renderer on every parent row.
    expect(screen.getByText("cell:A")).toBeTruthy();

    const expander = container.querySelector(":scope .ledger-expander-cell button");
    expect(expander).toBeTruthy();

    fireEvent.click(expander as Element);
    expect(screen.getByText("cell:A1")).toBeTruthy();

    // Regression: injected headers are controls, not text — wrapped in the label scaffolding,
    // the [data-truncate] span's overflow: hidden clipped the expand-all icon.
    const headerToggle = container.querySelector(
      ":scope .ledger-header th[data-ledger-column-id=\"ledger:expander\"] button"
    );
    expect(headerToggle).toBeTruthy();
    expect(headerToggle!.closest("[data-truncate]")).toBeNull();
  });

  it("expands a detail panel as its own row", () => {
    const { container } = render(
      <DataTable
        columns={columns}
        data={people}
        getRowId={getRowId}
        renderDetailPanel={row => <div>{`detail:${row.original.name}`}</div>}
      />,
      { wrapper }
    );

    const expander = container.querySelector(":scope .ledger-expander-cell button");
    expect(expander).toBeTruthy();
    fireEvent.click(expander as Element);

    expect(screen.getByText("detail:Carol")).toBeTruthy();
    expect(container.querySelector("[data-detail-row]")).toBeTruthy();
  });

  it("renders expanded detail rows inside top and bottom pinned zones", () => {
    const { container } = render(
      <DataTable
        enableRowPinning
        columns={columns}
        data={people}
        defaultExpanded={{ 1: true, 3: true }}
        defaultRowPinning={{ top: ["1"], bottom: ["3"] }}
        getRowId={getRowId}
        renderDetailPanel={row => `detail:${row.original.name}`}
      />,
      { wrapper }
    );

    expect(screen.getByText("detail:Carol").closest("tr")?.dataset.pinnedRow).toBe("top");
    expect(screen.getByText("detail:Bob").closest("tr")?.dataset.pinnedRow).toBe("bottom");
    expect(container.querySelectorAll("[data-row-id=\"1\"]")).toHaveLength(1);
    expect(container.querySelectorAll("[data-row-id=\"3\"]")).toHaveLength(1);
  });

  it("tells the stylesheet how far the rows pinned at each end reach over those that scroll", () => {
    // Each row 40 tall: two pinned at the top, one at the bottom.
    const rects = vi.spyOn(HTMLTableRowElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 300, 40));

    onTestFinished(() => rects.mockRestore());

    const { container } = render(
      <DataTable
        enableRowPinning
        columns={columns}
        data={people}
        defaultRowPinning={{ top: ["1", "2"], bottom: ["3"] }}
        getRowId={getRowId}
      />,
      { wrapper }
    );

    const { style } = container.querySelector<HTMLElement>("[data-scrollarea-viewport]")!;

    expect([style.getPropertyValue("--ledger-pinned-top-height"), style.getPropertyValue("--ledger-pinned-bottom-height")]).toEqual(["80px", "40px"]);
  });

  it("counts every logical virtual row and assigns continuous ARIA indexes across regions", () => {
    const ariaColumns: Array<ColumnDef<Person, any>> = [
      {
        accessorKey: "name",
        header: "Name",
        footer: "Total"
      },
      { accessorKey: "age", header: "Age" }
    ];
    const { container } = render(
      <DataTable
        defaultExpanded
        enableRowPinning
        loadingMore
        virtualizedRows
        columns={ariaColumns}
        data={people}
        defaultRowPinning={{ top: ["1"], bottom: ["3"] }}
        getRowId={getRowId}
        renderDetailPanel={row => `detail:${row.original.name}`}
      />,
      { wrapper }
    );

    expect(container.querySelector(".ledger-main")?.getAttribute("aria-rowcount")).toBe("9");
    expect(container.querySelector(".ledger-header-row")?.getAttribute("aria-rowindex")).toBe("1");
    expect(container.querySelector("[data-row-id=\"1\"]")?.getAttribute("aria-rowindex")).toBe("2");
    expect(screen.getByText("detail:Carol").closest("tr")?.getAttribute("aria-rowindex")).toBe("3");
    expect(container.querySelector("[data-row-id=\"3\"]")?.getAttribute("aria-rowindex")).toBe("6");
    expect(screen.getByText("detail:Bob").closest("tr")?.getAttribute("aria-rowindex")).toBe("7");
    expect(container.querySelector(".ledger-loader-row")?.getAttribute("aria-rowindex")).toBe("8");
    expect(container.querySelector(".ledger-footer-row")?.getAttribute("aria-rowindex")).toBe("9");
  });

  it("resolves virtual scroll indexes from center rows and ignores pinned targets", () => {
    const handle = createRef<DataTableHandle<Person>>();

    render(
      <DataTable
        enableRowPinning
        virtualizedRows
        columns={columns}
        data={people}
        defaultRowPinning={{ top: ["1"], bottom: [] }}
        getRowId={getRowId}
        handleRef={handle}
      />,
      { wrapper }
    );

    const { table } = handle.current!;
    const snapshot = {
      bottomRows: table.getBottomRows(),
      centerRows: table.getCenterRows(),
      ordered: [...table.getTopRows(), ...table.getCenterRows()],
      pageRows: table.getRowModel().rows,
      topRows: table.getTopRows(),
      withDetailPanels: false
    };

    expect(resolveVirtualDisplayIndex(snapshot, "2")).toBe(0);
    expect(resolveVirtualDisplayIndex(snapshot, "1")).toBeNull();
  });

  it("marks the table busy while loading, not the roleless root", () => {
    const { container } = render(
      <DataTable loading columns={columns} data={people} getRowId={getRowId} />,
      { wrapper }
    );

    // aria-busy qualifies the widget whose content is updating; the root carries no role.
    expect(screen.getByRole("table").getAttribute("aria-busy")).toBe("true");
    expect(container.querySelector(".ledger-root")?.getAttribute("aria-busy")).toBeNull();
  });

  it("keeps a custom injected-column renderer from activating the row", () => {
    const onRowClick = vi.fn();
    const onRowDoubleClick = vi.fn();
    const onPick = vi.fn();

    render(
      <DataTable
        enableRowSelection
        columns={columns}
        data={people}
        getRowId={getRowId}
        selectionColumn={{ cell: () => <button type="button" onClick={onPick}>pick</button> }}
        onRowClick={onRowClick}
        onRowDoubleClick={onRowDoubleClick}
      />,
      { wrapper }
    );

    const pick = screen.getAllByRole("button", { name: "pick" })[0] as HTMLElement;
    fireEvent.click(pick);
    fireEvent.doubleClick(pick);

    // The control column is a control column whoever renders it (docs/rows.md).
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onRowClick).not.toHaveBeenCalled();
    expect(onRowDoubleClick).not.toHaveBeenCalled();

    // The row itself still activates from an ordinary cell.
    fireEvent.click(document.querySelector(".ledger-row .ledger-cell") as Element);
    expect(onRowClick).toHaveBeenCalledTimes(1);
  });

  it("runs a Styles API handler on a control cell without letting it activate the row", () => {
    const onRowClick = vi.fn();
    const onCellClick = vi.fn();

    render(
      <DataTable
        enableRowSelection
        attributes={{ selectionCell: { onClick: onCellClick } }}
        columns={columns}
        data={people}
        getRowId={getRowId}
        onRowClick={onRowClick}
      />,
      { wrapper }
    );

    fireEvent.click(document.querySelector(".ledger-selection-cell") as Element);

    // Both handlers belong to the cell; only ledger's decides whether the event leaves it.
    expect(onCellClick).toHaveBeenCalledTimes(1);
    expect(onRowClick).not.toHaveBeenCalled();
    expect(document.querySelector(".ledger-selection-cell")?.getAttribute("role")).toBe("cell");
  });
});

/**
 * jsdom lays nothing out, so the viewport's width is stated.
 */
function at800<T>(draw: () => T): T {
  const clientWidth = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);

  try {
    return draw();
  } finally {
    clientWidth.mockRestore();
  }
}

function fillerCells(row: Element): HTMLElement[] {
  return [...row.querySelectorAll<HTMLElement>(":scope > *")].filter(cell => Object.hasOwn(cell.dataset, "ledgerFiller"));
}

describe("the filler (docs/sizing.md#the-filler)", () => {
  // Every column at a hard maximum: 120 + 80 of an 800px viewport, so 600px is the filler's.
  const capped: Array<ColumnDef<Person, any>> = [
    {
      accessorKey: "name",
      header: "Name",
      footer: "Total",
      size: 120,
      maxSize: 120
    },
    {
      accessorKey: "age",
      header: "Age",
      size: 80,
      maxSize: 80
    }
  ];

  it("spans the viewport with an empty col and a cell of every row where every column stops at its maxSize", () => {
    const { container } = at800(() => render(
      <DataTable columns={capped} data={people} getRowId={getRowId} />,
      { wrapper }
    ));
    const tables = [...container.querySelectorAll<HTMLTableElement>(".ledger-table")];

    // Header, body and footer: one colgroup, the columns at their caps and the filler after them.
    expect(tables).toHaveLength(3);

    for (const table of tables) {
      expect(table.style.width, "the table as wide as the viewport").toBe("800px");
      const cols = [...table.querySelectorAll("col")];
      expect(cols.map(col => col.dataset.ledgerFiller !== undefined)).toEqual([false, false, true]);
      expect(cols[2]?.style.width, "the filler takes what the columns leave").toBe("600px");
    }

    const rows = [...container.querySelectorAll(":scope .ledger-table tr")];
    expect(rows, "the header row, three body rows and the footer row").toHaveLength(5);

    for (const row of rows) {
      const [filler] = fillerCells(row);
      expect(filler, "every row carries one").toBeDefined();
      expect(row.lastElementChild, "after the columns").toBe(filler);
      expect(filler?.getAttribute("aria-hidden"), "out of the accessibility tree").toBe("true");
      expect(filler?.hasAttribute("role"), "and no cell of the ARIA table").toBe(false);
      expect(filler?.childNodes, "with nothing in it").toHaveLength(0);
    }

    // The filler is no column: the engine's own widths stay the columns' caps.
    const root = container.querySelector<HTMLElement>(".ledger-root")!;
    expect(root.style.getPropertyValue("--ledger-col-width-name")).toBe("120px");
    expect(root.style.getPropertyValue("--ledger-col-width-age")).toBe("80px");
  });

  it("stands between the scrolling columns and the end-pinned ones, which keep the viewport's end", () => {
    const { container } = at800(() => render(
      <DataTable
        columns={capped}
        data={people}
        defaultColumnPinning={{ start: [], end: ["name"] }}
        getRowId={getRowId}
      />,
      { wrapper }
    ));

    const cols = [...container.querySelectorAll<HTMLTableColElement>(":scope .ledger-header col")];
    expect(cols.map(col => col.dataset.ledgerFiller === undefined ? col.getAttribute("style") : "filler")).toEqual([
      "width: var(--ledger-col-width-age);",
      "filler",
      "width: var(--ledger-col-width-name);"
    ]);

    for (const row of container.querySelectorAll(":scope .ledger-table tr")) {
      const cells = [...row.querySelectorAll<HTMLElement>(":scope > *")];
      expect(cells.findIndex(cell => Object.hasOwn(cell.dataset, "ledgerFiller")), "before the end-pinned cell").toBe(1);
      expect(cells[2]?.dataset.pinned).toBe("end");
    }
  });

  it("is spanned by a full-width row and left empty by the skeleton", () => {
    const expanded = at800(() => render(
      <DataTable
        columns={capped}
        data={people}
        defaultExpanded={{ 1: true }}
        getRowId={getRowId}
        renderDetailPanel={row => row.original.name}
      />,
      { wrapper }
    ));
    const panel = expanded.container.querySelector<HTMLTableCellElement>(".ledger-detail-panel");

    // The expander, the two columns and the filler.
    expect(panel?.colSpan).toBe(4);
    expanded.unmount();

    const loading = at800(() => render(
      <DataTable loading columns={capped} data={[]} getRowId={getRowId} />,
      { wrapper }
    ));
    const skeletonRow = loading.container.querySelector(":scope .ledger-scroller tr")!;

    expect(skeletonRow.querySelectorAll(".mantine-Skeleton-root"), "a bar over each column").toHaveLength(2);
    expect(fillerCells(skeletonRow)[0]?.childNodes, "and none over the filler").toHaveLength(0);
  });

  it("is part of its row: a click there is the row's", () => {
    const onRowClick = vi.fn();
    const { container } = at800(() => render(
      <DataTable columns={capped} data={people} getRowId={getRowId} onRowClick={onRowClick} />,
      { wrapper }
    ));
    const row = container.querySelector(":scope .ledger-scroller .ledger-row")!;

    fireEvent.click(fillerCells(row)[0]!);

    expect(onRowClick).toHaveBeenCalledTimes(1);
    expect(onRowClick.mock.calls[0]?.[0].id).toBe("1");
  });

  it("is not drawn where the columns fill the viewport or overflow it", () => {
    const growing = at800(() => render(
      <DataTable columns={columns} data={people} getRowId={getRowId} />,
      { wrapper }
    ));

    expect(growing.container.querySelector("[data-ledger-filler]"), "a grow column takes the surplus").toBeNull();
    expect(growing.container.querySelector<HTMLTableElement>(".ledger-table")?.style.width).toBe("800px");
    growing.unmount();

    const wide = capped.map(column => {
      return {
        ...column,
        size: 500,
        maxSize: 500
      };
    });
    const overflowing = at800(() => render(
      <DataTable columns={wide} data={people} getRowId={getRowId} />,
      { wrapper }
    ));

    expect(overflowing.container.querySelector("[data-ledger-filler]"), "nothing is left over").toBeNull();
    expect(overflowing.container.querySelector<HTMLTableElement>(".ledger-table")?.style.width).toBe("1000px");
  });

  it("writes the measured viewport width separately from the overflowing table width for sticky detail panels", () => {
    const unmeasured = render(
      <DataTable
        columns={columns}
        data={people}
        defaultExpanded={{ 1: true }}
        getRowId={getRowId}
        renderDetailPanel={row => <div data-testid="panel">{row.original.name}</div>}
      />,
      { wrapper }
    );

    expect(
      unmeasured.container.querySelector<HTMLElement>(".ledger-root")?.style.getPropertyValue("--ledger-viewport-width"),
      "omitted before layout so headless max-width stays none"
    ).toBe("");
    unmeasured.unmount();

    const wide = capped.map(column => {
      return {
        ...column,
        size: 500,
        maxSize: 500
      };
    });
    const overflowing = at800(() => render(
      <DataTable
        columns={wide}
        data={people}
        defaultExpanded={{ 1: true }}
        getRowId={getRowId}
        renderDetailPanel={row => <div data-testid="panel">{row.original.name}</div>}
      />,
      { wrapper }
    ));
    const rootStyle = overflowing.container.querySelector<HTMLElement>(".ledger-root")!.style;
    const detailContent = overflowing.container.querySelector<HTMLElement>(":scope .ledger-detail-panel > [data-detail-content]");

    expect(rootStyle.getPropertyValue("--ledger-viewport-width")).toBe("800px");
    expect(overflowing.container.querySelector<HTMLTableElement>(":scope .ledger-table")?.style.width).toBe("1046px");
    expect(detailContent?.querySelector(":scope [data-testid=\"panel\"]")?.textContent).toBe("Carol");
  });
});

describe("getRowLabel and safe row announcement fallback", () => {
  it("uses getRowLabel for active-row announcements when provided", () => {
    const { container } = render(
      <DataTable
        enableActiveRow
        columns={columns}
        data={people}
        getRowId={getRowId}
        getRowLabel={row => `Entry ${row.index + 1}`}
      />,
      { wrapper }
    );

    const announcer = container.querySelector(":scope [aria-live=\"polite\"]") as HTMLElement;
    fireEvent.click(container.querySelector(":scope [data-row-id=\"2\"] td") as Element);
    expect(announcer.textContent).toBe(defaultLabels.currentRow("Entry 2", 2, people.length));
  });

  it("falls back to labels.rowLabel(index) rather than [object Object] or row.id for object, null, or blank leading values", () => {
    interface RowWithObject {
      key: string;
      item: number | string | { id: string; title: string } | null;
    }

    const rows: RowWithObject[] = [
      { key: "opaque-1", item: { id: "i1", title: "Bolt" } },
      { key: "opaque-2", item: null },
      { key: "opaque-3", item: NaN },
      { key: "opaque-4", item: " ".repeat(3) }
    ];
    const objectColumns: Array<ColumnDef<RowWithObject, any>> = [
      {
        accessorKey: "item",
        header: "Item",
        cell: () => "cell"
      }
    ];

    const { container } = render(
      <DataTable
        enableActiveRow
        columns={objectColumns}
        data={rows}
        getRowId={row => row.key}
      />,
      { wrapper }
    );

    const announcer = container.querySelector(":scope [aria-live=\"polite\"]") as HTMLElement;

    for (const [index, row] of rows.entries()) {
      fireEvent.click(container.querySelector(`:scope [data-row-id="${CSS.escape(row.key)}"] td`) as Element);
      expect(announcer.textContent).toBe(defaultLabels.currentRow(`Row ${index + 1}`, index + 1, rows.length));
      expect(announcer.textContent).not.toContain("[object Object]");
      expect(announcer.textContent).not.toContain("opaque-");
    }
  });
});

describe("scrollbars=\"x\"", () => {
  it("scrolls sideways alone in the ScrollArea every table has, and mirrors scrollLeft", () => {
    const handle = createRef<DataTableHandle<Person>>();
    const onViewportScroll = vi.fn();
    const footedColumns: Array<ColumnDef<Person, any>> = [
      {
        accessorKey: "name",
        header: "Name",
        footer: "Total"
      },
      {
        accessorKey: "age",
        header: "Age",
        footer: "95"
      }
    ];

    const { container } = render(
      <DataTable
        enableActiveRow
        columns={footedColumns}
        data={people}
        getRowId={getRowId}
        handleRef={handle}
        scrollbars="x"
        viewportProps={{ onScroll: onViewportScroll }}
      />,
      { wrapper }
    );

    const root = container.querySelector<HTMLElement>(".ledger-root")!;
    expect(root.dataset.scrollbars).toBe("x");

    const viewport = container.querySelector<HTMLElement>(":scope .ledger-scroller.mantine-ScrollArea-root > .mantine-ScrollArea-viewport")!;
    expect([viewport.style.overflowX, viewport.style.overflowY]).toEqual(["scroll", "hidden"]);
    expect(viewport.getAttribute("role")).toBe("rowgroup");
    expect(handle.current?.viewport).toBe(viewport);

    const header = container.querySelector<HTMLElement>(".ledger-header")!;
    const footer = container.querySelector<HTMLElement>(".ledger-footer")!;
    Object.defineProperties(viewport, {
      scrollWidth: { configurable: true, value: 1200 },
      clientWidth: { configurable: true, value: 600 }
    });
    viewport.scrollLeft = 180;
    fireEvent.scroll(viewport);

    expect(header.scrollLeft).toBe(180);
    expect(footer.scrollLeft).toBe(180);
    expect(root.dataset.scrolledStart).toBe("true");
    expect(root.dataset.scrolledEnd).toBe("true");
    expect(onViewportScroll).toHaveBeenCalledTimes(1);

    // Active-row keyboard navigation works on the horizontal viewport identically.
    fireEvent.keyDown(viewport, { key: "ArrowDown" });
    expect(container.querySelector<HTMLElement>("[data-row-id=\"1\"]")?.dataset.active).toBe("true");
  });

  it("ignores vertical overflow for overscroll, underfilled, and focus stop under scrollbars=\"x\"", () => {
    const scrollHeight = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(600);
    const clientHeight = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(200);
    const offsetHeight = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(100);

    try {
      const { container } = render(
        <DataTable columns={columns} data={people} getRowId={getRowId} scrollbars="x" />,
        { wrapper }
      );
      const root = container.querySelector<HTMLElement>(".ledger-root")!;
      const viewport = container.querySelector<HTMLElement>(":scope .mantine-ScrollArea-viewport")!;

      expect(viewport.style.overscrollBehaviorY).toBe("auto");
      expect(viewport.hasAttribute("tabindex")).toBe(false);
      expect(root.dataset.underfilled).toBeUndefined();
    } finally {
      scrollHeight.mockRestore();
      clientHeight.mockRestore();
      offsetHeight.mockRestore();
    }
  });

  it("renders all rows without row virtualization and keeps onEndReached inert under scrollbars=\"x\"", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const onEndReached = vi.fn();

    try {
      const { container } = render(
        <DataTable
          virtualizedRows
          columns={columns}
          data={people}
          getRowId={getRowId}
          scrollbars="x"
          onEndReached={onEndReached}
        />,
        { wrapper }
      );

      expect(container.querySelectorAll(":scope .ledger-tbody [data-row-id]")).toHaveLength(people.length);
      expect(container.querySelector<HTMLElement>(".ledger-root")?.dataset.virtualizedRows).toBeUndefined();
      expect(onEndReached).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("virtualizedRows"));
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("onEndReached"));
    } finally {
      warn.mockRestore();
    }
  });
});
