import type { Rect, VirtualItem, Virtualizer } from "@tanstack/react-virtual";

/**
 * Opaque scroll-restoration snapshots (`docs/virtualization.md#restoring-scroll-position`).
 *
 * A snapshot captures plain, JSON-serializable scroll geometry — the viewport's offsets, its last
 * known dimensions, and TanStack Virtual's measured row heights (`takeSnapshot()`) — tagged with a
 * shape version so storage/history payloads from another version of ledger fail validation instead
 * of restoring corrupt numbers.
 */

const SCROLL_SNAPSHOT_VERSION = 1;

declare const scrollSnapshotBrand: unique symbol;

/**
 * Opaque, plain-data snapshot of a table's scroll position and measured virtualized row heights.
 *
 * Capture with `handle.getScrollSnapshot()`, hold across unmounts (in memory, history state, or
 * storage), validate untrusted values with {@link isDataTableScrollSnapshot}, and pass back to
 * `<DataTable initialScroll={snapshot} />` on remount.
 */
export interface DataTableScrollSnapshot {
  readonly [scrollSnapshotBrand]: "scroll-snapshot";
}

interface SerializedVirtualItem {
  readonly index: number;
  readonly key: string | number;
  readonly start: number;
  readonly size: number;
  readonly end: number;
  readonly lane: number;
}

export interface ScrollSnapshotData {
  readonly version: typeof SCROLL_SNAPSHOT_VERSION;
  readonly scrollTop: number;
  readonly scrollLeft: number;
  readonly viewport: Rect | null;
  readonly measurements: readonly SerializedVirtualItem[] | null;
}

