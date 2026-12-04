import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readPersistedState, usePersistWriter } from "./persist";

function storageStub(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial));

  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: vi.fn((key: string, value: string) => store.set(key, value)),
    removeItem: (key: string) => store.delete(key)
  };
}

function persistableState(width: number) {
  return {
    sorting: [],
    columnFilters: [],
    globalFilter: "",
    pagination: { pageIndex: 0, pageSize: 20 },
    columnVisibility: {},
    columnPinning: {},
    columnOrder: [],
    columnSizing: { name: width },
    grouping: []
  };
}

describe("readPersistedState", () => {
  it("returns only shape-valid slices from the requested set", () => {
    const storage = storageStub({
      "ledger:demo": JSON.stringify({
        sorting: [{ id: "name", desc: false }],
        columnSizing: "corrupt",
        columnVisibility: { age: false },
        unknown: 1
      })
    });

    const state = readPersistedState({
      key: "demo",
      slices: ["sorting", "columnSizing", "columnVisibility"],
      storage
    });

    expect(state).toEqual({
      sorting: [{ id: "name", desc: false }],
      columnVisibility: { age: false }
    });
  });

  it("degrades corrupt storage to defaults instead of throwing", () => {
    const storage = storageStub({ "ledger:demo": "not json{{{" });

    expect(readPersistedState({ key: "demo", storage })).toEqual({});
  });

  it("rejects invalid nested slice shapes", () => {
    const storage = storageStub({
      "ledger:demo": JSON.stringify({
        sorting: [{ id: 1, desc: false }],
        columnFilters: [{ id: "name" }],
        globalFilter: 1,
        pagination: { pageIndex: -1, pageSize: 0 },
        columnVisibility: { age: "false" },
        columnPinning: { start: "name", end: [] },
        columnOrder: ["name", 1],
        columnSizing: { name: "240" },
        grouping: ["department", 1]
      })
    });

    expect(readPersistedState({
      key: "demo",
      slices: [
        "sorting",
        "columnFilters",
        "globalFilter",
        "pagination",
        "columnVisibility",
        "columnPinning",
        "columnOrder",
        "columnSizing",
        "grouping"
      ],
      storage
    })).toEqual({});
  });

  it("accepts valid nested slice shapes", () => {
    const persisted = {
      sorting: [{ id: "name", desc: false }],
      columnFilters: [{ id: "name", value: "ali" }],
      globalFilter: "ali",
      pagination: { pageIndex: 2, pageSize: 20 },
      columnVisibility: { age: false },
      columnPinning: { start: ["name"], end: ["age"] },
      columnOrder: ["name", "age"],
      columnSizing: { name: 240 },
      grouping: ["department"]
    };
    const storage = storageStub({ "ledger:demo": JSON.stringify(persisted) });

    expect(readPersistedState({
      key: "demo",
      slices: [
        "sorting",
        "columnFilters",
        "globalFilter",
        "pagination",
        "columnVisibility",
        "columnPinning",
        "columnOrder",
        "columnSizing",
        "grouping"
      ],
      storage
    })).toEqual(persisted);
  });
});

