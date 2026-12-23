/**
 * What measured widths rest on (docs/sizing.md#measured-widths): the view they were taken in, which its
 * reader goes on with or leaves, and the content they were read from, which can be read again or not.
 */

/**
 * The rows of the view `seen` once `drawn` are shown, or `undefined` where these are another view. `seen`
 * are the rows shown since the widths were last taken anew: while most of these are still there, in
 * whatever order and among whichever others, their reader is reading on; once half or more are gone,
 * however many steps it took, what is shown is another view. Rows are told apart by their ids, as React
 * tells elements by their keys. A table left with no rows waits for some: rows on their way say nothing of
 * what they will hold, and the next ones are compared with those there were.
 */
export function viewGoneOn(seen: ReadonlySet<string>, drawn: readonly string[]): ReadonlySet<string> | undefined {
  if (drawn.length === 0) {
    return seen;
  }

  const left = drawn.filter(id => seen.has(id)).length;

  return left * 2 > seen.size ? new Set([...seen, ...drawn]) : undefined;
}

/**
 * What a body draws: the data of each row by its id. Neither tells the content alone — a row keeps its id
 * as its data is replaced, and a group's row stands for the data of its first member.
 */
export type DrawnContent = ReadonlyMap<string, unknown>;

/**
 * The content to read once `drawn` is, for widths that were read from `read`: all of `drawn` while it
 * still holds everything read, or `undefined` where some of that is gone, scrolled out of a window or
 * replaced by other data, so that no reading of what is drawn makes up for it.
 */
export function contentAtHand(read: DrawnContent | undefined, drawn: DrawnContent): DrawnContent | undefined {
  return read !== undefined && [...read].every(([id, data]) => drawn.has(id) && drawn.get(id) === data) ? drawn : undefined;
}
