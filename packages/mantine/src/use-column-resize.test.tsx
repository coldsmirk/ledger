import type { ReactNode } from "react";

import type { ColumnDef } from "./types";

import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen } from "@testing-library/react";
import { startTransition, StrictMode, Suspense, useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { DataTable } from "./data-table";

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
  }
];

const columns: Array<ColumnDef<Person, any>> = [
  {
    accessorKey: "name",
    header: "Name",
    size: 120,
    minSize: 60
  },
  { accessorKey: "age", header: "Age" }
];

function wrapper({ children }: { children: ReactNode }) {
  return (
    <StrictMode>
      <MantineProvider>{children}</MantineProvider>
    </StrictMode>
  );
}

function renderResizable() {
  const onColumnSizingChange = vi.fn();
  const utils = render(
    <DataTable
      enableColumnResizing
      columns={columns}
      data={people}
      getRowId={person => person.id}
      onColumnSizingChange={onColumnSizingChange}
    />,
    { wrapper }
  );
  const resizer = utils.container.querySelector(":scope .ledger-header .ledger-resizer");
  expect(resizer).toBeTruthy();

  return { onColumnSizingChange, resizer: resizer as Element };
}

function Blocker({ blocked, promise }: { blocked: boolean; promise: Promise<void> }) {
  if (blocked) {
    throw promise;
  }

  return null;
}

const resizer = () => document.querySelector(":scope .ledger-header .ledger-resizer") as Element;

/**
 * The line that shows where the edge in hand would land.
 */
const guide = () => document.querySelector<HTMLElement>(".ledger-resize-guide")!;

