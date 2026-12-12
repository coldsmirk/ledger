import type { Row } from "./types";

import { describe, expect, it } from "vitest";

import { defaultLabels } from "./labels";
import { narrateRowDrag } from "./row-drag-narration";

interface Item {
  name: string;
}

/**
 * Rows as the narration reads them — an id, an index in `data`, a name — starting at `firstIndex`,
 * as a second page's rows do.
 */
function rowsFrom(firstIndex: number, names: string[]): Array<Row<Item>> {
  return names.map((name, offset) => ({
    id: name,
    index: firstIndex + offset,
    original: { name }
  } as unknown as Row<Item>));
}

function narrate(mode: "flat" | "tree", rows: Array<Row<Item>>, lifted: Row<Item>) {
  const said: string[] = [];
  const narration = narrateRowDrag({
    mode,
    labels: defaultLabels,
    announce: message => {
      said.push(message);
    },
    row: lifted,
    rows,
    nameRow: row => row.original.name
  });

  return { said, narration };
}

describe("narrateRowDrag", () => {
  it("counts a flat row's place among the rows shown, not its index in data", () => {
    const rows = rowsFrom(10, ["Mouse", "Projector", "Webcam"]);
    const { said, narration } = narrate("flat", rows, rows[0] as Row<Item>);

    narration.lifted();
    narration.targeted({ rowId: "Webcam", side: "after" });
    narration.dropped();

    expect(said).toEqual([
      "Mouse lifted, position 1 of 3",
      "Moved Mouse to position 3 of 3",
      "Mouse dropped at position 3 of 3"
    ]);
  });

  it("says a flat row dropped without a target at the place it was lifted from", () => {
    const rows = rowsFrom(0, ["Mouse", "Projector", "Webcam"]);
    const { said, narration } = narrate("flat", rows, rows[1] as Row<Item>);

    narration.targeted({ rowId: "Webcam", side: "after" });
    narration.targeted(null);
    narration.dropped();

    expect(said.at(-1)).toBe("Projector dropped at position 2 of 3");
  });

  it("says a tree row's move beside or inside the row it would land by", () => {
    const rows = rowsFrom(0, ["Medicine", "Cardiology", "Surgery"]);
    const { said, narration } = narrate("tree", rows, rows[1] as Row<Item>);

    narration.lifted();
    narration.targeted({ rowId: "Surgery", side: "inside" });
    narration.targeted({ rowId: null, side: "inside" });
    narration.targeted(null);
    narration.canceled();

    expect(said).toEqual([
      "Cardiology lifted",
      "Inside Surgery",
      "Move to top level",
      "Reorder canceled"
    ]);
  });
});
