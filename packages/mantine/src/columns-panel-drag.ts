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
 * The Escape that gave a drag up goes no further than where dnd-kit's sensor took it — for a
 * keyboard drag, the document — so the panel's own popover, which closes on any Escape inside it,
 * and any host below never see it.
 */
function stopEscapeOfDrag(nativeEvent: Event | undefined): void {
  if (nativeEvent instanceof KeyboardEvent && nativeEvent.key === "Escape") {
    nativeEvent.stopPropagation();
  }
}

/**
 * The panel's drag. `onDraggingChange` is told as a drag begins and ends: the popover a panel
 * opens in keeps Escape for the drag meanwhile, which a pointer drag's sensor takes only after the
 * popover has seen it.
 */
export function useColumnsPanelDrag<TData extends RowData>(
  table: TableInstance<TData>,
  labels: Required<DataTableLabels>,
  zones: Array<OrderableZone<TData>>,
  onDraggingChange?: (dragging: boolean) => void
): ColumnsPanelDrag {
  const announcer = useDragAnnouncer();
  const instructionsId = useId();
  const nonce = useMantineStyleNonce()?.();
  const plugins = useMemo(() => sortableDragPlugins(nonce), [nonce]);
  const drag = useRef<PanelDrag | null>(null);
  const tellDragging = useEventCallback(onDraggingChange);

  const end = useEventCallback(() => {
    const ended = drag.current;
    drag.current = null;

    if (ended) {
      ended.releasePage();
      tellDragging(false);
    }

    return ended;
  });

  // A panel closed mid-drag (its popover, say) lets the page go.
  useEffect(() => () => {
    end();
  }, [end]);

  const onDragStart = (event: DragStartEvent) => {
    const columnId = String(event.operation.source?.id);
    const zone = zones.find(candidate => candidate.columns.some(column => column.id === columnId));
    const fromIndex = zone?.columns.findIndex(column => column.id === columnId) ?? -1;
    const column = zone?.columns[fromIndex];

    if (!zone || !column) {
      return;
    }

    end();

    const ids = zone.columns.map(candidate => candidate.id);
    drag.current = {
      columnId,
      ids,
      shown: ids,
      narration: narrateReorder({
        labels,
        announce: announcer.announce,
        item: columnHeaderText(column),
        fromIndex,
        count: ids.length
      }),
      releasePage: holdPageForDrag()
    };
    drag.current.narration.lifted();
    tellDragging(true);
  };

  const onDragOver = (event: DragOverEvent) => {
    const { current } = drag;
    const { source, target } = event.operation;

    if (!current || !source || !target) {
      return;
    }

    const from = current.shown.indexOf(String(source.id));
    const to = current.shown.indexOf(String(target.id));

    if (from === -1 || to === -1 || from === to) {
      return;
    }

    current.shown = arrayMove(current.shown, from, to);
    current.narration.movedTo(to);
  };

  const onDragEnd = (event: DragEndEvent) => {
    const ended = end();

    if (!ended) {
      return;
    }

    if (event.canceled) {
      stopEscapeOfDrag(event.nativeEvent);
      ended.narration.canceled();

      return;
    }

    const order = settledOrder(ended, event);
    const index = order.indexOf(ended.columnId);
    const target = besideNeighbour(order, index);

    if (target && order.some((id, position) => id !== ended.ids[position])) {
      reorderColumnWithinZone(table, ended.columnId, target);
    }

    ended.narration.dropped(index);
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
