import type { ReactNode } from "react";

import type { ColumnDef } from "./types";

import { MantineProvider } from "@mantine/core";
import { act, fireEvent, render } from "@testing-library/react";
import { StrictMode } from "react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from "vitest";

import { DataTable } from "./data-table";

interface Person {
  id: string;
  name: string;
  tags: string[];
}

const people: Person[] = [
  {
    id: "1",
    name: "Carol",
    tags: ["alpha", "beta"]
  }
];

const getRowId = (person: Person) => person.id;

function wrapper({ children }: { children: ReactNode }) {
  return (
    <StrictMode>
      <MantineProvider>{children}</MantineProvider>
    </StrictMode>
  );
}

/**
 * jsdom reports 0 for both scrollWidth and clientWidth, so overflow is simulated by defining
 * them on the element under test.
 */
function setOverflow(element: HTMLElement, overflowing: boolean) {
  Object.defineProperties(element, {
    scrollWidth: {
      configurable: true,
      value: overflowing ? 200 : 100
    },
    clientWidth: {
      configurable: true,
      value: 100
    }
  });
}

/**
 * As long as a tooltip lets its text be pointed at before it comes.
 */
function wait() {
  act(() => {
    vi.advanceTimersByTime(500);
  });
}

function said(): string | null {
  return document.querySelector("[role=tooltip]")?.textContent ?? null;
}

const columns: Array<ColumnDef<Person, any>> = [
  {
    accessorKey: "tags",
    header: "Tags",
    // A custom renderer: the accessor value is an array, which is no text by itself.
    cell: context => context.getValue<string[]>().join(" · "),
    meta: { truncate: true }
  }
];

function draw(table: ReactNode = <DataTable columns={columns} data={people} getRowId={getRowId} />) {
  const { container } = render(table, { wrapper });

  return {
    cell: container.querySelector<HTMLElement>(":scope .ledger-cell [data-truncate]")!,
    header: container.querySelector<HTMLElement>(":scope .ledger-header-cell [data-truncate]")!
  };
}

describe("truncation tooltip", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("says the whole of a cut cell as it is drawn, once it has been pointed at for a while", () => {
    const { cell } = draw();
    setOverflow(cell, true);

    fireEvent.pointerOver(cell);
    expect(said()).toBeNull();

    wait();
    expect(said()).toBe("alpha · beta");
    expect(cell.getAttribute("title")).toBeNull();
  });

  it("says nothing of a text that fits", () => {
    const { cell } = draw();
    setOverflow(cell, false);

    fireEvent.pointerOver(cell);
    wait();

    expect(said()).toBeNull();
  });

  it("says a cut header label too", () => {
    const { header } = draw();
    setOverflow(header, true);

    fireEvent.pointerOver(header);
    wait();

    expect(said()).toBe("Tags");
  });

  it("says of a cell that cuts a part of itself that part", () => {
    const { cell } = draw((
      <DataTable
        data={people}
        getRowId={getRowId}
        columns={[
          {
            accessorKey: "name",
            header: "Name",
            cell: context => (
              <>
                <b style={{ textOverflow: "ellipsis" }}>{context.getValue<string>()}</b>
                <i>new</i>
              </>
            ),
            meta: { truncate: true }
          }
        ]}
      />
    ));
    setOverflow(cell, false);
    setOverflow(cell.querySelector("b")!, true);

    fireEvent.pointerOver(cell.querySelector("i")!);
    wait();

    expect(said()).toBe("Carol");
  });

  it.each([
    ["the pointer goes on", (cell: HTMLElement) => fireEvent.pointerOver(cell.closest("td")!)],
    ["the table is left", (cell: HTMLElement) => fireEvent.pointerLeave(cell.closest(".ledger-main")!)],
    ["something is pressed", (cell: HTMLElement) => fireEvent.pointerDown(cell)],
    ["a key is pressed", () => fireEvent.keyDown(document.body, { key: "Escape" })]
  ])("goes once %s", (_, leave) => {
    const { cell } = draw();
    setOverflow(cell, true);
    fireEvent.pointerOver(cell);
    wait();
    expect(said()).not.toBeNull();

    leave(cell);
    wait();

    expect(said()).toBeNull();
  });

  it("does not come for a finger, nor while something is dragged", () => {
    const { cell } = draw();
    setOverflow(cell, true);

    fireEvent.pointerOver(cell, { pointerType: "touch" });
    wait();
    expect(said()).toBeNull();

    fireEvent.pointerOver(cell, { buttons: 1 });
    wait();
    expect(said()).toBeNull();
  });
});
