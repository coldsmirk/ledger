import type { ReactNode, RefObject } from "react";

import type { DataTableScrollSnapshot } from "./scroll-snapshot";
import type { ColumnDef, DataTableHandle } from "./types";

import { MantineProvider } from "@mantine/core";
import { act, fireEvent, render } from "@testing-library/react";
import { createRef, StrictMode, useEffect, useLayoutEffect, useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DataTable } from "./data-table";
import { isDataTableScrollSnapshot } from "./scroll-snapshot";

interface Entry {
  id: string;
  label: string;
  tall: boolean;
}

const SHORT_HEIGHT = 36.7;
const TALL_HEIGHT = 79.4;
const VIEWPORT_WIDTH = 800;
const VIEWPORT_HEIGHT = 360;

const columns: Array<ColumnDef<Entry, any>> = [{ accessorKey: "label", header: "Label" }];

const getRowId = (entry: Entry) => entry.id;

function makeEntries(count: number): Entry[] {
  return Array.from({ length: count }, (_, index) => {
    return {
      id: `row-${String(index)}`,
      label: `Entry ${String(index)}`,
      tall: index % 2 === 1
    };
  });
}

function defaultRowHeightForId(rowId: string): number {
  const index = Number(rowId.replace("row-", ""));

  return index % 2 === 1 ? TALL_HEIGHT : SHORT_HEIGHT;
}

let activeRowHeightForId: (rowId: string) => number = defaultRowHeightForId;
let activeRowOffsetHeightForId: ((rowId: string) => number) | null = null;
let activeProbeHeight: number | null = null;

function rowHeightForId(rowId: string): number {
  return activeRowHeightForId(rowId);
}

function parseSpacerHeight(row: HTMLElement): number {
  return Number(row.style.height.replace("px", "")) || 0;
}

function isViewportElement(element: HTMLElement): boolean {
  return element.dataset.scrollareaViewport !== undefined;
}

function measureBodyHeight(viewport: HTMLElement): number {
  let total = 0;

  for (const row of viewport.querySelectorAll<HTMLElement>(":scope .ledger-tbody tr")) {
    if (row.dataset.ledgerSpacer === undefined) {
      const id = row.dataset.rowId;
      total += id ? rowHeightForId(id) : SHORT_HEIGHT;
    } else {
      total += parseSpacerHeight(row);
    }
  }

  return total;
}

function wrapper({ children }: { children: ReactNode }) {
  return (
    <StrictMode>
      <MantineProvider>{children}</MantineProvider>
    </StrictMode>
  );
}

class VirtualElementDescriptors {
  get offsetWidth(): number {
    return isViewportElement(this as unknown as HTMLElement) ? VIEWPORT_WIDTH : 0;
  }

  get offsetHeight(): number {
    const element = this as unknown as HTMLElement;

    if (isViewportElement(element)) {
      return VIEWPORT_HEIGHT;
    }

    const id = element.dataset.rowId;

    return id ? Math.round((activeRowOffsetHeightForId ?? rowHeightForId)(id)) : 0;
  }

  get clientWidth(): number {
    return isViewportElement(this as unknown as HTMLElement) ? VIEWPORT_WIDTH : 0;
  }

  get clientHeight(): number {
    return isViewportElement(this as unknown as HTMLElement) ? VIEWPORT_HEIGHT : 0;
  }

  get scrollHeight(): number {
    const element = this as unknown as HTMLElement;

    return isViewportElement(element) ? measureBodyHeight(element) : 0;
  }

  getBoundingClientRect(): DOMRect {
    const element = this as unknown as HTMLElement;

    if (activeProbeHeight !== null && "ledgerRowHeightProbe" in element.dataset) {
      return new DOMRect(0, 0, 0, activeProbeHeight);
    }

    return new DOMRect(0, 0, 0, 0);
  }

