/**
 * `columnVariables` names what column geometry writes on the root (docs/styling.md#css-custom-properties), whatever
 * the column's id holds.
 */
import { MantineProvider } from "@mantine/core";
import { render } from "@testing-library/react";
import { expect, it } from "vitest";

import { DataTable } from "./data-table";
import { columnVariables } from "./utils";

/**
 * What the table's root writes for the variable `name`.
 */
const written = (name: string) => document.querySelector<HTMLElement>(".ledger-root")!.style.getPropertyValue(name);

it("names the variables written for a column whose id is encoded, held at either end", () => {
  render(
    <MantineProvider>
      <DataTable
        data={[{ id: "1" }]}
        defaultColumnPinning={{ start: ["unit_price"], end: ["line.total"] }}
        getRowId={row => row.id}
        columns={["unit_price", "note", "line.total"].map(id => {
          return {
            accessorFn: () => "x",
            header: id,
            id
          };
        })}
      />
    </MantineProvider>
  );

  const held = columnVariables("unit_price");

  expect(held.start).not.toContain("unit_price");
  expect(written(held.width)).toMatch(/px$/);
  expect(written(held.start)).toBe("0px");
  expect(written(columnVariables("line.total").after)).toBe("0px");
  expect(written(columnVariables("note").start)).toBe("");
});
