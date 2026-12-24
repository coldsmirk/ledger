import type { RowData } from "@tanstack/react-table";

import type { DataTableBaseProps } from "./data-table-props";

/**
 * A table drawn as a list (docs/list-view.md): what of its presentation a list view is drawn with.
 */
import { warnOnce } from "./env";

/**
 * `presentation` as the table draws it: in list view with no head, no window of columns and no floor
 * under the columns' width, and `listView` telling whether it is one. A list view asked of a table
 * that was given nothing to draw its rows by stays a table.
 */
export function drawnPresentation<TData extends RowData>(presentation: DataTableBaseProps<TData>): DataTableBaseProps<TData> {
  const listView = presentation.listView === true && presentation.renderListRow !== undefined;

  if (presentation.listView === true && !listView) {
    warnOnce("list-view-without-rows", "listView is set without renderListRow — the table stays a table (docs/list-view.md).");
  }

  return listView
    ? {
        ...presentation,
        listView,
        withColumnHeaders: false,
        virtualizedColumns: false,
        tableMinWidth: undefined
      }
    : { ...presentation, listView };
}
