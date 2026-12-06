import type { ReactNode } from "react";

import type { ColumnDef } from "./types";

import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

function renderReorderable() {
  const onColumnOrderChange = vi.fn();
  const utils = render(
    <DataTable
      enableColumnOrdering
      columns={columns}
      data={people}
      getRowId={person => person.id}
      onColumnOrderChange={onColumnOrderChange}
    />,
    { wrapper }
  );
  const header = (id: string) => utils.container.querySelector(`[data-ledger-column-id="${CSS.escape(id)}"]`) as HTMLElement;

  return { onColumnOrderChange, header };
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

  it("abandons a cancelled drag instead of committing it on the next pointerup", () => {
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
});
