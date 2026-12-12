import type { Row } from "./types";

import { describe, expect, it } from "vitest";

import { defaultLabels } from "./labels";
import { landingIndex, rowDragSpeech } from "./row-drag-speech";

interface Item {
  name: string;
}

/**
 * Rows as the speech reads them — an id, an index in `data`, a name — starting at `firstIndex`,
 * as a second page's rows do.
 */
function rowsFrom(firstIndex: number, names: string[]): Array<Row<Item>> {
  return names.map((name, offset) => ({
    id: name,
    index: firstIndex + offset,
    original: { name }
  } as unknown as Row<Item>));
}

function speak(mode: "flat" | "tree", rows: Array<Row<Item>>, lifted: Row<Item>) {
  const said: string[] = [];
  const speech = rowDragSpeech({
    mode,
    labels: defaultLabels,
    announce: message => {
      said.push(message);
    },
    row: lifted,
    rows,
    nameRow: row => row.original.name
  });

  return { said, speech };
}

describe("landingIndex", () => {
  it.each([
    [0, 1, "after", 1],
    [0, 2, "before", 1],
    [2, 0, "before", 0],
    [2, 0, "after", 1],
    [1, 1, "after", 1]
  ] as const)("lands an item from %i dropped beside %i on its %s side at %i", (from, target, side, expected) => {
    expect(landingIndex(from, target, side)).toBe(expected);
  });
});

describe("rowDragSpeech", () => {
  it("counts a flat row's place among the rows shown, not its index in data", () => {
    const rows = rowsFrom(10, ["Mouse", "Projector", "Webcam"]);
    const { said, speech } = speak("flat", rows, rows[0] as Row<Item>);

    speech.lifted();
    speech.targeted({ rowId: "Webcam", side: "after" });
    speech.dropped();

    expect(said).toEqual([
      "Mouse lifted, position 1 of 3",
      "Moved Mouse to position 3 of 3",
      "Mouse dropped at position 3 of 3"
    ]);
  });

  it("says a flat row dropped without a target at the place it was lifted from", () => {
    const rows = rowsFrom(0, ["Mouse", "Projector", "Webcam"]);
    const { said, speech } = speak("flat", rows, rows[1] as Row<Item>);

    speech.targeted({ rowId: "Webcam", side: "after" });
    speech.targeted(null);
    speech.dropped();

    expect(said.at(-1)).toBe("Projector dropped at position 2 of 3");
  });

  it("says a tree row's move beside or inside the row it would land by", () => {
    const rows = rowsFrom(0, ["Medicine", "Cardiology", "Surgery"]);
    const { said, speech } = speak("tree", rows, rows[1] as Row<Item>);

    speech.lifted();
    speech.targeted({ rowId: "Surgery", side: "inside" });
    speech.targeted({ rowId: null, side: "inside" });
    speech.targeted(null);
    speech.cancelled();

    expect(said).toEqual([
      defaultLabels.rowReorderLifted("Cardiology"),
      "Inside Surgery",
      "Move to top level",
      "Reorder canceled"
    ]);
  });
});
