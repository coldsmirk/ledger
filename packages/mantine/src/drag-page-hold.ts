/**
 * The page held still while a ledger drag runs (docs/styling.md): the grabbing cursor, no text
 * selected, and no `<style>` coming or going.
 */

function clearSelection(): void {
  document.getSelection()?.removeAllRanges();
}

/**
 * Holds the page while a drag runs: `body[data-ledger-dragging]` keeps the grabbing cursor and
 * leaves text unselectable (`styles.css`), and any selection the press began is cleared. The
 * returned release ends the hold.
 */
export function holdPageForDrag(): () => void {
  document.body.dataset.ledgerDragging = "";
  clearSelection();
  document.addEventListener("selectionchange", clearSelection, { capture: true });

  return () => {
    document.removeEventListener("selectionchange", clearSelection, { capture: true });
    delete document.body.dataset.ledgerDragging;
  };
}
