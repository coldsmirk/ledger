import type { ReactNode, RefObject } from "react";

/**
 * The row at the top of the viewport, kept there as the table is drawn as a list, or as a table
 * again (docs/list-view.md#switching).
 */
import { Component } from "react";

import { topRowId } from "./top-row";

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
