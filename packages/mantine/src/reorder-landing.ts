/**
 * Where an item moved along a list lands — the one rule a row drag's commit, its narration and the
 * header drag's narration share.
 */

/**
 * The place an item taken from `fromIndex` lands at once dropped `side` of the item at
 * `targetIndex`, both counted in the list it was taken from (`arrayMove` semantics).
 */
export function landingIndex(fromIndex: number, targetIndex: number, side: "before" | "after"): number {
  const raw = targetIndex + (side === "after" ? 1 : 0);

  return raw > fromIndex ? raw - 1 : raw;
}