  scrollTo(optionsOrX?: ScrollToOptions | number, y?: number): void {
    const element = this as unknown as HTMLElement;
    const top = typeof optionsOrX === "number" ? y : optionsOrX?.top;
    const left = typeof optionsOrX === "number" ? optionsOrX : optionsOrX?.left;

    if (top !== undefined) {
      const max = Math.max(0, element.scrollHeight - element.clientHeight);
      element.scrollTop = Math.min(Math.max(0, top), max);
    }

    if (left !== undefined) {
      element.scrollLeft = left;
    }
  }
}

const STUBBED_KEYS = [
  "offsetWidth",
  "offsetHeight",
  "clientWidth",
  "clientHeight",
  "scrollHeight",
  "getBoundingClientRect",
  "scrollTo"
] as const;

interface LayoutHarnessOptions {
  probeHeight?: number;
  rowHeight?: (rowId: string) => number;
}

interface LayoutHarness {
  flushRowMeasurements: () => void;
  setTransientOffsetHeight: (nextOffsetHeight: ((rowId: string) => number) | null) => void;
  resizeProbe: (nextHeight: number, nextRowHeight?: (rowId: string) => number) => void;
  restore: () => void;
}

/**
 * Gives jsdom real viewport dimensions, browser-like `scrollTo`, and a ResizeObserver that
 * reports exact fractional border-box heights for two-height rows — without leaking past the test.
 */
function installVirtualLayoutHarness(options?: LayoutHarnessOptions): LayoutHarness {
  activeRowHeightForId = options?.rowHeight ?? defaultRowHeightForId;
  activeRowOffsetHeightForId = null;
  activeProbeHeight = options?.probeHeight ?? null;
  const originals = new Map<string, PropertyDescriptor | undefined>();

  for (const key of STUBBED_KEYS) {
    originals.set(key, Object.getOwnPropertyDescriptor(HTMLElement.prototype, key));
  }

  const originalResizeObserver = ResizeObserver;
  const descriptors = Object.getOwnPropertyDescriptors(VirtualElementDescriptors.prototype);
  const nextDescriptors: PropertyDescriptorMap = {};

  for (const key of STUBBED_KEYS) {
    const descriptor = descriptors[key];

    if (descriptor) {
      nextDescriptors[key] = { ...descriptor, configurable: true };
    }
  }

  Object.defineProperties(HTMLElement.prototype, nextDescriptors);

  const observers = new Set<FakeResizeObserver>();

  class FakeResizeObserver {
    private readonly callback: ResizeObserverCallback;
    readonly observed = new Set<Element>();

    constructor(callback: ResizeObserverCallback) {
      this.callback = callback;
      observers.add(this);
    }

    observe(target: Element) {
      this.observed.add(target);
    }

    unobserve(target: Element) {
      this.observed.delete(target);
    }

    disconnect() {
      this.observed.clear();
      observers.delete(this);
    }

    flushRows() {
      const entries: ResizeObserverEntry[] = [];

      for (const target of this.observed) {
        if (!(target instanceof HTMLElement) || !target.isConnected) {
          continue;
        }

        const id = target.dataset.rowId;

        if (!id) {
          continue;
        }

        const blockSize = rowHeightForId(id);

        entries.push({
          target,
          borderBoxSize: [{ blockSize, inlineSize: VIEWPORT_WIDTH }],
          contentBoxSize: [{ blockSize, inlineSize: VIEWPORT_WIDTH }],
          contentRect: new DOMRectReadOnly(0, 0, VIEWPORT_WIDTH, blockSize),
          devicePixelContentBoxSize: [{ blockSize, inlineSize: VIEWPORT_WIDTH }]
        });
      }

      if (entries.length > 0) {
        this.callback(entries, this as unknown as ResizeObserver);
      }
    }

    flushProbe(blockSize: number) {
      const entries: ResizeObserverEntry[] = [];

      for (const target of this.observed) {
        if (!(target instanceof HTMLElement) || !target.isConnected || !("ledgerRowHeightProbe" in target.dataset)) {
          continue;
        }

        entries.push({
          target,
          borderBoxSize: [{ blockSize, inlineSize: 0 }],
          contentBoxSize: [{ blockSize, inlineSize: 0 }],
          contentRect: new DOMRectReadOnly(0, 0, 0, blockSize),
          devicePixelContentBoxSize: [{ blockSize, inlineSize: 0 }]
        });
      }

      if (entries.length > 0) {
        this.callback(entries, this as unknown as ResizeObserver);
      }
    }
  }

  vi.stubGlobal("ResizeObserver", FakeResizeObserver);

  return {
    flushRowMeasurements() {
      act(() => {
        for (const observer of observers) {
          observer.flushRows();
        }
      });
    },
    setTransientOffsetHeight(nextOffsetHeight) {
      activeRowOffsetHeightForId = nextOffsetHeight;
    },
    resizeProbe(nextHeight: number, nextRowHeight?: (rowId: string) => number) {
      activeProbeHeight = nextHeight;

      if (nextRowHeight) {
        activeRowHeightForId = nextRowHeight;
      }

      act(() => {
        for (const observer of observers) {
          observer.flushProbe(nextHeight);
        }
      });
    },
    restore() {
      activeRowHeightForId = defaultRowHeightForId;
      activeRowOffsetHeightForId = null;
      activeProbeHeight = null;
      observers.clear();
      vi.stubGlobal("ResizeObserver", originalResizeObserver);

      const restoreMap: PropertyDescriptorMap = {};

      for (const [key, descriptor] of originals) {
        if (descriptor) {
          restoreMap[key] = descriptor;
        } else {
          delete (HTMLElement.prototype as unknown as Record<string, unknown>)[key];
        }
      }

      Object.defineProperties(HTMLElement.prototype, restoreMap);
    }
  };
}

