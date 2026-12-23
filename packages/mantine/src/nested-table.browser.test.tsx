/**
 * A table inside a row's panel (docs/styling.md#a-table-inside-a-table): the two wear the same classes, and
 * each is drawn by what it was itself given.
 */
import type { ReactNode } from "react";

import type { DataTableProps } from "./data-table-props";
import type { ColumnDef } from "./types";

import { MantineProvider } from "@mantine/core";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { DataTable } from "./data-table";

import "@mantine/core/styles.css";
import "./styles.css";

interface Line {
  id: string;
  article: string;
}

function lines(prefix: string, count: number): Line[] {
  return Array.from({ length: count }, (_, index) => {
    return { id: `${prefix}-${index}`, article: `${prefix} article ${index}` };
  });
}

const COLUMNS: Array<ColumnDef<Line, any>> = ["number", "article", "ordered", "due"].map(id => {
  return {
    id,
    header: id,
    footer: id,
    size: 150,
    accessorFn: ({ article }: Line) => `${id} ${article}`
  };
});

/**
 * All that a table is told of how its rows and cells are drawn, with empty body under its last row.
 */
const DRESSED = {
  defaultColumnPinning: { start: ["number"], end: ["due"] },
  enableColumnResizing: true,
  h: 620,
  highlightOnHover: true,
  size: "xs",
  striped: true,
  withBottomBorder: true,
  withColumnBorders: true,
  withRowBorders: true,
  withTableBorder: true
} satisfies Partial<DataTableProps<Line>>;

const PLAIN = {
  defaultColumnPinning: { start: ["number"], end: ["due"] },
  enableColumnResizing: true,
  highlightOnHover: false,
  size: "md",
  striped: false,
  withBottomBorder: false,
  withColumnBorders: false,
  withRowBorders: false,
  withTableBorder: false
} satisfies Partial<DataTableProps<Line>>;

/**
 * The inner table's room, less than its columns take, so that it scrolls sideways.
 */
const INNER_WIDTH = 400;

function wrapper({ children }: { children: ReactNode }) {
  return <MantineProvider>{children}</MantineProvider>;
}

function inner(props: Partial<DataTableProps<Line>>) {
  return (
    <div data-testid="inner" style={{ width: INNER_WIDTH }}>
      <DataTable<Line>
        columnGrow={false}
        columns={COLUMNS}
        data={lines("inner", 3)}
        getRowId={({ id }) => id}
        rowHeight={40}
        {...props as object}
      />
    </div>
  );
}

/**
 * A table of two rows, the first with the inner one in its panel.
 */
function host(props: Partial<DataTableProps<Line>>, own: Partial<DataTableProps<Line>>) {
  return (
    <DataTable<Line>
      columnGrow={false}
      columns={COLUMNS}
      data={lines("host", 2)}
      defaultExpanded={{ "host-0": true }}
      getRowId={({ id }) => id}
      renderDetailPanel={() => inner(own)}
      w={560}
      {...props as object}
    />
  );
}

async function frames(count: number): Promise<void> {
  for (let frame = 0; frame < count; frame += 1) {
    await new Promise(resolve => {
      requestAnimationFrame(resolve);
    });
  }
}

const PSEUDO_ELEMENTS = [undefined, "::before", "::after"];

/**
 * What a table is not painted by: its properties, which are how it says the rest, the margins at which what
 * scrolls it from without stops, which are the outer one's to say, and an inherited word on captions.
 */
const NOT_PAINTED = /^--|^scroll-margin|^caption-side$/;

/**
 * What is drawn of the inner table: each of its parts by its place in it, with every property it is painted by.
 */
function drawing(): Record<string, string> {
  const root = screen.getByTestId("inner").querySelector(".ledger-root")!;
  const drawn: Record<string, string> = {};

  for (const [index, element] of [root, ...root.querySelectorAll("*")].entries()) {
    for (const pseudoElement of PSEUDO_ELEMENTS) {
      const style = getComputedStyle(element, pseudoElement);
      // One with nothing in it is not drawn, and says as much by its `content`.
      const painted = pseudoElement !== undefined && style.content === "none"
        ? ["content"]
        : [...style].filter(property => !NOT_PAINTED.test(property));

      for (const property of painted) {
        drawn[`${index} ${element.tagName}.${element.classList[0] ?? ""}${pseudoElement ?? ""} ${property}`] = style.getPropertyValue(property);
      }
    }
  }

  return drawn;
}

function differences(one: Record<string, string>, other: Record<string, string>): string[] {
  return Object.keys({ ...one, ...other })
    .filter(key => one[key] !== other[key])
    .map(key => `${key}: ${String(one[key])} → ${String(other[key])}`);
}

/**
 * How long Mantine draws the thumb of a scrollbar it has not measured, and the least it draws of one it has.
 */
const SHORTEST_THUMB = 18;

/**
 * The pointer over the second row, once the bar that comes with it has been measured.
 */
async function hoverRow(): Promise<void> {
  await userEvent.hover(screen.getByText("article inner article 1"));
  await expect
    .poll(() => screen.getByTestId("inner").querySelector<HTMLElement>(":scope [data-orientation=\"horizontal\"] .mantine-ScrollArea-thumb")?.offsetWidth)
    .toBeGreaterThan(SHORTEST_THUMB);
  await frames(3);
}

describe("a table inside a row's panel", () => {
  it.each([
    {
      what: "plain, in one that is dressed",
      own: PLAIN,
      outer: DRESSED
    },
    {
      what: "dressed, in one that is plain",
      own: DRESSED,
      outer: PLAIN
    }
  ])("is drawn as it is alone: $what", async ({ own, outer }) => {
    const { unmount } = render(inner(own), { wrapper });
    await frames(6);
    await hoverRow();
    const alone = drawing();

    unmount();
    render(host(outer, own), { wrapper });
    await frames(6);
    document.querySelector(".ledger-scroller > [data-scrollarea-viewport]")!.scrollTo({ left: 20 });
    await frames(3);
    await hoverRow();

    expect(differences(alone, drawing())).toEqual([]);
  });

  it("stands on a panel that takes no ground from the pointer, which is over it as long as it is over the table", async () => {
    render(host(DRESSED, PLAIN), { wrapper });
    await frames(6);
    await hoverRow();

    expect(getComputedStyle(document.querySelector(".ledger-detail-panel")!).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  });
});
