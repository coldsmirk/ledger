/**
 * What is seen to move as it changes, and what changes at once: a box or a chevron is animated for whoever is at
 * it, never in every row for a change that comes from elsewhere.
 */
import type { ReactNode } from "react";

import type { ColumnDef } from "./types";

import { MantineProvider } from "@mantine/core";
import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { DataTable } from "./data-table";
import { afterEachFrame, frames } from "./frames.testing";

import "@mantine/core/styles.css";
import "./styles.css";

interface Person {
  id: string;
  name: string;
}

const people: Person[] = ["Carol", "Alice", "Bob"].map((name, index) => {
  return { id: String(index), name };
});

const columns: Array<ColumnDef<Person, any>> = [{ accessorKey: "name", header: "Name" }];

function wrapper({ children }: { children: ReactNode }) {
  return <MantineProvider>{children}</MantineProvider>;
}

/**
 * Whether what `selector` finds in each row moves as it changes.
 */
function moving(selector: string): boolean[] {
  return [...document.querySelectorAll<HTMLElement>("[data-row-id]")]
    .map(row => getComputedStyle(row.querySelector(selector)!).transitionDuration.split(", ").some(duration => duration !== "0s"));
}

it.each([
  {
    what: "a selection box",
    cell: ".ledger-selection-cell",
    drawn: "input"
  },
  {
    what: "the mark in it",
    cell: ".ledger-selection-cell",
    drawn: "svg"
  },
  {
    what: "an expander's chevron",
    cell: ".ledger-expander-cell button",
    drawn: "svg"
  }
])("moves $what under the pointer, and none beside it", async ({ cell, drawn }) => {
  render(
    <DataTable<Person>
      enableRowSelection
      columns={columns}
      data={people}
      getRowId={({ id }) => id}
      renderDetailPanel={({ original }) => original.name}
    />,
    { wrapper }
  );
  await frames(3);
  await userEvent.hover(document.querySelector<HTMLElement>("[data-row-id=\"0\"] [data-ledger-column-id=\"name\"]")!);
  await expect.poll(afterEachFrame(() => moving(`${cell} ${drawn}`))).toEqual([false, false, false]);

  await userEvent.hover(document.querySelector<HTMLElement>(`[data-row-id="1"] ${cell}`)!);
  await expect.poll(afterEachFrame(() => moving(`${cell} ${drawn}`))).toEqual([false, true, false]);
});
