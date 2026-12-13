/**
 * The Escape that gives a ledger drag up (docs/accessibility.md#keyboard), kept from everything else
 * the page has listening for it.
 *
 * Whatever a drag listens with — dnd-kit's sensors on the document or the press's target, a row
 * handle's own React handler — hears the key after the page's earlier listeners: a host's on the
 * document, and React's capture phase, where a Mantine `Popover` or `Menu` closes on any Escape inside
 * its dropdown. So a drag takes the key first, on the window as it is captured, gives itself up
 * there, and stops it. The one kind that still hears it sooner is a listener of the same phase on the
 * window added before the drag began, which is how a Mantine `Modal` or `Drawer` listens; those let
 * an Escape go by when its target bears Mantine's own `data-mantine-stop-propagation`, so the element
 * the key is aimed at — whatever holds the focus, else the body — bears it while a drag runs.
 */

const KEEPS_ESCAPE = "data-mantine-stop-propagation";

/**
 * Bears Mantine's mark on what holds the focus, following the focus while the drag runs, and takes
 * it away from what it marked alone: an element that bore the mark already keeps it.
 */
function markFocusTarget(): () => void {
  const marked = new Set<Element>();
  let focused: Element | null = null;

  const mark = (element: Element) => {
    if (element.getAttribute(KEEPS_ESCAPE) === "true") {
      return;
    }

    element.setAttribute(KEEPS_ESCAPE, "true");
    marked.add(element);
  };

  const unmark = (element: Element | null) => {
    if (element !== null && marked.delete(element)) {
      element.removeAttribute(KEEPS_ESCAPE);
    }
  };

  const follow = (event: FocusEvent) => {
    if (!(event.target instanceof Element) || event.target === document.body) {
      return;
    }

    unmark(focused);
    focused = event.target;
    mark(focused);
  };

  // The body is the key's target whenever nothing holds the focus, a focus that leaves included.
  mark(document.body);

  if (document.activeElement !== null && document.activeElement !== document.body) {
    focused = document.activeElement;
    mark(focused);
  }

  document.addEventListener("focusin", follow, { capture: true });

  return () => {
    document.removeEventListener("focusin", follow, { capture: true });

    for (const element of marked) {
      element.removeAttribute(KEEPS_ESCAPE);
    }

    marked.clear();
  };
}

/**
 * Keeps Escape for a drag until the returned release: the first Escape pressed is the drag's alone,
 * which `giveUp` is told of. A key composing text in an input method is the method's own.
 */
export function keepEscapeForDrag(giveUp: (escape: KeyboardEvent) => void): () => void {
  const unmarkFocusTarget = markFocusTarget();

  const take = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.isComposing) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    giveUp(event);
  };

  addEventListener("keydown", take, { capture: true });

  return () => {
    removeEventListener("keydown", take, { capture: true });
    unmarkFocusTarget();
  };
}
