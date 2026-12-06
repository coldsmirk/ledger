import type { ColumnDef } from "./types";

import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  applyCenterOrder,
  moveColumnBeside,
  reorderColumnWithinZone,
  resolveColumnOrder
} from "./column-order";
import { useDataTable } from "./use-data-table";

interface Person {
  id: string;
  name: string;
  email: string;
  age: number;
}

const people: Person[] = [
  {
    id: "1",
    name: "Carol",
    email: "carol@x.dev",
    age: 30
  }
];

const columns: Array<ColumnDef<Person, any>> = [
  { accessorKey: "name", header: "Name" },
  { accessorKey: "email", header: "Email" },
  { accessorKey: "age", header: "Age" }
];

const getRowId = (person: Person) => person.id;

describe("moveColumnBeside", () => {
  it("inserts on the requested side of the target", () => {
    expect(moveColumnBeside(["a", "b", "c"], "c", { id: "a", side: "before" })).toEqual(["c", "a", "b"]);
    expect(moveColumnBeside(["a", "b", "c"], "a", { id: "c", side: "after" })).toEqual(["b", "c", "a"]);
  });

  it("returns the order untouched when the target is no longer in it", () => {
    const order = ["a", "b"];

    expect(moveColumnBeside(order, "a", { id: "gone", side: "before" })).toBe(order);
  });
});

describe("applyCenterOrder", () => {
  it("permutes the center slots and leaves pinned columns sitting where they are", () => {
    // `email` is pinned, so its slot in the flat order is inert — it renders from its
    // columnPinning index instead, and must not be displaced by a center reorder.
    expect(applyCenterOrder(["name", "email", "age"], ["age", "name"])).toEqual(["age", "email", "name"]);
  });

  it("is a no-op for an unchanged sequence", () => {
    expect(applyCenterOrder(["a", "b", "c"], ["a", "b", "c"])).toEqual(["a", "b", "c"]);
  });
});

describe("resolveColumnOrder", () => {
  it("falls back to definition order while the slice is empty", () => {
    const { result } = renderHook(() => useDataTable({
      data: people,
      columns,
      getRowId
    }));

    expect(resolveColumnOrder(result.current)).toEqual(["name", "email", "age"]);
  });

  it("drops ids the table no longer defines and appends the ones it never mentioned", () => {
    const { result } = renderHook(() => useDataTable({
      data: people,
      columns,
      getRowId,
      defaultColumnOrder: ["age", "gone", "name"]
    }));

    expect(resolveColumnOrder(result.current)).toEqual(["age", "name", "email"]);
  });
});

describe("reorderColumnWithinZone", () => {
  it("rewrites the pinning slice for a pinned zone", () => {
    const { result } = renderHook(() => useDataTable({
      data: people,
      columns,
      getRowId,
      defaultColumnPinning: { start: ["name", "email"], end: [] }
    }));

    act(() => {
      expect(reorderColumnWithinZone(result.current, "email", { id: "name", side: "before" })).toBe(true);
    });

    expect(result.current.state.columnPinning.start).toEqual(["email", "name"]);
  });

  it("rejects cross-zone drops without changing either order slice", () => {
    const { result } = renderHook(() => useDataTable({
      data: people,
      columns,
      getRowId,
      defaultColumnPinning: { start: ["email"], end: [] }
    }));
    const previousOrder = result.current.state.columnOrder;
    const previousPinning = result.current.state.columnPinning;

    act(() => {
      expect(reorderColumnWithinZone(result.current, "name", { id: "email", side: "before" })).toBe(false);
    });

    expect(result.current.state.columnOrder).toBe(previousOrder);
    expect(result.current.state.columnPinning).toBe(previousPinning);
  });

  it("rejects dragging or targeting an enableOrdering: false column and keeps it fixed during sibling reorders", () => {
    const columnsWithActions: Array<ColumnDef<Person, any>> = [
      ...columns,
      {
        id: "actions",
        header: () => null,
        enableOrdering: false,
        cell: () => null
      }
    ];
    const { result } = renderHook(() => useDataTable({
      data: people,
      columns: columnsWithActions,
      getRowId
    }));

    act(() => {
      expect(reorderColumnWithinZone(result.current, "actions", { id: "name", side: "before" })).toBe(false);
      expect(reorderColumnWithinZone(result.current, "name", { id: "actions", side: "after" })).toBe(false);
    });
    expect(result.current.state.columnOrder).toEqual([]);

    act(() => {
      expect(reorderColumnWithinZone(result.current, "name", { id: "age", side: "after" })).toBe(true);
    });
    expect(result.current.state.columnOrder).toEqual(["email", "age", "name", "actions"]);
  });

  it("keeps non-orderable pinned columns fixed in place when reordering siblings in the same pinned zone", () => {
    const columnsWithFixedEnd: Array<ColumnDef<Person, any>> = [
      ...columns,
      {
        id: "actions",
        header: () => null,
        enableOrdering: false,
        cell: () => null
      }
    ];
    const { result } = renderHook(() => useDataTable({
      data: people,
      columns: columnsWithFixedEnd,
      getRowId,
      defaultColumnPinning: { start: [], end: ["email", "age", "actions"] }
    }));

    act(() => {
      expect(reorderColumnWithinZone(result.current, "actions", { id: "email", side: "before" })).toBe(false);
      expect(reorderColumnWithinZone(result.current, "email", { id: "actions", side: "after" })).toBe(false);
      expect(reorderColumnWithinZone(result.current, "age", { id: "email", side: "before" })).toBe(true);
    });
    expect(result.current.state.columnPinning.end).toEqual(["age", "email", "actions"]);
  });
});
