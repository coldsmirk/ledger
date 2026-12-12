import { Accessibility, AutoScroller, Cursor, Feedback, PreventSelection } from "@dnd-kit/dom";
import { afterEach, describe, expect, it } from "vitest";

import { holdPageForDrag, ROW_DRAG_PLUGINS, sortableDragPlugins } from "./drag";

function selectText(): void {
  const text = document.createElement("p");
  text.textContent = "A line a press began selecting";
  document.body.append(text);

  const range = document.createRange();
  range.selectNodeContents(text);
  document.getSelection()?.addRange(range);
}

afterEach(() => {
  document.getSelection()?.removeAllRanges();
  document.body.replaceChildren();
});

describe("holdPageForDrag", () => {
  it("holds the page through body[data-ledger-dragging] until released", () => {
    const release = holdPageForDrag();

    expect(document.body.dataset.ledgerDragging).toBe("");

    release();

    expect(document.body.dataset.ledgerDragging).toBeUndefined();
  });

  it("clears the selection the press began", () => {
    selectText();

    const release = holdPageForDrag();

    expect(document.getSelection()?.rangeCount).toBe(0);
    release();
  });

  it("clears a selection made while held, and none once released", () => {
    const release = holdPageForDrag();

    selectText();
    document.dispatchEvent(new Event("selectionchange"));
    expect(document.getSelection()?.rangeCount).toBe(0);

    release();
    selectText();
    document.dispatchEvent(new Event("selectionchange"));
    expect(document.getSelection()?.rangeCount).toBe(1);
  });

  it("adds no style element to the document", () => {
    const styles = document.querySelectorAll("style").length;
    const release = holdPageForDrag();

    expect(document.querySelectorAll("style")).toHaveLength(styles);
    release();
  });
});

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