describe("useColumnResize", () => {
  it("gives the column its width once, 1:1 from the engine-resolved one, as the pointer lets go", () => {
    const { onColumnSizingChange, resizer } = renderResizable();

    expect(guide().hidden).toBe(true);

    fireEvent.pointerDown(resizer, { button: 0, clientX: 300 });
    fireEvent.pointerMove(document, { clientX: 320 });
    fireEvent.pointerMove(document, { clientX: 345 });
    expect(guide().hidden).toBe(false);
    expect(onColumnSizingChange).not.toHaveBeenCalled();

    fireEvent.pointerUp(document, { clientX: 345 });
    expect(guide().hidden).toBe(true);
    expect(onColumnSizingChange.mock.calls).toEqual([[{ name: 165 }]]);

    // The session ended — further movement changes nothing.
    fireEvent.pointerMove(document, { clientX: 500 });
    fireEvent.pointerUp(document, { clientX: 500 });
    expect(guide().hidden).toBe(true);
    expect(onColumnSizingChange).toHaveBeenCalledTimes(1);
  });

  it("goes no lower than the column's minSize", () => {
    const { onColumnSizingChange, resizer } = renderResizable();

    fireEvent.pointerDown(resizer, { button: 0, clientX: 300 });
    fireEvent.pointerMove(document, { clientX: -600 });
    fireEvent.pointerUp(document, { clientX: -600 });

    expect(onColumnSizingChange.mock.calls).toEqual([[{ name: 60 }]]);
  });

  it("marks the header whose edge is in hand, and draws nothing else of the table for it", () => {
    const renderCell = vi.fn(() => "cell");
    const renderHeader = vi.fn(() => "Age");
    const drawn: Array<ColumnDef<Person, any>> = [
      columns[0]!,
      {
        accessorKey: "age",
        header: renderHeader,
        cell: renderCell
      }
    ];

    render(<DataTable enableColumnResizing columns={drawn} data={people} getRowId={person => person.id} />, { wrapper });

    const head = document.querySelector(":scope .ledger-header-cell") as Element;
    renderCell.mockClear();
    renderHeader.mockClear();

    fireEvent.pointerDown(resizer(), { button: 0, clientX: 300 });
    fireEvent.pointerMove(document, { clientX: 340 });
    expect(head).toHaveAttribute("data-resizing");
    expect(resizer()).toHaveAttribute("data-resizing");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(head).not.toHaveAttribute("data-resizing");
    expect(resizer()).not.toHaveAttribute("data-resizing");

    expect(renderHeader).not.toHaveBeenCalled();
    expect(renderCell).not.toHaveBeenCalled();
  });

  it("follows the pointer that pressed the edge, and no other", () => {
    const { onColumnSizingChange, resizer } = renderResizable();

    fireEvent.pointerDown(resizer, {
      button: 0,
      clientX: 300,
      pointerId: 1
    });

    // A second finger, elsewhere on the page.
    fireEvent.pointerMove(document, { clientX: 700, pointerId: 2 });
    fireEvent.pointerUp(document, { clientX: 700, pointerId: 2 });
    expect(guide().hidden).toBe(true);
    expect(onColumnSizingChange).not.toHaveBeenCalled();

    fireEvent.pointerMove(document, { clientX: 330, pointerId: 1 });
    fireEvent.pointerUp(document, { clientX: 330, pointerId: 1 });
    expect(onColumnSizingChange.mock.calls).toEqual([[{ name: 150 }]]);
  });

  it("drags from the width on screen, not one a discarded render named", () => {
    const onColumnSizingChange = vi.fn();
    const blocker = Promise.withResolvers<void>();

    function Blocker({ blocked }: { blocked: boolean }) {
      if (blocked) {
        throw blocker.promise;
      }

      return null;
    }

    function Harness() {
      const [sizing, setSizing] = useState<Record<string, number>>({ name: 120 });
      const [blocked, setBlocked] = useState(false);

      return (
        <>
          <DataTable
            enableColumnResizing
            columns={columns}
            columnSizing={sizing}
            data={people}
            getRowId={person => person.id}
            onColumnSizingChange={next => {
              onColumnSizingChange(next);
              setSizing(next);
            }}
          />

          <button
            type="button"
            onClick={() => startTransition(() => {
              setSizing({ name: 400 });
              setBlocked(true);
            })}
          >
            widen
          </button>

          <Suspense fallback={<div>waiting</div>}>
            <Blocker blocked={blocked} />
          </Suspense>
        </>
      );
    }

    render(<Harness />, { wrapper });

    // The transition renders the column at 400 and is then thrown away, because a sibling
    // suspends. The column on screen is still 120 wide.
    fireEvent.click(screen.getByRole("button", { name: "widen" }));

    fireEvent.pointerDown(resizer(), { button: 0, clientX: 300 });
    fireEvent.pointerMove(document, { clientX: 310 });
    fireEvent.pointerUp(document);

    // A drag is 1:1 from the edge the user grabbed, and the edge they grabbed is the one on
    // screen. Departing from 400 would jump the column the moment it is touched.
    expect(onColumnSizingChange).toHaveBeenLastCalledWith({ name: 130 });
  });

  it("clamps a drag to the constraints of the render on screen", () => {
    const onColumnSizingChange = vi.fn();
    const blocker = Promise.withResolvers<void>();
    const narrow: Array<ColumnDef<Person, any>> = [
      {
        accessorKey: "name",
        header: "Name",
        size: 120,
        minSize: 60,
        maxSize: 130
      },
      { accessorKey: "age", header: "Age" }
    ];

    function Harness() {
      const [defs, setDefs] = useState(() => columns);
      const [blocked, setBlocked] = useState(false);

      return (
        <>
          <DataTable
            enableColumnResizing
            columns={defs}
            data={people}
            getRowId={person => person.id}
            onColumnSizingChange={onColumnSizingChange}
          />

          <button
            type="button"
            onClick={() => startTransition(() => {
              setDefs(narrow);
              setBlocked(true);
            })}
          >
            cap
          </button>

          <Suspense fallback={<div>waiting</div>}>
            <Blocker blocked={blocked} promise={blocker.promise} />
          </Suspense>
        </>
      );
    }

    render(<Harness />, { wrapper });

    // A maxSize nobody ever saw may not stop the drag the user is making.
    fireEvent.click(screen.getByRole("button", { name: "cap" }));

    fireEvent.pointerDown(resizer(), { button: 0, clientX: 300 });
    fireEvent.pointerMove(document, { clientX: 400 });
    fireEvent.pointerUp(document);

    expect(onColumnSizingChange).toHaveBeenLastCalledWith({ name: 220 });
  });

  it("autosizes a column a discarded render removed", () => {
    const onColumnSizingChange = vi.fn();
    const blocker = Promise.withResolvers<void>();
    const withoutName: Array<ColumnDef<Person, any>> = [{ accessorKey: "age", header: "Age" }];

    function Harness() {
      const [defs, setDefs] = useState(() => columns);
      const [blocked, setBlocked] = useState(false);

      return (
        <>
          <DataTable
            enableColumnResizing
            columns={defs}
            data={people}
            getRowId={person => person.id}
            onColumnSizingChange={onColumnSizingChange}
          />

          <button
            type="button"
            onClick={() => startTransition(() => {
              setDefs(withoutName);
              setBlocked(true);
            })}
          >
            drop
          </button>

          <Suspense fallback={<div>waiting</div>}>
            <Blocker blocked={blocked} promise={blocker.promise} />
          </Suspense>
        </>
      );
    }

    render(<Harness />, { wrapper });
    fireEvent.click(screen.getByRole("button", { name: "drop" }));

    for (const cell of document.querySelectorAll<HTMLElement>(".ledger-tbody td[data-ledger-column-id=\"name\"]")) {
      Object.defineProperty(cell, "scrollWidth", { configurable: true, value: 252 });
    }

    fireEvent.doubleClick(resizer());

    expect(onColumnSizingChange).toHaveBeenLastCalledWith({ name: 260 });
  });

  it("autosizes to the footer when the footer is the widest thing rendered", () => {
    const onColumnSizingChange = vi.fn();
    const withFooter: Array<ColumnDef<Person, any>> = [
      {
        accessorKey: "name",
        header: "Name",
        footer: "Grand total across every region",
        size: 120,
        minSize: 60
      },
      { accessorKey: "age", header: "Age" }
    ];

    render(
      <DataTable
        enableColumnResizing
        columns={withFooter}
        data={people}
        getRowId={person => person.id}
        onColumnSizingChange={onColumnSizingChange}
      />,
      { wrapper }
    );

    for (const cell of document.querySelectorAll<HTMLElement>(".ledger-tbody td[data-ledger-column-id=\"name\"]")) {
      Object.defineProperty(cell, "scrollWidth", { configurable: true, value: 100 });
    }

    const footerCell = document.querySelector<HTMLElement>(".ledger-footer .ledger-footer-cell");
    expect(footerCell).toBeTruthy();
    Object.defineProperty(footerCell as HTMLElement, "scrollWidth", { configurable: true, value: 300 });

    // "Fit the rendered content" means everything rendered: a totals row is content the column
    // has to hold, and a fit that clips it is not a fit.
    fireEvent.doubleClick(resizer());

    expect(onColumnSizingChange).toHaveBeenLastCalledWith({ name: 308 });
  });

  it("gives nothing once the column whose edge is in hand has left", () => {
    const onColumnSizingChange = vi.fn();
    const withoutName: Array<ColumnDef<Person, any>> = [{ accessorKey: "age", header: "Age" }];

    function Harness() {
      const [defs, setDefs] = useState(() => columns);

      return (
        <>
          <DataTable
            enableColumnResizing
            columns={defs}
            data={people}
            getRowId={person => person.id}
            onColumnSizingChange={onColumnSizingChange}
          />

          <button type="button" onClick={() => setDefs(withoutName)}>
            drop
          </button>
        </>
      );
    }

    render(<Harness />, { wrapper });

    fireEvent.pointerDown(resizer(), { button: 0, clientX: 300 });
    fireEvent.pointerMove(document, { clientX: 320 });
    expect(guide().hidden).toBe(false);

    // A real render takes the column away mid-drag, and the handle with it: the pointer is dragging
    // nothing, and must not give a width to a column that is not there.
    fireEvent.click(screen.getByRole("button", { name: "drop" }));
    expect(guide().hidden).toBe(true);

    fireEvent.pointerMove(document, { clientX: 500 });
    fireEvent.pointerUp(document, { clientX: 500 });
    expect(guide().hidden).toBe(true);
    expect(onColumnSizingChange).not.toHaveBeenCalled();
  });

  it("autosizes to the constraints of the render on screen", () => {
    const onColumnSizingChange = vi.fn();
    const blocker = Promise.withResolvers<void>();
    const capped: Array<ColumnDef<Person, any>> = [
      {
        accessorKey: "name",
        header: "Name",
        size: 120,
        minSize: 60,
        maxSize: 130
      },
      { accessorKey: "age", header: "Age" }
    ];

    function Harness() {
      const [defs, setDefs] = useState(() => columns);
      const [blocked, setBlocked] = useState(false);

      return (
        <>
          <DataTable
            enableColumnResizing
            columns={defs}
            data={people}
            getRowId={person => person.id}
            onColumnSizingChange={onColumnSizingChange}
          />

          <button
            type="button"
            onClick={() => startTransition(() => {
              setDefs(capped);
              setBlocked(true);
            })}
          >
            cap
          </button>

          <Suspense fallback={<div>waiting</div>}>
            <Blocker blocked={blocked} promise={blocker.promise} />
          </Suspense>
        </>
      );
    }

    render(<Harness />, { wrapper });
    fireEvent.click(screen.getByRole("button", { name: "cap" }));

    for (const cell of document.querySelectorAll<HTMLElement>(".ledger-tbody td[data-ledger-column-id=\"name\"]")) {
      Object.defineProperty(cell, "scrollWidth", { configurable: true, value: 252 });
    }

    // A maxSize nobody ever saw may not decide how wide the fit is allowed to be.
    fireEvent.doubleClick(resizer());

    expect(onColumnSizingChange).toHaveBeenLastCalledWith({ name: 260 });
  });

  it.each([
    { how: "Escape", end: () => fireEvent.keyDown(document, { key: "Escape" }) },
    // A touch pan or OS gesture aborts the pointer stream without a pointerup.
    { how: "the browser, for a gesture of its own", end: () => fireEvent.pointerCancel(document) }
  ])("gives nothing where the drag is ended by $how", ({ end }) => {
    const { onColumnSizingChange, resizer } = renderResizable();

    fireEvent.pointerDown(resizer, { button: 0, clientX: 300 });
    fireEvent.pointerMove(document, { clientX: 340 });
    end();
    expect(guide().hidden).toBe(true);

    fireEvent.pointerMove(document, { clientX: 500 });
    fireEvent.pointerUp(document, { clientX: 500 });
    expect(guide().hidden).toBe(true);
    expect(onColumnSizingChange).not.toHaveBeenCalled();
  });

  it("draws no line and gives no width where the edge is pressed and not moved", () => {
    const { onColumnSizingChange, resizer } = renderResizable();

    fireEvent.pointerDown(resizer, { button: 0, clientX: 300 });
    // Browsers send one where the pointer stands as what is under it changes.
    fireEvent.pointerMove(document, { clientX: 300 });
    expect(guide().hidden).toBe(true);

    fireEvent.pointerUp(document);
    expect(onColumnSizingChange).not.toHaveBeenCalled();
  });

  it("gives no width where the edge comes back to where it was pressed", () => {
    const { onColumnSizingChange, resizer } = renderResizable();

    fireEvent.pointerDown(resizer, { button: 0, clientX: 300 });
    fireEvent.pointerMove(document, { clientX: 340 });
    fireEvent.pointerMove(document, { clientX: 300 });
    // The line stays with the edge all the same: it is still in hand.
    expect(guide().hidden).toBe(false);

    fireEvent.pointerUp(document);
    expect(onColumnSizingChange).not.toHaveBeenCalled();
  });

  it("autosizes the column to its rendered content on resizer double-click", () => {
    const { onColumnSizingChange, resizer } = renderResizable();

    // jsdom lays nothing out, so the rendered cells report a stubbed content width.
    const cells = document.querySelectorAll<HTMLElement>(".ledger-tbody td[data-ledger-column-id=\"name\"]");
    expect(cells.length).toBeGreaterThan(0);

    for (const cell of cells) {
      Object.defineProperty(cell, "scrollWidth", { configurable: true, value: 252 });
    }

    fireEvent.doubleClick(resizer);

    // Content width plus the breathing room.
    expect(onColumnSizingChange).toHaveBeenLastCalledWith({ name: 260 });
  });

  it("narrows a column wider than its content, and leaves the cells as it found them", () => {
    const { onColumnSizingChange, resizer } = renderResizable();
    const cells = [...document.querySelectorAll<HTMLElement>(".ledger-tbody td[data-ledger-column-id=\"name\"]")];

    // A fixed table lays every cell at its column's width: read in place, a 300px column reports
    // 300 whatever it holds. Measured as a block at its content's width, it reports the content.
    for (const cell of cells) {
      Object.defineProperty(cell, "scrollWidth", {
        configurable: true,
        get: () => cell.style.display === "block" && cell.style.width === "max-content" ? 90 : 300
      });
    }

    // Regression: the fit read the cell in place, so it could widen a column but never narrow it.
    fireEvent.doubleClick(resizer);

    expect(onColumnSizingChange).toHaveBeenLastCalledWith({ name: 98 });

    for (const cell of cells) {
      expect(cell.style.display).toBe("");
      expect(cell.style.width).toBe("");
      expect(cell.style.whiteSpace).toBe("");
    }
  });
});
