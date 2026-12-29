import type { ReactNode } from "react";

import type { ColumnDef } from "./types";

import { Drawer, MantineProvider, Menu, Modal, Popover } from "@mantine/core";
import { fireEvent, render, waitFor } from "@testing-library/react";
import { StrictMode, useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DataTableColumnsPanel } from "./columns-panel";
import { DataTable } from "./data-table";
import { useDataTable } from "./use-data-table";

interface Item {
  id: string;
  name: string;
  stock: number;
}

const items: Item[] = [
  {
    id: "1",
    name: "Wireless Mouse",
    stock: 10
  },
  {
    id: "2",
    name: "Projector",
    stock: 20
  },
  {
    id: "3",
    name: "Webcam",
    stock: 30
  }
];

const columns: Array<ColumnDef<Item, any>> = [
  { accessorKey: "name", header: "Name" },
  { accessorKey: "stock", header: "Stock" },
  {
    id: "note",
    header: "Note",
    cell: () => null
  }
];

const getRowId = (item: Item) => item.id;

function Table() {
  return (
    <DataTable
      enableColumnOrdering
      enableColumnResizing
      enableRowOrdering
      columns={columns}
      data={items}
      getRowId={getRowId}
      onRowReorder={() => undefined}
    />
  );
}

function Panel() {
  const table = useDataTable({
    data: items,
    columns,
    getRowId,
    enableColumnOrdering: true
  });

  return <DataTableColumnsPanel table={table} />;
}

const pointer = {
  isPrimary: true,
  pointerId: 1,
  pointerType: "mouse"
};

/**
 * A mouse press on `control` carried past the drag threshold. The press focuses the control first,
 * as a browser does a button pressed, so an Escape the keyboard sends during the drag is aimed at it.
 */
function pressAndMove(control: HTMLElement): void {
  control.focus();
  fireEvent.pointerDown(control, {
    ...pointer,
    button: 0,
    clientX: 10,
    clientY: 10
  });
  fireEvent.pointerMove(document, {
    ...pointer,
    clientX: 60,
    clientY: 30
  });
}

function release(): void {
  fireEvent.pointerUp(document, {
    ...pointer,
    clientX: 60,
    clientY: 30
  });
}

const rowHandle = () => document.querySelector<HTMLElement>(".ledger-row-drag-cell button")!;
const headerLabel = () => document.querySelector<HTMLElement>("[data-ledger-column-id=\"name\"] button")!;
const columnEdge = () => document.querySelector<HTMLElement>("[data-ledger-column-id=\"name\"] [data-ledger-resizer]")!;
const resizeGuide = () => document.querySelector<HTMLElement>(".ledger-resize-guide")!;
const panelGrip = () => document.querySelectorAll<HTMLElement>(".ledger-columns-panel-handle")[1]!;
const dragging = () => document.body.dataset.ledgerDragging !== undefined;

/**
 * One drag ledger has: what it is drawn in, how it begins, and how it ends once nothing is pressed.
 */
interface Drag {
  subject: () => ReactNode;
  lift: () => Promise<void>;
  /**
   * What the drag's press leaves holding the focus, and so what the keyboard's Escape is aimed at.
   */
  target: () => HTMLElement;
  givenUp: () => boolean;
  finish: () => void;
}

const drags: Array<[string, Drag]> = [
  [
    "a row lifted by the keys",
    {
      subject: () => <Table />,
      lift: async () => {
        rowHandle().focus();
        fireEvent.keyDown(rowHandle(), { key: " " });
        await waitFor(() => expect(rowHandle().getAttribute("aria-pressed")).toBe("true"));
      },
      target: rowHandle,
      givenUp: () => !rowHandle().hasAttribute("aria-pressed"),
      finish: () => undefined
    }
  ],
  [
    "a row dragged by a pointer",
    {
      subject: () => <Table />,
      lift: async () => {
        pressAndMove(rowHandle());
        await waitFor(() => expect(dragging()).toBe(true));
      },
      target: rowHandle,
      givenUp: () => !dragging(),
      finish: release
    }
  ],
  [
    "a column dragged by its header",
    {
      subject: () => <Table />,
      lift: async () => {
        pressAndMove(headerLabel());
        await waitFor(() => expect(dragging()).toBe(true));
      },
      target: headerLabel,
      givenUp: () => !dragging(),
      finish: release
    }
  ],
  [
    "a column's edge dragged to another width",
    {
      subject: () => <Table />,
      lift: async () => {
        // The handle takes no focus, so whatever held it goes on to.
        headerLabel().focus();
        pressAndMove(columnEdge());
        await waitFor(() => expect(resizeGuide().hidden).toBe(false));
      },
      target: headerLabel,
      givenUp: () => resizeGuide().hasAttribute("hidden"),
      finish: release
    }
  ],
  [
    "a column lifted by the keys in the columns panel",
    {
      subject: () => <Panel />,
      lift: async () => {
        panelGrip().focus();
        fireEvent.keyDown(panelGrip(), { key: " ", code: "Space" });
        await waitFor(() => expect(panelGrip().getAttribute("aria-pressed")).toBe("true"));
      },
      target: panelGrip,
      givenUp: () => !dragging(),
      finish: () => undefined
    }
  ],
  [
    "a column dragged by a pointer in the columns panel",
    {
      subject: () => <Panel />,
      lift: async () => {
        pressAndMove(panelGrip());
        await waitFor(() => expect(panelGrip().getAttribute("aria-pressed")).toBe("true"));
      },
      target: panelGrip,
      givenUp: () => !dragging(),
      finish: release
    }
  ]
];

