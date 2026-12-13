/**
 * The columns panel's drag (docs/columns.md#the-columns-panel): a column moved along the
 * orderable columns of its zone as a dnd-kit sortable list, the page held and the move narrated as
 * every ledger drag is (`drag-preset.ts`, `drag-page-hold.ts`, `reorder-narration.ts`), and the
 * drop committed as the header's is (`reorderColumnWithinZone`).
 */
import type { DragEndEvent, DragOverEvent, DragStartEvent } from "@dnd-kit/react";
import type { RowData } from "@tanstack/react-table";

import type { ColumnDropTarget, ColumnZone } from "./column-order";
import type { DragAnnouncer } from "./drag-announcer";
import type { DragPlugins, DragSensors } from "./drag-preset";
import type { DataTableLabels } from "./labels";
import type { ReorderNarration } from "./reorder-narration";
import type { Column, TableInstance } from "./types";

import { arrayMove } from "@dnd-kit/helpers";
import { isSortable } from "@dnd-kit/react/sortable";
import { useMantineStyleNonce } from "@mantine/core";
import { useEffect, useId, useMemo, useRef } from "react";

import { columnHeaderText } from "./build-columns";
import { reorderColumnWithinZone } from "./column-order";
import { useDragAnnouncer } from "./drag-announcer";
import { holdPageForDrag } from "./drag-page-hold";
import { SORTABLE_DRAG_SENSORS, sortableDragPlugins } from "./drag-preset";
import { narrateReorder } from "./reorder-narration";
import { useEventCallback } from "./utils";

/**
 * A zone's columns that move by dragging, in display order — the list one drag moves along.
 */
export interface OrderableZone<TData extends RowData> {
  zone: ColumnZone;
  columns: Array<Column<TData, unknown>>;
}

interface PanelDrag {
  columnId: string;
  ids: string[];
  /**
   * The order the drag has shown so far, kept for a keyboard drop that ends before dnd-kit's
   * optimistic sort has moved the source's own index.
   */
  shown: string[];
  narration: ReorderNarration;
  releasePage: () => void;
}

export interface ColumnsPanelDrag {
  providerProps: {
    plugins: DragPlugins;
    sensors: DragSensors;
    onDragStart: (event: DragStartEvent) => void;
    onDragOver: (event: DragOverEvent) => void;
    onDragEnd: (event: DragEndEvent) => void;
  };
  announcer: DragAnnouncer;
  /**
   * The id of the keyboard's drag model, which every grip that can be dragged describes itself by.
   */
  instructionsId: string;
}

/**
 * Where a column dropped at `index` of `order` stands: after the column before it, or before the
 * one after it where it leads.
 */
function besideNeighbour(order: readonly string[], index: number): ColumnDropTarget | null {
  const before = order[index - 1];

  if (before !== undefined) {
    return { id: before, side: "after" };
  }

  const after = order[index + 1];

  return after === undefined ? null : { id: after, side: "before" };
}

/**
 * The order a drop settles on: dnd-kit's own sortable indexes where its optimistic sort has moved
 * them, else what the drag last showed.
 */
function settledOrder(drag: PanelDrag, event: DragEndEvent): string[] {
  const { source } = event.operation;

  return isSortable(source) && source.index !== source.initialIndex
    ? arrayMove(drag.ids, source.initialIndex, source.index)
    : drag.shown;
}

/**
 * A column a drag lifts: the column, where it stands among its zone's, and the zone's columns.
 */
interface Lifted<TData extends RowData> {
  column: Column<TData, unknown>;
  fromIndex: number;
  ids: string[];
}

/**
 * The column `columnId` as a drag lifts it from the zone among `zones` that holds it; none where
 * no zone holds it.
 */
function findInZones<TData extends RowData>(zones: Array<OrderableZone<TData>>, columnId: string): Lifted<TData> | null {
  for (const { columns } of zones) {
    const fromIndex = columns.findIndex(column => column.id === columnId);
    const column = columns[fromIndex];

    if (column) {
      return {
        column,
        fromIndex,
        ids: columns.map(candidate => candidate.id)
      };
    }
  }

  return null;
}

/**
 * The drag of `lifted`, its lift narrated and the page held.
 */
function lift<TData extends RowData>(
  {
    column,
    fromIndex,
    ids
  }: Lifted<TData>,
  labels: Required<DataTableLabels>,
  announce: DragAnnouncer["announce"]
): PanelDrag {
  const drag: PanelDrag = {
    columnId: column.id,
    ids,
    shown: ids,
    narration: narrateReorder({
      labels,
      announce,
      item: columnHeaderText(column),
      fromIndex,
      count: ids.length
    }),
    releasePage: holdPageForDrag()
  };
  drag.narration.lifted();

  return drag;
}

/**
 * Shows the dragged column where the pointer or the keys have carried it, and says so.
 */
function follow(current: PanelDrag, event: DragOverEvent): void {
  const { source, target } = event.operation;

  if (!source || !target) {
    return;
  }

  const from = current.shown.indexOf(String(source.id));
  const to = current.shown.indexOf(String(target.id));

  if (from === -1 || to === -1 || from === to) {
    return;
  }

  current.shown = arrayMove(current.shown, from, to);
  current.narration.movedTo(to);
}

/**
 * Commits the drop that ended `ended` beside its new neighbour, where it moved the column, and
 * says where it landed.
 */
function drop<TData extends RowData>(table: TableInstance<TData>, ended: PanelDrag, event: DragEndEvent): void {
  const order = settledOrder(ended, event);
  const index = order.indexOf(ended.columnId);
  const target = besideNeighbour(order, index);

  if (target && order.some((id, position) => id !== ended.ids[position])) {
    reorderColumnWithinZone(table, ended.columnId, target);
  }

  ended.narration.dropped(index);
}

/**
 * The panel's drag.
 */
export function useColumnsPanelDrag<TData extends RowData>(
  table: TableInstance<TData>,
  labels: Required<DataTableLabels>,
  zones: Array<OrderableZone<TData>>
): ColumnsPanelDrag {
  const announcer = useDragAnnouncer();
  const instructionsId = useId();
  const nonce = useMantineStyleNonce()?.();
  const plugins = useMemo(() => sortableDragPlugins(nonce), [nonce]);
  const drag = useRef<PanelDrag | null>(null);

  const end = useEventCallback(() => {
    const ended = drag.current;
    drag.current = null;
    ended?.releasePage();

    return ended;
  });

  // A panel closed mid-drag (its popover, say) lets the page go.
  useEffect(() => () => {
    end();
  }, [end]);

  const onDragStart = (event: DragStartEvent) => {
    const lifted = findInZones(zones, String(event.operation.source?.id));

    if (!lifted) {
      return;
    }

    end();
    drag.current = lift(lifted, labels, announcer.announce);
  };

  const onDragOver = (event: DragOverEvent) => {
    if (drag.current) {
      follow(drag.current, event);
    }
  };

  const onDragEnd = (event: DragEndEvent) => {
    const ended = end();

    if (!ended) {
      return;
    }

    if (event.canceled) {
      ended.narration.canceled();
    } else {
      drop(table, ended, event);
    }
  };

  return {
    providerProps: {
      plugins,
      sensors: SORTABLE_DRAG_SENSORS,
      onDragStart,
      onDragOver,
      onDragEnd
    },
    announcer,
    instructionsId
  };
}
