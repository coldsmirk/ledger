import type { MantineThemeOverride, TableTdProps } from "@mantine/core";

import type { DataTableProps } from "./data-table-props";
import type { ColumnDef } from "./types";

import { createTheme, MantineProvider, Table } from "@mantine/core";
import { render } from "@testing-library/react";
import { StrictMode } from "react";
import { describe, expect, it } from "vitest";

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

/**
 * A column to be pinned and one aligned to the end that cuts its text: each says something else on its cells.
 */
function columnsWith(cellProps?: () => Omit<TableTdProps, "ref">): Array<ColumnDef<Person, any>> {
  return [
    {
      accessorKey: "name",
      header: "Name",
      meta: { cellProps }
    },
    {
      accessorKey: "age",
      header: "Age",
      meta: {
        align: "end",
        truncate: true,
        cellProps
      }
    }
  ];
}

function draw(theme: MantineThemeOverride | undefined, props: Partial<DataTableProps<Person>> = {}): HTMLElement {
  const { container } = render(
    <StrictMode>
      <MantineProvider theme={theme}>
        <DataTable<Person>
          columnPinning={{ start: ["name"], end: [] }}
          columns={columnsWith()}
          data={people}
          getRowId={({ id }) => id}
          {...props as object}
        />
      </MantineProvider>
    </StrictMode>
  );

  return container.querySelector<HTMLElement>("tbody")!;
}

/**
 * Every row and cell drawn, by the attributes it bears, in whatever order those were set.
 */
function partsOf(body: HTMLElement) {
  return [...body.querySelectorAll("tr, td")].map(({ tagName, attributes }) => {
    return { tagName, attributes: Object.fromEntries([...attributes].map(({ name, value }) => [name, value])) };
  });
}

function nothing() {
  return {};
}

describe("a row and a cell with nothing of the host's on them", () => {
  it.each<{ what: string; theme: MantineThemeOverride | undefined }>([
    { what: "no theme", theme: undefined },
    {
      what: "a theme that dresses the parts of every Table",
      theme: createTheme({
        components: {
          Table: Table.extend({
            classNames: { tr: "their-row", td: "their-cell" },
            styles: { td: { letterSpacing: "1px" } },
            defaultProps: { attributes: { td: { "data-theirs": "yes" } } }
          })
        }
      })
    }
  ])("are drawn as Mantine's own components draw them, with $what", ({ theme }) => {
    // A hook that answers, though with nothing, has Mantine's components draw them.
    const byMantine = draw(theme, { columns: columnsWith(nothing), rowProps: nothing });

    expect(partsOf(draw(theme))).toEqual(partsOf(byMantine));
    expect(byMantine.querySelectorAll("td.mantine-Table-td")).toHaveLength(4);
  });

  it("are drawn by Mantine's components where the theme has something for those", () => {
    const body = draw(createTheme({
      components: {
        TableTd: Table.Td.extend({ defaultProps: { fw: 700 } }),
        TableTr: Table.Tr.extend({ defaultProps: { opacity: 0.5 } })
      }
    }));

    expect(body.querySelector("td")).toHaveStyle({ fontWeight: "700" });
    expect(body.querySelector("tr")).toHaveStyle({ opacity: "0.5" });
  });
});

it("keeps Mantine's own lines, stripes and hover off, whatever the theme has for its Tables", () => {
  const body = draw(createTheme({
    components: {
      Table: Table.extend({
        defaultProps: {
          highlightOnHover: true,
          striped: true,
          withColumnBorders: true,
          withTableBorder: true
        }
      })
    }
  }));

  for (const part of [body.closest("table")!, ...body.querySelectorAll("tr, td")]) {
    const mantines = part.getAttributeNames().filter(name => /^data-(?:hover|striped|with-)/.test(name));

    expect(mantines, part.tagName).toEqual([]);
  }
});