describe("usePersistWriter", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("writes the picked slices, debounced", () => {
    const storage = storageStub();
    const state = {
      sorting: [],
      columnFilters: [],
      globalFilter: "",
      pagination: { pageIndex: 0, pageSize: 20 },
      columnVisibility: {},
      columnPinning: {},
      columnOrder: [],
      columnSizing: { name: 240 },
      grouping: []
    };

    renderHook(() => usePersistWriter({
      key: "demo",
      slices: ["columnSizing"],
      storage
    }, state));

    expect(storage.setItem).not.toHaveBeenCalled();

    vi.advanceTimersByTime(300);

    expect(storage.setItem).toHaveBeenCalledWith(
      "ledger:demo",
      JSON.stringify({ columnSizing: { name: 240 } })
    );
  });

  it("re-targets the pending debounced write when the storage backend swaps", () => {
    const storageA = storageStub();
    const storageB = storageStub();

    const { rerender } = renderHook(
      ({ storage }: { storage: ReturnType<typeof storageStub> }) => usePersistWriter({
        key: "demo",
        slices: ["columnSizing"],
        storage
      }, persistableState(240)),
      { initialProps: { storage: storageA } }
    );

    // Swap mid-debounce (a consent flow upgrading in-memory storage to localStorage): the
    // pending write must land in the new backend, not the old one.
    rerender({ storage: storageB });
    vi.advanceTimersByTime(300);

    expect(storageA.setItem).not.toHaveBeenCalled();
    expect(storageB.setItem).toHaveBeenCalledWith(
      "ledger:demo",
      JSON.stringify({ columnSizing: { name: 240 } })
    );
  });

  it("flushes the latest pending value on a real unmount", () => {
    const storage = storageStub();
    const persist = {
      key: "demo",
      slices: ["columnSizing" as const],
      storage
    };

    const { rerender, unmount } = renderHook(
      ({ width }: { width: number }) => usePersistWriter(persist, persistableState(width)),
      { initialProps: { width: 120 } }
    );

    rerender({ width: 240 });
    unmount();
    vi.advanceTimersByTime(1);

    expect(storage.setItem).toHaveBeenCalledTimes(1);
    expect(storage.setItem).toHaveBeenCalledWith(
      "ledger:demo",
      JSON.stringify({ columnSizing: { name: 240 } })
    );
  });

  it("does not flush during a StrictMode simulated unmount", () => {
    const storage = storageStub();
    const state = {
      sorting: [],
      columnFilters: [],
      globalFilter: "",
      pagination: { pageIndex: 0, pageSize: 20 },
      columnVisibility: {},
      columnPinning: {},
      columnOrder: [],
      columnSizing: { name: 240 },
      grouping: []
    };

    renderHook(() => usePersistWriter({
      key: "demo",
      slices: ["columnSizing"],
      storage
    }, state), { reactStrictMode: true });

    vi.advanceTimersByTime(1);
    expect(storage.setItem).not.toHaveBeenCalled();

    vi.advanceTimersByTime(249);
    expect(storage.setItem).toHaveBeenCalledTimes(1);
  });

  it("skips a write the state cannot be serialized into, and writes nothing stale in its place", () => {
    const storage = storageStub();
    const circular: Record<string, unknown> = {};
    circular.self = circular;

    const { rerender } = renderHook(
      ({ value }: { value: unknown }) => usePersistWriter({
        key: "demo",
        slices: ["columnFilters"],
        storage
      }, { ...persistableState(240), columnFilters: [{ id: "name", value }] }),
      { initialProps: { value: "Carol" as unknown } }
    );

    vi.advanceTimersByTime(250);
    expect(storage.setItem).toHaveBeenCalledTimes(1);

    // A filter value JSON cannot represent must not take the render down...
    rerender({ value: circular });
    vi.advanceTimersByTime(250);

    // ...and must not leave the previous payload standing in for the current state either.
    expect(storage.setItem).toHaveBeenCalledTimes(1);

    rerender({ value: 10n });
    vi.advanceTimersByTime(250);
    expect(storage.setItem).toHaveBeenCalledTimes(1);

    // A serializable value afterwards writes normally.
    rerender({ value: "Alice" });
    vi.advanceTimersByTime(250);
    expect(storage.setItem).toHaveBeenCalledTimes(2);
    expect(storage.setItem).toHaveBeenLastCalledWith(
      "ledger:demo",
      JSON.stringify({ columnFilters: [{ id: "name", value: "Alice" }] })
    );
  });
});

describe("persisted column pinning", () => {
  it("comes back unique and disjoint", () => {
    const storage = storageStub({
      "ledger:demo": JSON.stringify({
        columnPinning: { start: ["name", "name", "age"], end: ["age", "city", "city"] }
      })
    });

    const restored = readPersistedState({
      key: "demo",
      slices: ["columnPinning"],
      storage
    });

    // The same column twice — on one side or on both — would be drawn twice.
    expect(restored.columnPinning).toEqual({ end: ["city"], start: ["name", "age"] });
  });

  it("resolves overlap without ES2025 Set methods", () => {
    const es2025SetMethods = [
      "difference",
      "intersection",
      "union",
      "symmetricDifference",
      "isSubsetOf",
      "isSupersetOf",
      "isDisjointFrom"
    ] as const;
    const spies = es2025SetMethods.map(method => vi.spyOn(Set.prototype, method).mockImplementation(() => {
      throw new TypeError(`ES2025 Set.prototype.${method} is unavailable on the browser floor.`);
    }));

    try {
      const storage = storageStub({
        "ledger:demo": JSON.stringify({
          columnPinning: { start: ["name", "name", "age"], end: ["age", "city", "city"] }
        })
      });

      const restored = readPersistedState({
        key: "demo",
        slices: ["columnPinning"],
        storage
      });

      expect(restored.columnPinning).toEqual({ end: ["city"], start: ["name", "age"] });

      for (const spy of spies) {
        expect(spy).not.toHaveBeenCalled();
      }
    } finally {
      for (const spy of spies) {
        spy.mockRestore();
      }
    }
  });
});
