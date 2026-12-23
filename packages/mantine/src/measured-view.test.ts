import type { DrawnContent } from "./measured-view";

import { describe, expect, it } from "vitest";

import { contentAtHand, viewGoneOn } from "./measured-view";

/**
 * The ids of rows `from` up to `to`, `to` left out.
 */
function rows(from: number, to: number): string[] {
  return Array.from({ length: to - from }, (_, index) => String(from + index));
}

/**
 * At which of `steps`, each the rows drawn, the first step's view gave way to another.
 */
function turns(...steps: string[][]): number[] {
  const found: number[] = [];
  let seen: ReadonlySet<string> = new Set(steps[0]);

  for (const [step, drawn] of steps.entries()) {
    const goneOn = viewGoneOn(seen, drawn);

    if (goneOn === undefined) {
      found.push(step);
    }

    seen = goneOn ?? new Set(drawn);
  }

  return found;
}

describe("a view", () => {
  it.each([
    { what: "the same rows are read again", steps: [rows(0, 20), rows(0, 20)] },
    { what: "more are loaded after them, however many", steps: [rows(0, 20), rows(0, 40), rows(0, 400)] },
    { what: "new ones come in at their head", steps: [rows(20, 40), rows(15, 40), rows(0, 40)] },
    { what: "they are put in another order", steps: [rows(0, 20), rows(0, 20).toReversed()] },
    { what: "a branch is unfolded among them, and folded", steps: [rows(0, 20), [...rows(0, 5), ...rows(100, 130), ...rows(5, 20)], [...rows(0, 5), ...rows(100, 115), ...rows(5, 20)]] },
    { what: "one is finished and gone", steps: [rows(0, 20), rows(1, 20)] },
    { what: "none is drawn while they are asked for", steps: [rows(0, 20), [], rows(0, 20)] }
  ])("goes on while $what", ({ steps }) => {
    expect(turns(...steps)).toEqual([]);
  });

  it.each([
    {
      what: "a page is turned",
      steps: [rows(0, 20), rows(20, 40)],
      at: [1]
    },
    {
      what: "a page is turned with nothing drawn between",
      steps: [rows(0, 20), [], rows(20, 40)],
      at: [2]
    },
    {
      what: "a table without rows is given some",
      steps: [[], rows(0, 20)],
      at: [1]
    },
    {
      what: "half of them are gone at once",
      steps: [rows(0, 20), rows(0, 10)],
      at: [1]
    },
    {
      what: "half of them are gone, a few at each letter of a search",
      steps: [rows(0, 100), rows(0, 60), rows(0, 35), rows(0, 20), rows(0, 11)],
      at: [2, 4]
    },
    {
      what: "the lines of a log are gone from its end",
      steps: Array.from({ length: 7 }, (_, step) => rows(step * 5, 20 + step * 5)),
      at: [3, 6]
    }
  ])("gives way to another once $what", ({ steps, at }) => {
    expect(turns(...steps)).toEqual(at);
  });
});

/**
 * What a body draws: each row's data by its id.
 */
function drawnRows(...drawn: Array<[string, unknown]>): DrawnContent {
  return new Map(drawn);
}

describe("the content widths were read from", () => {
  const [harbour, shipping, main] = [{ name: "Harbour" }, { name: "Shipping" }, { name: "Main" }];

  it("is at hand while all of it is drawn, with whatever joined it", () => {
    const drawn = drawnRows(["3", main], ["2", shipping], ["1", harbour]);

    expect(contentAtHand(drawnRows(["1", harbour], ["2", shipping]), drawn)).toBe(drawn);
    expect(contentAtHand(drawnRows(), drawn)).toBe(drawn);
  });

  it.each([
    { what: "scrolled out of the window", drawn: drawnRows(["2", shipping], ["3", main]) },
    { what: "replaced by other data of its row", drawn: drawnRows(["1", { ...harbour }], ["2", shipping]) },
    { what: "a group's row, gone while the first of its members stays", drawn: drawnRows(["member", harbour], ["2", shipping]) }
  ])("is not once some of it is $what, whatever is drawn after", ({ drawn }) => {
    const atHand = contentAtHand(drawnRows(["1", harbour], ["2", shipping]), drawn);

    expect(atHand).toBeUndefined();
    expect(contentAtHand(atHand, drawnRows(["1", harbour], ["2", shipping], ["3", main]))).toBeUndefined();
  });
});