interface TopVisibleRow {
  id: string;
  offsetFromViewportTop: number;
}

/**
 * Computes which rendered row stands at the top of the viewport and its exact offset from the
 * viewport's top edge, from the rendered top spacer and the rows' real heights.
 */
function topVisibleRow(container: HTMLElement, viewport: HTMLElement): TopVisibleRow | null {
  const rows = [...container.querySelectorAll<HTMLElement>(":scope .ledger-tbody tr")];
  let cursor = 0;

  for (const row of rows) {
    if (row.dataset.ledgerSpacer !== undefined) {
      cursor += parseSpacerHeight(row);
      continue;
    }

    const id = row.dataset.rowId;

    if (!id) {
      continue;
    }

    const height = rowHeightForId(id);
    const bottom = cursor + height;

    if (bottom > viewport.scrollTop) {
      return {
        id,
        offsetFromViewportTop: cursor - viewport.scrollTop
      };
    }

    cursor = bottom;
  }

  return null;
}

let activeHarness: LayoutHarness | null = null;

afterEach(() => {
  activeHarness?.restore();
  activeHarness = null;
});

describe("isDataTableScrollSnapshot", () => {
  it("accepts a live snapshot, its JSON round-trip, structuredClone, and negative RTL scrollLeft", () => {
    const handle = createRef<DataTableHandle<Entry>>();
    render(
      <DataTable columns={columns} data={makeEntries(5)} getRowId={getRowId} handleRef={handle} />,
      { wrapper }
    );

    const viewport = handle.current!.viewport!;
    viewport.scrollTop = 120;
    viewport.scrollLeft = -80;

    const snapshot = handle.current!.getScrollSnapshot();

    expect(snapshot).not.toBeNull();
    expect(isDataTableScrollSnapshot(snapshot)).toBe(true);

    const serialized = JSON.stringify(snapshot);
    const parsed: unknown = JSON.parse(serialized);
    expect(isDataTableScrollSnapshot(parsed)).toBe(true);
    expect(isDataTableScrollSnapshot(structuredClone(snapshot))).toBe(true);
  });

  it("rejects primitives, wrong shape versions, and malformed fields", () => {
    const sampleItem = {
      index: 0,
      key: "row-0",
      start: 0,
      size: 37,
      end: 37,
      lane: 0
    };
    const valid = {
      version: 1,
      scrollTop: 100,
      scrollLeft: 0,
      viewport: { width: 800, height: 400 },
      measurements: [sampleItem]
    };

    expect(isDataTableScrollSnapshot(valid)).toBe(true);
    expect(isDataTableScrollSnapshot({
      ...valid,
      viewport: null,
      measurements: null
    })).toBe(true);

    const invalidCases: unknown[] = [
      null,
      undefined,
      0,
      "snapshot",
      [],
      {},
      { ...valid, version: 0 },
      { ...valid, version: 2 },
      { ...valid, version: "1" },
      { ...valid, scrollTop: -1 },
      { ...valid, scrollTop: NaN },
      { ...valid, scrollTop: Infinity },
      { ...valid, scrollLeft: NaN },
      { ...valid, viewport: { width: -10, height: 400 } },
      { ...valid, viewport: { width: 800 } },
      { ...valid, viewport: "800x400" },
      { ...valid, measurements: "none" },
      { ...valid, measurements: [{ ...sampleItem, index: -1 }] },
      { ...valid, measurements: [{ ...sampleItem, index: 0.5 }] },
      { ...valid, measurements: [{ ...sampleItem, key: null }] },
      { ...valid, measurements: [{ ...sampleItem, start: NaN }] },
      { ...valid, measurements: [{ ...sampleItem, size: -5 }] },
      { ...valid, measurements: [{ ...sampleItem, lane: -1 }] }
    ];

    for (const candidate of invalidCases) {
      expect(isDataTableScrollSnapshot(candidate)).toBe(false);
    }
  });
});

