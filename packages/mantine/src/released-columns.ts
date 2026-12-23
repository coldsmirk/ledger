/**
 * The pinned columns a table has no room to hold (docs/pinning.md#room-for-what-scrolls), told by the table
 * on screen to what stands outside it: the columns panel, which has the instance alone, and the host.
 */
import type { RowData } from "@tanstack/react-table";

import type { TableInstance } from "./types";

import { useLayoutEffect, useRef, useSyncExternalStore } from "react";

import { useEventCallback } from "./utils";

/**
 * Who the table tells, on the instance (`meta.ledger`), and what it told last.
 */
export interface ReleasedColumns {
  /**
   * In display order, and of one identity until others are.
   */
  get: () => readonly string[];
  set: (columnIds: readonly string[]) => void;
  subscribe: (listener: () => void) => () => void;
}

const NONE: readonly string[] = [];

function areSame(one: readonly string[], other: readonly string[]): boolean {
  return one.length === other.length && one.every((id, index) => id === other[index]);
}

export function createReleasedColumns(): ReleasedColumns {
  const listeners = new Set<() => void>();
  let released = NONE;

  return {
    get: () => released,
    set: columnIds => {
      if (areSame(released, columnIds)) {
        return;
      }

      released = columnIds;

      for (const listener of listeners) {
        listener();
      }
    },
    subscribe: listener => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    }
  };
}

/**
 * Tells the panel and the host's `onChange` of `released`, before the frame that first shows it, and that
 * there are none as the table leaves the page: it may come back as wide as it needs, and says nothing then.
 */
export function useReleasedReport(
  store: ReleasedColumns | undefined,
  released: readonly string[],
  onChange: ((columnIds: string[]) => void) | undefined
): void {
  const told = useRef(NONE);
  const tell = useEventCallback((columnIds: readonly string[]) => {
    if (areSame(told.current, columnIds)) {
      return;
    }

    told.current = columnIds;
    onChange?.([...columnIds]);
  });

  useLayoutEffect(() => {
    store?.set(released);
    tell(released);
  }, [store, released, tell]);

  useLayoutEffect(() => () => store?.set(NONE), [store]);
  useLayoutEffect(() => () => tell(NONE), [tell]);
}

/**
 * What an instance that no ledger hook made has to tell.
 */
const NEVER_TOLD = createReleasedColumns();

/**
 * The pinned columns the table on screen of `table` has no room to hold, heard anew as others are.
 */
export function useReleasedColumns<TData extends RowData>(table: TableInstance<TData>): readonly string[] {
  const { get, subscribe } = table.options.meta?.ledger?.releasedColumns ?? NEVER_TOLD;

  return useSyncExternalStore(subscribe, get, get);
}