/**
 * A host listening on the document for every key, told of each Escape it hears.
 */
function DocumentListener({
  capture,
  onEscape,
  children
}: { capture: boolean; onEscape: () => void; children: ReactNode }) {
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onEscape();
      }
    };

    document.addEventListener("keydown", listener, { capture });

    return () => document.removeEventListener("keydown", listener, { capture });
  }, [capture, onEscape]);

  return children;
}

/**
 * What a drag stands in, and how it is told an Escape reached it: closing, or hearing the key.
 */
interface Host {
  render: (children: ReactNode, onEscape: () => void) => ReactNode;
  /**
   * Waits until the host stands as it opened: one that takes the focus does so after its first
   * render, and a drag begun before then would lose its focus to it.
   */
  settle: () => Promise<void>;
}

async function focusTaken(): Promise<void> {
  await waitFor(() => expect(document.activeElement).not.toBe(document.body));
}

/**
 * A host that takes no focus stands as it rendered.
 */
const asRendered = () => Promise.resolve();

const hosts: Array<[string, Host]> = [
  [
    "a Popover",
    {
      render: (children, onEscape) => (
        <Popover defaultOpened onClose={onEscape}>
          <Popover.Target><button type="button">Host</button></Popover.Target>
          <Popover.Dropdown>{children}</Popover.Dropdown>
        </Popover>
      ),
      settle: asRendered
    }
  ],
  [
    "a Menu",
    {
      render: (children, onEscape) => (
        <Menu defaultOpened onClose={onEscape}>
          <Menu.Target><button type="button">Host</button></Menu.Target>
          <Menu.Dropdown>{children}</Menu.Dropdown>
        </Menu>
      ),
      settle: asRendered
    }
  ],
  [
    "a Modal",
    {
      render: (children, onEscape) => <Modal opened title="Host" onClose={onEscape}>{children}</Modal>,
      settle: focusTaken
    }
  ],
  [
    "a Drawer",
    {
      render: (children, onEscape) => <Drawer opened title="Host" onClose={onEscape}>{children}</Drawer>,
      settle: focusTaken
    }
  ],
  [
    "a keydown listener on the document",
    {
      render: (children, onEscape) => <DocumentListener capture={false} onEscape={onEscape}>{children}</DocumentListener>,
      settle: asRendered
    }
  ],
  [
    "a keydown listener capturing on the document",
    {
      render: (children, onEscape) => <DocumentListener capture onEscape={onEscape}>{children}</DocumentListener>,
      settle: asRendered
    }
  ]
];

/**
 * Each control whose pointer drag dnd-kit's sensor begins (`drag-preset.ts`), and what it is drawn
 * in. A header's drag is ledger's own (`use-column-reorder.ts`) and captures no pointer.
 */
const pointerPresses: Array<[string, () => ReactNode, () => HTMLElement]> = [
  ["a row's handle", () => <Table />, rowHandle],
  ["a column's grip in the columns panel", () => <Panel />, panelGrip]
];

const cases = drags.flatMap(([dragName, drag]) => hosts.map(([hostName, host]) => [dragName, hostName, drag, host] as const));

describe("the Escape that gives a drag up", () => {
  // jsdom lays nothing out: the header drag hit-tests nothing.
  beforeEach(() => {
    document.elementFromPoint = () => null;
  });

  afterEach(() => {
    Reflect.deleteProperty(document, "elementFromPoint");
  });

  it.each(cases)("gives %s up and nothing else, in %s", async (_drag, _host, drag, host) => {
    const onEscape = vi.fn();
    render(
      <StrictMode>
        <MantineProvider>{host.render(drag.subject(), onEscape)}</MantineProvider>
      </StrictMode>
    );

    await host.settle();
    await drag.lift();
    fireEvent.keyDown(drag.target(), { key: "Escape", code: "Escape" });

    expect(drag.givenUp()).toBe(true);
    expect(onEscape).not.toHaveBeenCalled();

    drag.finish();
    fireEvent.keyDown(drag.target(), { key: "Escape", code: "Escape" });
    expect(onEscape).toHaveBeenCalledTimes(1);
  });
});

describe("a pointer drag whose start fails", () => {
  beforeEach(() => {
    document.elementFromPoint = () => null;
  });

  afterEach(() => {
    Reflect.deleteProperty(document, "elementFromPoint");
    vi.restoreAllMocks();
  });

  it.each(pointerPresses)("leaves Escape to the page, pressed on %s", (_control, subject, control) => {
    const onEscape = vi.fn();
    render(
      <StrictMode>
        <MantineProvider>
          <DocumentListener capture={false} onEscape={onEscape}>{subject()}</DocumentListener>
        </MantineProvider>
      </StrictMode>
    );
    // A pointer the browser no longer tracks — lifted, or taken by the page — is not captured.
    vi.spyOn(Element.prototype, "setPointerCapture").mockImplementationOnce(() => {
      throw new DOMException("No active pointer with the given id is found.", "NotFoundError");
    });

    pressAndMove(control());
    fireEvent.keyDown(control(), { key: "Escape", code: "Escape" });

    expect(onEscape).toHaveBeenCalledTimes(1);
    expect(document.body.dataset.mantineStopPropagation).toBeUndefined();
    release();
  });
});
