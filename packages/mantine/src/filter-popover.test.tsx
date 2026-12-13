import type { ReactNode } from "react";

import type { ColumnDef, DataTableHandle } from "./types";

import { MantineProvider } from "@mantine/core";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createRef, StrictMode } from "react";
import { describe, expect, it, vi } from "vitest";

import { DataTable } from "./data-table";
import { zhCN } from "./locales";

interface Person {
  id: string;
  name: string;
}

const people: Person[] = [
  { id: "1", name: "Carol" },
  { id: "2", name: "Alice" },
  { id: "3", name: "Bob" }
];

const columns: Array<ColumnDef<Person, any>> = [
  {
    accessorKey: "name",
    header: "Name",
    meta: { filter: "select" }
  }
];

function wrapper({ children }: { children: ReactNode }) {
  return (
    <StrictMode>
      <MantineProvider>{children}</MantineProvider>
    </StrictMode>
  );
}

describe("filter popover", () => {
  it("stays open while picking a combobox option and applies the filter", async () => {
    // Regression: with the select's dropdown in a body-level portal, picking an option read
    // as an outside click and closed the whole filter popover mid-interaction.
    render(<DataTable columns={columns} data={people} getRowId={person => person.id} />, {
      wrapper
    });

    fireEvent.click(screen.getByLabelText("Filter Name"));
    await waitFor(() => expect(document.querySelector(".ledger-filter-popover")).toBeTruthy());

    const selectInput = document.querySelector(".ledger-filter-popover input");
    expect(selectInput).toBeTruthy();
    fireEvent.click(selectInput as Element);

    await waitFor(() => expect(document.querySelectorAll("[data-combobox-option]").length).toBeGreaterThan(0));

    const option = [...document.querySelectorAll("[data-combobox-option]")].find(
      candidate => candidate.textContent === "Alice"
    );
    expect(option).toBeTruthy();
    fireEvent.mouseDown(option as Element);
    fireEvent.click(option as Element);

    await waitFor(() => expect(document.querySelectorAll(".ledger-tbody .ledger-row")).toHaveLength(1));

    expect(document.querySelector(".ledger-filter-popover")).toBeTruthy();
    expect(document.querySelector(".ledger-tbody .ledger-row td")?.textContent).toBe("Alice");

    // The select's native clear button is the only clear affordance and carries the label.
    fireEvent.click(screen.getByLabelText("Clear filter"));

    await waitFor(() => expect(document.querySelectorAll(".ledger-tbody .ledger-row")).toHaveLength(3));
  });

  it("filters through the inline @mantine/dates range calendar", async () => {
    // The calendar opens on the current month — build rows around it so day clicks are
    // deterministic on any run date.
    const today = new Date();
    const month = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;

    interface Entry {
      id: string;
      day: string;
    }

    const entries: Entry[] = [
      { id: "1", day: `${month}-05` },
      { id: "2", day: `${month}-15` },
      { id: "3", day: `${month}-25` }
    ];

    const dateColumns: Array<ColumnDef<Entry, any>> = [
      {
        accessorKey: "day",
        header: "Day",
        meta: { filter: "date-range" }
      }
    ];

    render(<DataTable columns={dateColumns} data={entries} getRowId={entry => entry.id} />, {
      wrapper
    });

    fireEvent.click(screen.getByLabelText("Filter Day"));
    await waitFor(() => expect(document.querySelector(".ledger-filter-popover")).toBeTruthy());

    const day = (label: string) => [...document.querySelectorAll<HTMLButtonElement>(".ledger-filter-popover table button")]
      .find(button => button.textContent === label && !Object.hasOwn(button.dataset, "outside"));

    fireEvent.click(day("10") as Element);
    fireEvent.click(day("20") as Element);

    await waitFor(() => expect(document.querySelectorAll(".ledger-tbody .ledger-row")).toHaveLength(1));

    // The calendar is inline (no nested portal), so the popover survives the interaction.
    expect(document.querySelector(".ledger-filter-popover")).toBeTruthy();
    expect(document.querySelector(".ledger-tbody .ledger-row td")?.textContent).toBe(`${month}-15`);

    // The caption under the calendar clears the whole range. Queried by text, not role: jsdom
    // never runs Mantine's Transition, so the dropdown keeps its pre-enter inline
    // `display: none` and role queries treat everything inside as inaccessible.
    const clearCaption = () => [...document.querySelectorAll<HTMLButtonElement>(".ledger-filter-popover button")]
      .find(button => button.textContent === "Clear filter");

    fireEvent.click(clearCaption() as Element);

    await waitFor(() => expect(document.querySelectorAll(".ledger-tbody .ledger-row")).toHaveLength(3));
    expect(clearCaption()).toBeUndefined();
  });

  it("names the range calendar's arrows and shows only its own month's days", async () => {
    interface Entry {
      id: string;
      day: string;
    }

    const dateColumns: Array<ColumnDef<Entry, any>> = [
      {
        accessorKey: "day",
        header: "Day",
        meta: { filter: "date-range" }
      }
    ];

    render(<DataTable columns={dateColumns} data={[{ id: "1", day: "2026-10-05" }]} getRowId={entry => entry.id} labels={zhCN} />, {
      wrapper
    });

    fireEvent.click(screen.getByLabelText("筛选Day"));
    await waitFor(() => expect(document.querySelector(".ledger-filter-popover")).toBeTruthy());

    // The arrows are glyphs only, so their names come from the labels.
    const arrow = (direction: string) => document.querySelector(`.ledger-filter-popover button[data-direction="${CSS.escape(direction)}"]`);

    expect(arrow("previous")?.getAttribute("aria-label")).toBe("上个月");
    expect(arrow("next")?.getAttribute("aria-label")).toBe("下个月");

    // The neighboring months' days would be drawn at half opacity, under any contrast AA accepts.
    const outside = [...document.querySelectorAll<HTMLButtonElement>(".ledger-filter-popover button[data-outside]")];

    expect(outside.every(button => Object.hasOwn(button.dataset, "hidden"))).toBe(true);
  });

  it("applies pending text when the popover closes", async () => {
    const textColumns: Array<ColumnDef<Person, any>> = [
      {
        accessorKey: "name",
        header: "Name",
        meta: { filter: "text" }
      }
    ];

    render(<DataTable columns={textColumns} data={people} getRowId={person => person.id} />, { wrapper });

    const trigger = screen.getByLabelText("Filter Name");
    fireEvent.click(trigger);
    await waitFor(() => expect(document.querySelector(".ledger-filter-popover input")).toBeTruthy());
    fireEvent.change(document.querySelector(".ledger-filter-popover input") as Element, {
      target: { value: "Alice" }
    });
    fireEvent.click(trigger);

    await waitFor(() => expect(document.querySelector(".ledger-filter-popover")).toBeNull());
    await waitFor(() => expect(document.querySelectorAll(".ledger-tbody .ledger-row")).toHaveLength(1));
  });

  it("synchronizes the text input when its filter is cleared externally", async () => {
    const handle = createRef<DataTableHandle<Person>>();
    const textColumns: Array<ColumnDef<Person, any>> = [
      {
        accessorKey: "name",
        header: "Name",
        meta: { filter: "text" }
      }
    ];

    render(
      <DataTable columns={textColumns} data={people} getRowId={person => person.id} handleRef={handle} />,
      { wrapper }
    );

    fireEvent.click(screen.getByLabelText("Filter Name"));
    await waitFor(() => expect(document.querySelector(".ledger-filter-popover input")).toBeTruthy());
    const input = document.querySelector(".ledger-filter-popover input") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Alice" } });
    await waitFor(() => expect(document.querySelectorAll(".ledger-tbody .ledger-row")).toHaveLength(1));
    act(() => handle.current?.table.resetColumnFilters());

    await waitFor(() => expect(document.querySelectorAll(".ledger-tbody .ledger-row")).toHaveLength(3));
    expect(input.value).toBe("");
  });

  it("clears the applied text filter from the input's own clear button", async () => {
    const textColumns: Array<ColumnDef<Person, any>> = [
      {
        accessorKey: "name",
        header: "Name",
        meta: { filter: "text" }
      }
    ];

    render(<DataTable columns={textColumns} data={people} getRowId={person => person.id} />, { wrapper });

    fireEvent.click(screen.getByLabelText("Filter Name"));
    await waitFor(() => expect(document.querySelector(".ledger-filter-popover input")).toBeTruthy());
    const input = document.querySelector(".ledger-filter-popover input") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Alice" } });
    await waitFor(() => expect(document.querySelectorAll(".ledger-tbody .ledger-row")).toHaveLength(1));
    fireEvent.click(screen.getByLabelText("Clear filter"));

    await waitFor(() => expect(document.querySelectorAll(".ledger-tbody .ledger-row")).toHaveLength(3));
    expect(input.value).toBe("");
  });

  it("clears the range filter from the button at the end of its input row", async () => {
    interface Item {
      id: string;
      amount: number;
    }

    const items: Item[] = [
      { id: "1", amount: 5 },
      { id: "2", amount: 15 },
      { id: "3", amount: 25 }
    ];

    const rangeColumns: Array<ColumnDef<Item, any>> = [
      {
        accessorKey: "amount",
        header: "Amount",
        meta: { filter: "range" }
      }
    ];

    render(<DataTable columns={rangeColumns} data={items} getRowId={item => item.id} />, { wrapper });

    fireEvent.click(screen.getByLabelText("Filter Amount"));
    expect(await screen.findByLabelText("Min")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Min"), { target: { value: "10" } });

    await waitFor(() => expect(document.querySelectorAll(".ledger-tbody .ledger-row")).toHaveLength(2));

    fireEvent.click(screen.getByLabelText("Clear filter"));

    await waitFor(() => expect(document.querySelectorAll(".ledger-tbody .ledger-row")).toHaveLength(3));
    expect((screen.getByLabelText("Min") as HTMLInputElement).value).toBe("");
  });

  it("cancels pending text when an external reset is a table-state no-op", async () => {
    const handle = createRef<DataTableHandle<Person>>();
    const textColumns: Array<ColumnDef<Person, any>> = [
      {
        accessorKey: "name",
        header: "Name",
        meta: { filter: "text" }
      }
    ];

    render(
      <DataTable columns={textColumns} data={people} getRowId={person => person.id} handleRef={handle} />,
      { wrapper }
    );

    fireEvent.click(screen.getByLabelText("Filter Name"));
    await waitFor(() => expect(document.querySelector(".ledger-filter-popover input")).toBeTruthy());
    const input = document.querySelector(".ledger-filter-popover input") as HTMLInputElement;
    vi.useFakeTimers();

    try {
      fireEvent.change(input, { target: { value: "Alice" } });

      act(() => handle.current?.table.resetColumnFilters());

      expect(input.value).toBe("");

      // Past the input's debounce, where the text typed would have been applied.
      act(() => vi.advanceTimersByTime(250));

      expect(document.querySelectorAll(".ledger-tbody .ledger-row")).toHaveLength(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it("degrades a server-mode multi-select to text without carrying an array into the input", async () => {
    const multi: Array<ColumnDef<Person, any>> = [
      {
        accessorKey: "name",
        header: "Name",
        meta: { filter: "multi-select" }
      }
    ];

    render(
      <DataTable
        columns={multi}
        data={people}
        defaultColumnFilters={[{ id: "name", value: ["Carol", "Alice"] }]}
        filterMode="server"
        getRowId={person => person.id}
      />,
      { wrapper }
    );

    fireEvent.click(screen.getByLabelText("Filter Name"));
    await waitFor(() => expect(document.querySelector(".ledger-filter-popover")).toBeTruthy());

    const input = document.querySelector(".ledger-filter-popover input") as HTMLInputElement;

    expect(input.value).toBe("");
  });
});
