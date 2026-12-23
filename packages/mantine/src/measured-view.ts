/**
 * The view that measured widths rest on (docs/sizing.md#measured-widths): the rows shown since they were
 * last taken anew. While most of these are still drawn, in whatever order and among whichever others,
 * their reader is reading on; once half or more are gone, however many steps it took, what is drawn is
 * another view. Rows are told apart by their ids, as React tells elements by their keys.
 */

/**
 * The rows of the view `seen` once `drawn` are shown, or `undefined` where these are another view. A
 * table left with no rows waits for some: rows on their way say nothing of what they will hold, and the
 * next ones are compared with those there were.
 */
export function viewGoneOn(seen: ReadonlySet<string>, drawn: readonly string[]): ReadonlySet<string> | undefined {
  if (drawn.length === 0) {
    return seen;
  }

  const left = drawn.filter(id => seen.has(id)).length;

  return left * 2 > seen.size ? new Set([...seen, ...drawn]) : undefined;
}
