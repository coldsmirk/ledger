import type { RowData } from "@tanstack/react-table";
import type { KeyboardEvent } from "react";

import type { RowReorderKeyboard } from "./row-reorder";
import type { Row, TableInstance } from "./types";

/**
 * The row drag's handle cell: the grip a row is dragged or lifted by, named for the row it moves,
 * and the keys it answers.
 */
import { useDraggable } from "@dnd-kit/react";
import { ActionIcon, Tooltip } from "@mantine/core";
import { createContext, use } from "react";

import { useDataTableContext } from "./context";
import { SIZES } from "./size";

/**
 * The spoken name of the row a handle is drawn in (`row-name.ts`), handed down by the row.
 */
export const RowNameContext = createContext<string | undefined>(undefined);
RowNameContext.displayName = "@coldsmirk/ledger-mantine/RowNameContext";

/**
 * The keys a lifted row's handle answers beside `Space`/`Enter`; an idle handle leaves them to
 * the page. `Tab` drops, as it drops a column panel's grip (dnd-kit's keyboard sensor), and the
 * focus stays on the handle; `Escape` is the lift's before the handle hears it (`drag-escape.ts`).
 */
const LIFTED_KEYS = new Map<string, (keyboard: RowReorderKeyboard) => void>([
  ["ArrowUp", keyboard => keyboard.move(-1)],
  ["ArrowDown", keyboard => keyboard.move(1)],
  ["Home", keyboard => keyboard.moveToEdge("start")],
  ["End", keyboard => keyboard.moveToEdge("end")],
  ["Tab", keyboard => keyboard.drop()]
]);

/**
 * The keyboard channel on one handle: `Space`/`Enter` lifts the row or drops it, and while it is
 * lifted the arrows, `Home`/`End` and `Tab` move or drop it.
 */
function keyOnHandle(event: KeyboardEvent, keyboard: RowReorderKeyboard, rowId: string, lifted: boolean): void {
  const act = event.key === " " || event.key === "Enter"
    ? lifted ? keyboard.drop : () => keyboard.lift(rowId)
    : lifted ? LIFTED_KEYS.get(event.key) : undefined;

  if (!act) {
    return;
  }

  event.preventDefault();
  event.stopPropagation();
  act(keyboard);
}

/**
 * The injected handle cell. The pointer half hands the button to dnd-kit as the draggable;
 * the keyboard half drives the session's index stepping directly. Disabled — visually and for
 * both channels — while something else controls the visible order, with the tooltip saying
 * why (docs/rows.md#row-ordering); orderable grips carry no tooltip.
 */
export function RowDragCell<TData extends RowData>({ row, table }: { row: Row<TData>; table: TableInstance<TData> }) {
  const {
    labels,
    icons,
    rowReorderKeyboard,
    rowReorderInstructionsId,
    size
  } = useDataTableContext();
  const rowOrdering = table.options.meta?.ledger?.rowOrdering;
  const orderable = rowOrdering?.orderable === true;
  const rowName = use(RowNameContext);

  // A pinned row's order is pinning state, not data order (docs/rows.md#row-ordering): it cannot
  // be lifted and is never a drop target, so it carries no handle at all. Gated on the switch,
  // not the state alone — with `enableRowPinning` off the zones never split, and a leftover
  // `rowPinning` value renders as an ordinary, draggable center row. Per-row predicates reject
  // immovable rows (e.g., locked nodes or inline placeholder rows) the same way.
  const pinned = table.options.enableRowPinning === true && row.getIsPinned() !== false;
  const unavailable = pinned || rowOrdering?.canDragRow(row) === false;

  // No Feedback plugin runs (ROW_DRAG_PLUGINS): the handle stays put and the session's own
  // row ghost is the drag's visual. An orderable grip bears no tooltip — one would stand under
  // the pointer about to drag — and is named for assistive technology instead.
  const { ref } = useDraggable({
    id: row.id,
    disabled: !orderable || unavailable
  });

  if (unavailable) {
    return null;
  }

  const lifted = rowReorderKeyboard?.active(row.id) === true;
  const activeRow = table.options.meta?.ledger?.activeRow;
  // With a current row the body is the table's one Tab stop, and a row's handle is reached within
  // that row (WAI-ARIA APG, grid: one Tab stop for the composite): Tab would otherwise cross a
  // handle in every row. Without one, each handle is its own stop — nothing else reaches it.
  const tabStop = activeRow?.enabled !== true || activeRow.id === row.id;

  const handleButton = (
    <ActionIcon
      ref={ref}
      aria-describedby={orderable ? rowReorderInstructionsId : undefined}
      aria-disabled={!orderable || undefined}
      aria-label={rowName === undefined ? undefined : labels.reorderItem(rowName)}
      aria-pressed={lifted || undefined}
      aria-roledescription={labels.dragRoleDescription}
      color="gray"
      size={SIZES[size].action}
      // Inline: Mantine's button ships an unlayered `cursor: pointer`, which beats any cursor
      // the stylesheet's layer could give the handle (docs/styling.md).
      style={{ cursor: orderable ? "grab" : "default" }}
      tabIndex={tabStop ? undefined : -1}
      variant="subtle"
      onBlur={() => {
        // A keyboard lift is bound to the handle that owns the keys — focus leaving it would
        // strand a session nothing can reach.
        if (lifted) {
          rowReorderKeyboard?.cancel();
        }
      }}
      onFocus={() => {
        // A handle focused by the pointer makes its row current, as a press on the row does.
        if (activeRow?.enabled === true && activeRow.id !== row.id && activeRow.canActivate(row)) {
          activeRow.set(row.id);
        }
      }}
      onKeyDown={event => {
        if (rowReorderKeyboard && orderable) {
          keyOnHandle(event, rowReorderKeyboard, row.id, lifted);
        }
      }}
    >
      <icons.reorderRow size={SIZES[size].glyph} />
    </ActionIcon>
  );

  if (orderable) {
    return handleButton;
  }

  return (
    <Tooltip label={labels.rowOrderingUnavailable} openDelay={500}>
      {handleButton}
    </Tooltip>
  );
}
