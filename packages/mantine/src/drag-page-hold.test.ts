import { afterEach, describe, expect, it } from "vitest";

import { holdPageForDrag } from "./drag-page-hold";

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