describe("scroll restoration", () => {
  it("restores a virtualized two-height table to the exact row and offset in its first committed frame after parent useLayoutEffect capture", () => {
    activeHarness = installVirtualLayoutHarness();
    const entries = makeEntries(120);
    let captured: DataTableScrollSnapshot | null = null;
    const firstHandle = createRef<DataTableHandle<Entry>>();

    function Host({
      data,
      handleRef,
      initialScroll,
      onLeave
    }: {
      data: Entry[];
      handleRef: RefObject<DataTableHandle<Entry> | null>;
      initialScroll?: DataTableScrollSnapshot | null;
      onLeave?: (snapshot: DataTableScrollSnapshot | null) => void;
    }) {
      useLayoutEffect(() => {
        const { current } = handleRef;

        return () => {
          onLeave?.(current?.getScrollSnapshot() ?? null);
        };
      }, [handleRef, onLeave]);

      return (
        <DataTable
          columns={columns}
          data={data}
          getRowId={getRowId}
          handleRef={handleRef}
          initialScroll={initialScroll ?? null}
          virtualizedRows={{ estimateHeight: 37, overscan: 4 }}
        />
      );
    }

    const first = render(
      <Host
        data={entries}
        handleRef={firstHandle}
        onLeave={snapshot => {
          captured = snapshot;
        }}
      />,
      { wrapper }
    );

    const firstViewport = firstHandle.current!.viewport!;
    activeHarness.flushRowMeasurements();

    // Scroll down in steps so rows of both heights (36.7px and 79.4px) are measured into the cache.
    for (const offset of [300, 600, 900, 1200, 1420]) {
      firstViewport.scrollTop = offset;
      fireEvent.scroll(firstViewport);
      activeHarness.flushRowMeasurements();
    }

    const expectedOffset = firstViewport.scrollTop;
    const expectedTopRow = topVisibleRow(first.container, firstViewport);
    const expectedRenderedIds = [...first.container.querySelectorAll<HTMLElement>(":scope .ledger-tbody [data-row-id]")]
      .map(row => row.dataset.rowId);

    expect(expectedOffset).toBe(1420);
    expect(expectedTopRow).not.toBeNull();
    // Alternating 36.7px and 79.4px rows put row-24 at 1420px (estimated 37px rows would land near row-38).
    expect(expectedTopRow!.id).toBe("row-24");
    expect(expectedRenderedIds.length).toBeGreaterThan(0);

    // Unmount triggers the parent's `useLayoutEffect` cleanup, which takes the snapshot.
    first.unmount();

    expect(captured).not.toBeNull();
    expect(isDataTableScrollSnapshot(captured)).toBe(true);

    // Round-trip through JSON + guard as a storage/history consumer does, with no cast.
    const serialized = JSON.stringify(captured);
    const raw: unknown = JSON.parse(serialized);

    if (!isDataTableScrollSnapshot(raw)) {
      throw new Error("Expected serialized snapshot to pass guard");
    }

    const secondHandle = createRef<DataTableHandle<Entry>>();
    const second = render(
      <Host data={entries} handleRef={secondHandle} initialScroll={raw} />,
      { wrapper }
    );

    // First committed frame — before any rAF or follow-up measurement tick.
    const secondViewport = secondHandle.current!.viewport!;
    const restoredTopRow = topVisibleRow(second.container, secondViewport);
    const restoredRenderedIds = [...second.container.querySelectorAll<HTMLElement>(":scope .ledger-tbody [data-row-id]")]
      .map(row => row.dataset.rowId);

    expect(second.container.querySelector(".ledger-root")?.hasAttribute("initialscroll")).toBe(false);
    expect(secondViewport.scrollTop).toBe(expectedOffset);
    expect(restoredTopRow).not.toBeNull();
    expect(restoredTopRow!.id).toBe("row-24");
    expect(restoredTopRow!.offsetFromViewportTop).toBeCloseTo(expectedTopRow!.offsetFromViewportTop, 4);
    expect(restoredRenderedIds).toEqual(expectedRenderedIds);

    // Re-measuring the mounted rows with the same two heights produces zero scroll jump.
    activeHarness.flushRowMeasurements();
    expect(secondViewport.scrollTop).toBe(expectedOffset);
  });

  it("tolerates other columns and stale row measurements without throwing and keeps virtualized scrollLeft", () => {
    activeHarness = installVirtualLayoutHarness();
    const firstHandle = createRef<DataTableHandle<Entry>>();
    const first = render(
      <DataTable
        columns={columns}
        data={makeEntries(80)}
        getRowId={getRowId}
        handleRef={firstHandle}
        virtualizedRows={{ estimateHeight: 37, overscan: 2 }}
      />,
      { wrapper }
    );

    const firstViewport = firstHandle.current!.viewport!;
    activeHarness.flushRowMeasurements();
    firstViewport.scrollTop = 700;
    firstViewport.scrollLeft = 160;
    fireEvent.scroll(firstViewport);
    activeHarness.flushRowMeasurements();

    const expectedTop = firstViewport.scrollTop;
    const snapshot = firstHandle.current!.getScrollSnapshot();
    first.unmount();

    const otherColumns: Array<ColumnDef<Entry, any>> = [
      { accessorKey: "id", header: "ID" },
      { accessorKey: "tall", header: "Tall" }
    ];
    // Different row ids (stale measurements) and different columns: restores best-effort.
    const replacedEntries = makeEntries(80).map((entry, index) => {
      return { ...entry, id: `fresh-${String(index)}` };
    });

    const secondHandle = createRef<DataTableHandle<Entry>>();
    const second = render(
      <DataTable
        columns={otherColumns}
        data={replacedEntries}
        getRowId={getRowId}
        handleRef={secondHandle}
        initialScroll={snapshot}
        virtualizedRows={{ estimateHeight: 37, overscan: 2 }}
      />,
      { wrapper }
    );

    const secondViewport = secondHandle.current!.viewport!;
    const headerViewport = second.container.querySelector<HTMLElement>(".ledger-header");

    expect(secondViewport.scrollTop).toBe(expectedTop);
    expect(secondViewport.scrollLeft).toBe(160);
    expect(headerViewport?.scrollLeft).toBe(160);
  });

  it("clamps cleanly without throwing when restored onto fewer rows than when captured", () => {
    activeHarness = installVirtualLayoutHarness();
    const firstHandle = createRef<DataTableHandle<Entry>>();
    const first = render(
      <DataTable
        columns={columns}
        data={makeEntries(100)}
        getRowId={getRowId}
        handleRef={firstHandle}
        virtualizedRows={{ estimateHeight: 37, overscan: 2 }}
      />,
      { wrapper }
    );

    const firstViewport = firstHandle.current!.viewport!;
    activeHarness.flushRowMeasurements();
    firstViewport.scrollTop = 1800;
    fireEvent.scroll(firstViewport);
    activeHarness.flushRowMeasurements();

    const snapshot = firstHandle.current!.getScrollSnapshot();
    first.unmount();

    // Restore onto only 8 rows (~464px total against a 360px viewport).
    const fewerEntries = makeEntries(8);
    const secondHandle = createRef<DataTableHandle<Entry>>();
    const second = render(
      <DataTable
        columns={columns}
        data={fewerEntries}
        getRowId={getRowId}
        handleRef={secondHandle}
        initialScroll={snapshot}
        virtualizedRows={{ estimateHeight: 37, overscan: 2 }}
      />,
      { wrapper }
    );

    const secondViewport = secondHandle.current!.viewport!;
    const renderedIds = [...second.container.querySelectorAll<HTMLElement>(":scope .ledger-tbody [data-row-id]")]
      .map(row => row.dataset.rowId);

    expect(secondViewport.scrollTop).toBeGreaterThan(0);
    expect(secondViewport.scrollTop).toBeLessThan(1800);
    expect(renderedIds).toContain("row-7");
  });

  it("starts at the top when mounted with no rows and does not scroll when rows arrive later", () => {
    activeHarness = installVirtualLayoutHarness();
    const firstHandle = createRef<DataTableHandle<Entry>>();
    const first = render(
      <DataTable
        columns={columns}
        data={makeEntries(80)}
        getRowId={getRowId}
        handleRef={firstHandle}
        virtualizedRows={{ estimateHeight: 37, overscan: 2 }}
      />,
      { wrapper }
    );

    const firstViewport = firstHandle.current!.viewport!;
    activeHarness.flushRowMeasurements();
    firstViewport.scrollTop = 900;
    fireEvent.scroll(firstViewport);
    const snapshot = firstHandle.current!.getScrollSnapshot();
    first.unmount();

    const secondHandle = createRef<DataTableHandle<Entry>>();
    const second = render(
      <DataTable
        columns={columns}
        data={[]}
        getRowId={getRowId}
        handleRef={secondHandle}
        initialScroll={snapshot}
        virtualizedRows={{ estimateHeight: 37, overscan: 2 }}
      />,
      { wrapper }
    );

    expect(secondHandle.current!.viewport!.scrollTop).toBe(0);

    // Rows arriving later must not retroactively jump to the mount-only snapshot.
    second.rerender(
      <DataTable
        columns={columns}
        data={makeEntries(80)}
        getRowId={getRowId}
        handleRef={secondHandle}
        initialScroll={snapshot}
        virtualizedRows={{ estimateHeight: 37, overscan: 2 }}
      />
    );

    expect(secondHandle.current!.viewport!.scrollTop).toBe(0);
    const renderedIds = [...second.container.querySelectorAll<HTMLElement>(":scope .ledger-tbody [data-row-id]")]
      .map(row => row.dataset.rowId);
    expect(renderedIds[0]).toBe("row-0");
  });

  it("silently ignores a snapshot from another shape version without throwing", () => {
    activeHarness = installVirtualLayoutHarness();
    const foreignVersion = {
      version: 99,
      scrollTop: 1200,
      scrollLeft: 50,
      viewport: { width: 800, height: 360 },
      measurements: []
    } as unknown as DataTableScrollSnapshot;

    const handle = createRef<DataTableHandle<Entry>>();
    const { container } = render(
      <DataTable
        columns={columns}
        data={makeEntries(80)}
        getRowId={getRowId}
        handleRef={handle}
        initialScroll={foreignVersion}
        virtualizedRows={{ estimateHeight: 37, overscan: 2 }}
      />,
      { wrapper }
    );

    expect(handle.current!.viewport!.scrollTop).toBe(0);
    expect(handle.current!.viewport!.scrollLeft).toBe(0);
    const renderedIds = [...container.querySelectorAll<HTMLElement>(":scope .ledger-tbody [data-row-id]")]
      .map(row => row.dataset.rowId);
    expect(renderedIds[0]).toBe("row-0");
  });

  it("restores vertical and horizontal scroll on a non-virtualized table and mirrors header scrollLeft", () => {
    const firstHandle = createRef<DataTableHandle<Entry>>();
    const entries = makeEntries(20);
    const first = render(
      <DataTable columns={columns} data={entries} getRowId={getRowId} handleRef={firstHandle} />,
      { wrapper }
    );

    const firstViewport = firstHandle.current!.viewport!;
    firstViewport.scrollTop = 240;
    firstViewport.scrollLeft = 180;

    const snapshot = firstHandle.current!.getScrollSnapshot();
    expect(isDataTableScrollSnapshot(snapshot)).toBe(true);
    first.unmount();

    const secondHandle = createRef<DataTableHandle<Entry>>();
    const second = render(
      <DataTable
        columns={columns}
        data={entries}
        getRowId={getRowId}
        handleRef={secondHandle}
        initialScroll={snapshot}
      />,
      { wrapper }
    );

    const secondViewport = secondHandle.current!.viewport!;
    const headerViewport = second.container.querySelector<HTMLElement>(".ledger-header");

    expect(secondViewport.scrollTop).toBe(240);
    expect(secondViewport.scrollLeft).toBe(180);
    expect(headerViewport?.scrollLeft).toBe(180);
  });

  it("preserves scrollTop, top row, and unmeasured estimates across initialScroll when rowHeight resolves from a CSS variable, and still re-measures on later density changes", () => {
    activeHarness = installVirtualLayoutHarness({
      probeHeight: 40,
      rowHeight: () => 40
    });
    const entries = makeEntries(120);
    const firstHandle = createRef<DataTableHandle<Entry>>();

    const first = render(
      <DataTable
        virtualizedRows
        columns={columns}
        data={entries}
        getRowId={getRowId}
        handleRef={firstHandle}
        rowHeight="var(--row-height)"
      />,
      { wrapper }
    );

    const firstViewport = firstHandle.current!.viewport!;
    activeHarness.flushRowMeasurements();

    // Jump straight to 1517px so intermediate rows remain unmeasured and rely on the resolved 40px estimate.
    firstViewport.scrollTop = 1517;
    fireEvent.scroll(firstViewport);
    activeHarness.flushRowMeasurements();

    const expectedOffset = firstViewport.scrollTop;
    const expectedTopRow = topVisibleRow(first.container, firstViewport);
    const expectedRenderedIds = [...first.container.querySelectorAll<HTMLElement>(":scope .ledger-tbody [data-row-id]")]
      .map(row => row.dataset.rowId);

    expect(expectedOffset).toBe(1517);
    expect(expectedTopRow).not.toBeNull();

    const snapshot = firstHandle.current!.getScrollSnapshot();
    expect(isDataTableScrollSnapshot(snapshot)).toBe(true);
    first.unmount();

    const secondHandle = createRef<DataTableHandle<Entry>>();
    const second = render(
      <DataTable
        virtualizedRows
        columns={columns}
        data={entries}
        getRowId={getRowId}
        handleRef={secondHandle}
        initialScroll={snapshot}
        rowHeight="var(--row-height)"
      />,
      { wrapper }
    );

    const secondViewport = secondHandle.current!.viewport!;
    const restoredTopRow = topVisibleRow(second.container, secondViewport);
    const restoredRenderedIds = [...second.container.querySelectorAll<HTMLElement>(":scope .ledger-tbody [data-row-id]")]
      .map(row => row.dataset.rowId);

    expect(secondViewport.scrollTop).toBe(expectedOffset);
    expect(restoredTopRow).toEqual(expectedTopRow);
    expect(restoredRenderedIds).toEqual(expectedRenderedIds);

    // Flushing measurements of the mounted rows produces zero scroll jump.
    activeHarness.flushRowMeasurements();
    expect(secondViewport.scrollTop).toBe(expectedOffset);
    expect(measureBodyHeight(secondViewport)).toBe(120 * 40);

    // Switching density later (40px -> 32px) still invalidates and re-measures the virtualizer.
    activeHarness.resizeProbe(32, () => 32);
    activeHarness.flushRowMeasurements();
    expect(measureBodyHeight(secondViewport)).toBe(120 * 32);
  });

  it("seeds initialScroll measurements for rows that matched estimateHeight so transient pre-autosize wrapping on mount never shifts scrollTop", () => {
    activeHarness = installVirtualLayoutHarness({
      probeHeight: 40,
      rowHeight: () => 40
    });
    const entries = makeEntries(120);
    const firstHandle = createRef<DataTableHandle<Entry>>();

    const first = render(
      <DataTable
        virtualizedRows
        columns={columns}
        data={entries}
        getRowId={getRowId}
        handleRef={firstHandle}
        rowHeight="var(--row-height)"
      />,
      { wrapper }
    );

    const firstViewport = firstHandle.current!.viewport!;
    activeHarness.flushRowMeasurements();

    firstViewport.scrollTop = 1500;
    fireEvent.scroll(firstViewport);
    activeHarness.flushRowMeasurements();

    const expectedTopRow = topVisibleRow(first.container, firstViewport);
    const snapshot = firstHandle.current!.getScrollSnapshot();
    expect(isDataTableScrollSnapshot(snapshot)).toBe(true);
    first.unmount();

    // Simulate pre-autosize narrow columns causing rows to wrap to 61px on initial ref attach
    // before column autosizing widens them back to 40px and ResizeObserver reports 40px.
    activeHarness.setTransientOffsetHeight(() => 61);

    const secondHandle = createRef<DataTableHandle<Entry>>();
    const second = render(
      <DataTable
        virtualizedRows
        columns={columns}
        data={entries}
        getRowId={getRowId}
        handleRef={secondHandle}
        initialScroll={snapshot}
        rowHeight="var(--row-height)"
      />,
      { wrapper }
    );

    activeHarness.setTransientOffsetHeight(null);

    const secondViewport = secondHandle.current!.viewport!;
    expect(secondViewport.scrollTop).toBe(1500);
    expect(topVisibleRow(second.container, secondViewport)).toEqual(expectedTopRow);

    activeHarness.flushRowMeasurements();
    expect(secondViewport.scrollTop).toBe(1500);
    expect(measureBodyHeight(secondViewport)).toBe(120 * 40);
  });

  it("returns null once a passive useEffect cleanup runs after unmount", () => {
    let passiveSnapshot: DataTableScrollSnapshot | null | undefined;

    function PassiveHost() {
      const handleRef = useRef<DataTableHandle<Entry>>(null);

      useEffect(() => {
        const capturedHandle = handleRef.current;

        return () => {
          passiveSnapshot = capturedHandle?.getScrollSnapshot() ?? null;
        };
      }, []);

      return <DataTable virtualizedRows columns={columns} data={makeEntries(10)} getRowId={getRowId} handleRef={handleRef} />;
    }

    const view = render(<PassiveHost />, { wrapper });
    view.unmount();

    expect(passiveSnapshot).toBeNull();
  });
});
