import { afterEach, describe, expect, it } from "vitest";

import { ownElements } from "./own-elements";

/**
 * A table whose first row unfolds a panel that draws a table of its own, their rows by the same ids.
 */
function nestedTables(): { outer: HTMLElement; inner: HTMLElement } {
  document.body.innerHTML = `
    <div class="ledger-main" id="outer">
      <div class="viewport">
        <p data-row-id="1" data-of="outer"></p>
        <div class="ledger-main" id="inner"><p data-row-id="1" data-of="inner"></p></div>
        <p data-row-id="2" data-of="outer"></p>
      </div>
    </div>
  `;

  return { outer: document.querySelector<HTMLElement>("#outer")!, inner: document.querySelector<HTMLElement>("#inner")! };
}

/**
 * The rows found as those of the table `region` is a part of, each with the table that drew it.
 */
function ownRows(region: HTMLElement): string[] {
  return ownElements(region, "[data-row-id]").map(({ dataset }) => `${dataset.of}:${dataset.rowId}`);
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("ownElements", () => {
  it("finds a table's own elements, from the table as from a part of it", () => {
    const { outer } = nestedTables();

    expect(ownRows(outer)).toEqual(["outer:1", "outer:2"]);
    expect(ownRows(outer.querySelector<HTMLElement>(".viewport")!)).toEqual(["outer:1", "outer:2"]);
  });

  it("finds those of the table drawn within it from that one", () => {
    expect(ownRows(nestedTables().inner)).toEqual(["inner:1"]);
  });
});
