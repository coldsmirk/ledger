import type { ResolvedDataTableLabels } from "./labels";

import { describe, expect, it } from "vitest";

import { narrateReorder } from "./drag-announcements";
import { defaultLabels } from "./labels";
import { zhCN } from "./locales";

/**
 * Every step of one drag of `item`, taken from the first of three places to the third and back,
 * then dropped at the second — and a second drag given up.
 */
function spokenSteps(labels: ResolvedDataTableLabels, item: string): string[] {
  const said: string[] = [];

  const announce = (message: string) => {
    said.push(message);
  };

  const drag = narrateReorder({
    labels,
    announce,
    item,
    fromIndex: 0,
    count: 3
  });

  drag.lifted();
  drag.movedTo(2);
  drag.movedTo(1);
  drag.dropped(1);

  narrateReorder({
    labels,
    announce,
    item,
    fromIndex: 0,
    count: 3
  }).cancelled();

  return said;
}

describe("narrateReorder", () => {
  it.each([
    [
      "en",
      defaultLabels,
      "Full name",
      [
        "Full name lifted, position 1 of 3",
        "Moved Full name to position 3 of 3",
        "Moved Full name to position 2 of 3",
        "Full name dropped at position 2 of 3",
        "Reorder canceled, Full name returned to position 1"
      ]
    ],
    [
      "zh-CN",
      zhCN,
      "姓名",
      [
        "已拿起“姓名”，位于第 1 位，共 3 项",
        "已将“姓名”移至第 3 位，共 3 项",
        "已将“姓名”移至第 2 位，共 3 项",
        "已放下“姓名”，现位于第 2 位，共 3 项",
        "已取消移动，“姓名”已回到第 1 位"
      ]
    ]
  ])("says each step of a drag in %s, the item at its place of how many", (_locale, labels, item, expected) => {
    expect(spokenSteps(labels, item)).toEqual(expected);
  });

  it("says a move only where the place changed", () => {
    const said: string[] = [];
    const drag = narrateReorder({
      labels: defaultLabels,
      announce: message => {
        said.push(message);
      },
      item: "Email",
      fromIndex: 1,
      count: 3
    });

    drag.movedTo(1);
    drag.movedTo(2);
    drag.movedTo(2);

    expect(said).toEqual(["Moved Email to position 3 of 3"]);
  });
});
