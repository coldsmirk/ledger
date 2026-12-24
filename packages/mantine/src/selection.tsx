import type { RowData } from "@tanstack/react-table";
import type { MouseEvent } from "react";

import type { Row, TableInstance } from "./types";

/**
 * The injected selection column's header and body cells. Both stop propagation so selection
 * never triggers `onRowClick` (docs/rows.md). Shift-range selection keeps TanStack v9's
 * semantics (`enableRowRangeSelection`, on by default): an ordinary click sets the anchor, a
 * Shift-click applies the display-order range, non-selectable rows excluded. What it never keeps
 * is v9's route to them — `getToggleSelectedHandler()` resolves the gate, the anchor and the
 * display order from the shared core when the click arrives, which is whatever render pass ran
 * last. The controller answers from the commit instead (`use-row-commands.ts`).
 */
import { Checkbox, Radio } from "@mantine/core";
import { use } from "react";

import { useDataTableContext } from "./context";
import { isOwnEvent } from "./interactive";
import { RowNameContext } from "./row-name";
import { SIZES } from "./size";

// The control's body carries ledger's class, which centres the box in the cell: Mantine's body is
// a flex row the cell's text alignment cannot move (styles.css).
const CONTROL_CLASS_NAMES = { body: "ledger-selection-control" };

function noop() {
  // Selection is applied in onClick (where shiftKey exists); the controlled checkbox still
  // needs an onChange to satisfy React's controlled-input contract.
}

/**
 * A press anywhere in a row's selection cell is a press on its box, so that a finger landing beside the box
 * chooses too. The press is handed on with its Shift, which chooses a range, and never reaches the row.
 */
export function pressSelectionCell(event: MouseEvent<HTMLTableCellElement>) {
  event.stopPropagation();

  if (isOwnEvent(event, event.currentTarget)) {
    event.currentTarget
      .querySelector("input[type=\"checkbox\"], input[type=\"radio\"]")
      ?.dispatchEvent(new globalThis.MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        shiftKey: event.shiftKey
      }));
  }
}

export function SelectionHeaderCell<TData extends RowData>({ table }: { table: TableInstance<TData> }) {
  const {
    labels,
    selection,
    size
  } = useDataTableContext();

  if (table.options.enableMultiRowSelection === false) {
    return null;
  }

  const scope = table.options.meta?.ledger?.selectAllScope ?? "all";
  const allSelected = scope === "page" ? table.getIsAllPageRowsSelected() : table.getIsAllRowsSelected();
  // v9 semantics: "some" means "at least one" and stays true at full selection — the
  // indeterminate glyph must therefore be gated on the matching all-selected check.
  const someSelected = scope === "page" ? table.getIsSomePageRowsSelected() : table.getIsSomeRowsSelected();

  return (
    <Checkbox
      aria-label={labels.selectAllRows}
      checked={allSelected}
      classNames={CONTROL_CLASS_NAMES}
      indeterminate={!allSelected && someSelected}
      size={SIZES[size].control}
      onChange={noop}
      onClick={(event: MouseEvent<HTMLInputElement>) => {
        event.stopPropagation();
        // What the box shows is what clicking it departs from — resolved by this render, never
        // asked of the table again when the click lands.
        selection?.toggleAll(scope, !allSelected);
      }}
    />
  );
}

export function SelectionCell<TData extends RowData>({ row }: { row: Row<TData> }) {
  const {
    labels,
    instanceId,
    selection,
    size
  } = useDataTableContext();
  const selected = row.getIsSelected();
  const label = labels.selectRow(use(RowNameContext));

  const select = (event: MouseEvent<HTMLInputElement>) => {
    event.stopPropagation();
    selection?.toggle(
      row as Row<any>,
      event.currentTarget.checked,
      event.shiftKey || event.nativeEvent.shiftKey
    );
  };

  // Single-select is a radio group, not a lone checkbox: one choice at a time is what a radio
  // means, and the shared name makes the rendered rows one group for the platform. (Under
  // virtualization only the mounted window is in that group — the same boundary as autosize.)
  if (row.getCanMultiSelect() === false) {
    return (
      <Radio
        aria-label={label}
        checked={selected}
        classNames={CONTROL_CLASS_NAMES}
        disabled={!row.getCanSelect()}
        name={`${instanceId}-selection`}
        size={SIZES[size].control}
        onChange={noop}
        onClick={select}
      />
    );
  }

  return (
    <Checkbox
      aria-label={label}
      checked={selected}
      classNames={CONTROL_CLASS_NAMES}
      disabled={!row.getCanSelect()}
      // Sub-row selection (escape hatch `enableSubRowSelection`): a parent with a partly
      // selected subtree reads as indeterminate.
      indeterminate={!selected && row.getIsSomeSelected()}
      size={SIZES[size].control}
      onChange={noop}
      onClick={select}
    />
  );
}