export interface InitialVirtualRestore {
  readonly offset: number;
  readonly measurements: VirtualItem[];
  readonly rect: Rect | undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isNonNegativeFinite(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isViewportRect(value: unknown): value is Rect {
  if (!isRecord(value)) {
    return false;
  }

  return isNonNegativeFinite(value.width) && isNonNegativeFinite(value.height);
}

function isSerializedVirtualItem(value: unknown): value is SerializedVirtualItem {
  if (!isRecord(value)) {
    return false;
  }

  const validKey = typeof value.key === "string" || isFiniteNumber(value.key);

  return isNonNegativeInteger(value.index)
    && validKey
    && isFiniteNumber(value.start)
    && isNonNegativeFinite(value.size)
    && isFiniteNumber(value.end)
    && isNonNegativeInteger(value.lane);
}

/**
 * Validates an unknown value — such as one read back from `sessionStorage` or router history
 * state — as a {@link DataTableScrollSnapshot} written by this version of ledger.
 */
export function isDataTableScrollSnapshot(value: unknown): value is DataTableScrollSnapshot {
  if (!isRecord(value) || value.version !== SCROLL_SNAPSHOT_VERSION) {
    return false;
  }

  if (!isNonNegativeFinite(value.scrollTop) || !isFiniteNumber(value.scrollLeft)) {
    return false;
  }

  if (value.viewport !== null && !isViewportRect(value.viewport)) {
    return false;
  }

  return value.measurements === null
    || (Array.isArray(value.measurements) && value.measurements.every(isSerializedVirtualItem));
}

/**
 * Validates and unwraps a snapshot at the component boundary. Invalid or mismatched-version
 * payloads degrade to `null` instead of throwing.
 */
export function readScrollSnapshot(
  value: DataTableScrollSnapshot | null | undefined
): ScrollSnapshotData | null {
  if (!isDataTableScrollSnapshot(value)) {
    return null;
  }

  return value as unknown as ScrollSnapshotData;
}

function readViewportRect(
  viewport: HTMLDivElement,
  virtualizer: Virtualizer<HTMLDivElement, Element> | null
): Rect | null {
  const virtualRect = virtualizer?.scrollRect;

  if (virtualRect && virtualRect.width > 0 && virtualRect.height > 0) {
    return {
      width: Math.round(virtualRect.width),
      height: Math.round(virtualRect.height)
    };
  }

  const width = Math.round(viewport.offsetWidth);
  const height = Math.round(viewport.offsetHeight);

  if (width > 0 && height > 0) {
    return { width, height };
  }

  return null;
}

function pushVirtualItem(
  items: SerializedVirtualItem[],
  seenKeys: Set<string | number>,
  item: VirtualItem
): void {
  if (typeof item.key !== "string" && !(typeof item.key === "number" && Number.isFinite(item.key))) {
    return;
  }

  if (seenKeys.has(item.key)) {
    return;
  }

  seenKeys.add(item.key);
  items.push({
    index: item.index,
    key: item.key,
    start: item.start,
    size: item.size,
    end: item.end,
    lane: item.lane
  });
}

function serializeVirtualMeasurements(
  virtualizer: Virtualizer<HTMLDivElement, Element>
): SerializedVirtualItem[] {
  const items: SerializedVirtualItem[] = [];
  const seenKeys = new Set<string | number>();

  for (const item of virtualizer.takeSnapshot()) {
    pushVirtualItem(items, seenKeys, item);
  }

  // TanStack Virtual skips populating `itemSizeCache` when a row's measured height equals
  // `estimateSize` (`delta === 0`), so `takeSnapshot()` omits mounted rows that matched the
  // estimate. Include the live virtual window as well so remounting seeds `itemSizeCache` for
  // those rows and avoids transient pre-autosize `offsetHeight` reads shifting `scrollTop`.
  for (const item of virtualizer.getVirtualItems()) {
    pushVirtualItem(items, seenKeys, item);
  }

  items.sort((first, second) => first.index - second.index);

  return items;
}

/**
 * Captures the viewport's current scroll offsets, dimensions, and measured virtualizer row heights
 * as an opaque plain-data snapshot. Returns `null` while the viewport is not mounted.
 */
export function captureScrollSnapshot(
  viewport: HTMLDivElement | null,
  virtualizer: Virtualizer<HTMLDivElement, Element> | null
): DataTableScrollSnapshot | null {
  if (!viewport) {
    return null;
  }

  const rawTop = Number.isFinite(viewport.scrollTop) ? viewport.scrollTop : 0;
  const scrollTop = Math.max(0, rawTop);
  // RTL viewports report negative `scrollLeft`; keep any finite value verbatim.
  const scrollLeft = Number.isFinite(viewport.scrollLeft) ? viewport.scrollLeft : 0;

  const data: ScrollSnapshotData = {
    version: SCROLL_SNAPSHOT_VERSION,
    scrollTop,
    scrollLeft,
    viewport: readViewportRect(viewport, virtualizer),
    measurements: virtualizer === null ? null : serializeVirtualMeasurements(virtualizer)
  };

  return data as unknown as DataTableScrollSnapshot;
}

/**
 * Resolves a validated snapshot into the mount-only options TanStack Virtual expects, clamped to
 * the rows the table mounts with so a snapshot taken on a longer table lands at the end instead of
 * past it. Returns `null` when there is no snapshot or no rows to restore into.
 */
export function resolveInitialVirtualRestore(
  snapshot: ScrollSnapshotData | null,
  rowKeys: ReadonlyArray<string | number>,
  estimateHeight: number
): InitialVirtualRestore | null {
  if (snapshot === null || rowKeys.length === 0) {
    return null;
  }

  const measurements: VirtualItem[] = [];
  const sizeByKey = new Map<string | number, number>();

  if (snapshot.measurements !== null) {
    for (const item of snapshot.measurements) {
      sizeByKey.set(item.key, item.size);
      measurements.push({ ...item });
    }
  }

  let totalHeight = 0;

  for (const key of rowKeys) {
    totalHeight += sizeByKey.get(key) ?? estimateHeight;
  }

  const viewportHeight = snapshot.viewport?.height ?? 0;
  const maxOffset = viewportHeight > 0 ? Math.max(0, totalHeight - viewportHeight) : totalHeight;
  const offset = Math.min(snapshot.scrollTop, maxOffset);
  const rect = snapshot.viewport ? { ...snapshot.viewport } : undefined;

  return {
    offset,
    measurements,
    rect
  };
}
