import type { ReactNode, RefObject } from "react";

/**
 * The row at the top of the viewport, kept there as the table is drawn as a list, or as a table
 * again (docs/list-view.md#switching).
 */
import { Component } from "react";

import { ownElements } from "./own-elements";

/**
 * The row standing at the top of `viewport`, clear of the rows pinned over it; none where the table
 * stands at its beginning, which it keeps of itself.
 */
function topRowId(viewport: HTMLDivElement | null): string | null {
  if (viewport === null || viewport.scrollTop === 0) {
    return null;
  }

  const rows = ownElements(viewport, ":scope tr[data-row-id]");
  const covered = rows
    .filter(row => row.dataset.pinnedRow === "top")
    .reduce((height, row) => height + row.getBoundingClientRect().height, 0);
  const top = viewport.getBoundingClientRect().top + covered;
  const standing = rows.find(row => row.dataset.pinnedRow === undefined && row.getBoundingClientRect().bottom > top + 1);

  return standing?.dataset.rowId ?? null;
}

interface KeptTopRowProps {
  listView: boolean;
  viewportRef: RefObject<HTMLDivElement | null>;
  scrollRowToTop: (rowId: string) => void;
  children: ReactNode;
}

/**
 * A class, since only `getSnapshotBeforeUpdate` reads the screen before React changes it.
 */
// eslint-disable-next-line @eslint-react/no-class-component -- no hook runs before React changes the screen.
export class KeptTopRow extends Component<KeptTopRowProps> {
  override getSnapshotBeforeUpdate({ listView }: KeptTopRowProps): string | null {
    const { listView: next, viewportRef } = this.props;

    return listView === next ? null : topRowId(viewportRef.current);
  }

  override componentDidUpdate(_props: KeptTopRowProps, _state: unknown, rowId: string | null): void {
    if (rowId !== null) {
      this.props.scrollRowToTop(rowId);
    }
  }

  override render(): ReactNode {
    return this.props.children;
  }
}
