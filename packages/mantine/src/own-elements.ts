/**
 * A table's own elements, told from those of a table drawn inside it, in a detail panel or a cell: the two
 * wear the same classes, and their rows and columns may go by the same ids.
 */
const TABLE = ".ledger-main";

/**
 * The table `element` is a part of: the nearest around it.
 */
export function tableOf(element: Element): Element | null {
  return element.closest(TABLE);
}

/**
 * The elements `selector` finds in `region`, a part of a table, that are that table's own.
 */
export function ownElements<Found extends HTMLElement>(region: HTMLElement, selector: string): Found[] {
  const table = tableOf(region);

  return [...region.querySelectorAll<Found>(selector)].filter(element => tableOf(element) === table);
}
