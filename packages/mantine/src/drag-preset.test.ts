import { Accessibility, AutoScroller, Cursor, Feedback, PreventSelection } from "@dnd-kit/dom";
import { describe, expect, it } from "vitest";

import { ROW_DRAG_PLUGINS, sortableDragPlugins } from "./drag-preset";

describe("dnd-kit's plugins beside a ledger drag", () => {
  it("runs neither Cursor, PreventSelection nor Accessibility beside a sortable list", () => {
    const plugins = sortableDragPlugins(undefined);

    expect(plugins).toContain(Feedback);
    expect(plugins).toContain(AutoScroller);
    expect(plugins).not.toContain(Cursor);
    expect(plugins).not.toContain(PreventSelection);
    expect(plugins).not.toContain(Accessibility);
  });

  it("runs edge scrolling alone beside a row drag", () => {
    expect(ROW_DRAG_PLUGINS).toEqual([AutoScroller]);
  });
});
