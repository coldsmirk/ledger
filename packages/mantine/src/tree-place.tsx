import type { ReactNode } from "react";

import type { Row } from "./types";

/**
 * A row's place in its tree, drawn around the content of the cell that opens the row: the first data
 * cell of a table's row, or the one cell of a list view's.
 */
import { ExpanderCell } from "./expander";

export const TREE_INDENT_PX = 20;

/**
 * Where a row stands in its tree.
 */
export interface TreePlace {
  depth: number;
  canExpand: boolean;
  rowLoading: boolean;
}

/**
 * `content` set in `row`'s tree: indented by depth, after the inline expander — or the space one would
 * take — where the expander stands inline.
 */
export function inTree(content: ReactNode, row: Row<any>, place: TreePlace): ReactNode {
  const { table } = row;
  const ledger = table.options.meta?.ledger;
  const inlineExpander = ledger?.expansionConfig.placement === "inline"
    && Boolean(table.options.getSubRows || ledger.renderDetailPanel);

  if (inlineExpander && !row.getIsGrouped()) {
    return (
      <div data-tree-cell style={place.depth > 0 ? { paddingInlineStart: place.depth * TREE_INDENT_PX } : undefined}>
        {place.canExpand
          ? <ExpanderCell loading={place.rowLoading} row={row} />
          : <span aria-hidden data-expander-spacer />}

        <div data-tree-cell-content>{content}</div>
      </div>
    );
  }

  return place.depth > 0 ? <div style={{ paddingInlineStart: place.depth * TREE_INDENT_PX }}>{content}</div> : content;
}
