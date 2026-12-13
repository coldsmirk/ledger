import type { ReactNode } from "react";

import type { DataTableLabels } from "./labels";
import type { ColumnDef, UseDataTableOptions } from "./types";

import { MantineProvider, Modal } from "@mantine/core";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { StrictMode } from "react";
import { describe, expect, it, vi } from "vitest";

import { SELECTION_COLUMN_ID } from "./build-columns";
import { DataTableColumnsPanel } from "./columns-panel";
import { zhCN } from "./locales";
import { useDataTable } from "./use-data-table";

interface Person {
  id: string;
  name: string;
  email: string;
  age: number;
}

const people: Person[] = [
  {
    id: "1",
    name: "Carol",
    email: "carol@x.dev",
    age: 30
  },
  {
    id: "2",
    name: "Alice",
    email: "alice@x.dev",
    age: 25
  }
];

const columns: Array<ColumnDef<Person, any>> = [
  {
    accessorKey: "name",
    header: "Name",
    size: 130
  },
  { accessorKey: "email", header: "Email" },
  { accessorKey: "age", header: "Age" }
];

function wrapper({ children }: { children: ReactNode }) {
  return (
    <StrictMode>
      <MantineProvider>{children}</MantineProvider>
    </StrictMode>
  );
}

/**
 * The panel with no trigger — its primary shape, and the reason a test never has to open a
 * popover first.
 */
function Panel({
  panelLabels,
  ...options
}: Partial<UseDataTableOptions<Person>> & { panelLabels?: Partial<DataTableLabels> }) {
  const table = useDataTable({
    data: people,
    columns,
    getRowId: person => person.id,
    ...options
  } as UseDataTableOptions<Person>);

  return <DataTableColumnsPanel labels={panelLabels} table={table} />;
}

const rows = () => [...document.querySelectorAll<HTMLElement>(".ledger-columns-panel-item")];

/**
 * The column name a row shows — read from the checkbox label, not the row's `textContent`: the
 * pin segments carry visually hidden accessible names that would leak into the latter.
 */
const titleOf = (row: HTMLElement) => row.querySelector(".ledger-columns-panel-label")?.textContent;

const titles = () => rows().map(row => titleOf(row));

const rowFor = (title: string) => rows().find(row => titleOf(row)?.includes(title))!;

const visibilityBox = (title: string) => within(rowFor(title)).getByRole<HTMLInputElement>("checkbox");

const widthInput = (title: string) => within(rowFor(title)).getByLabelText<HTMLInputElement>("Width");

const grip = (title: string, name = "Drag to reorder column") => within(rowFor(title)).getByLabelText(name);

const status = () => document.querySelector(".ledger-columns-panel [role=\"status\"]")?.textContent;

/**
 * A mouse press on `handle` carried past the drag threshold, and its release.
 */
function pressAndMove(handle: HTMLElement): void {
  fireEvent.pointerDown(handle, {
    button: 0,
    clientX: 10,
    clientY: 10,
    isPrimary: true,
    pointerId: 1,
    pointerType: "mouse"
  });
  fireEvent.pointerMove(document, {
    clientX: 10,
    clientY: 30,
    isPrimary: true,
    pointerId: 1,
    pointerType: "mouse"
  });
}

/**
 * Lifts the grip of `title` by the keyboard, as a person tabbing to it would.
 */
async function liftByKeyboard(title: string): Promise<HTMLElement> {
  const handle = grip(title);
  handle.focus();
  fireEvent.keyDown(handle, { key: " ", code: "Space" });
  await waitFor(() => expect(handle.getAttribute("aria-pressed")).toBe("true"));

  return handle;
}

const FRAME_MS = 16;

/**
 * Advances the fake clock by `ms` a frame at a time, each inside `act`: a render a timer schedules
 * happens before the next frame, as in a browser, so a transition that mounts on the frame after
 * a delay has mounted. One `act` around the whole advance would flush that render only as it ends.
 */
function advanceByFrames(ms: number): void {
  for (let passed = 0; passed < ms; passed += FRAME_MS) {
    act(() => vi.advanceTimersByTime(FRAME_MS));
  }
}

/**
 * Past a Mantine tooltip's 500 ms `openDelay` and its transition's entry, on the fake clock: a
 * tooltip that would open is in the DOM by then.
 */
function passTooltipOpening(): void {
  advanceByFrames(700);
}

/**
 * Past the popover's 150 ms closing transition, on the fake clock: a popover that closed is gone
 * from the DOM by then.
 */
function passPopoverClosing(): void {
  advanceByFrames(400);
}

function release(): void {
  fireEvent.pointerUp(document, {
    clientX: 10,
    clientY: 30,
    isPrimary: true,
    pointerId: 1,
    pointerType: "mouse"
  });
}

describe("DataTable.ColumnsPanel", () => {
  it("renders bare, keeps hidden columns listed, and never lists ledger's injected columns", () => {
    render(<Panel enableRowSelection defaultColumnVisibility={{ email: false }} />, { wrapper });

    expect(titles()).toEqual(["Name", "Email", "Age"]);
    expect(document.body.innerHTML).not.toContain(SELECTION_COLUMN_ID);

    // The trap door this panel exists to close: a hidden column stays listed, so it can come
    // back without a page refresh. `data-hidden` is the stylesheet's hook for dimming the name.
    expect(visibilityBox("Email").checked).toBe(false);
    expect(rowFor("Email").dataset.hidden).toBe("true");
    fireEvent.click(visibilityBox("Email"));
    expect(visibilityBox("Email").checked).toBe(true);
    expect(rowFor("Email").dataset.hidden).toBeUndefined();
  });

  it("names a row from meta.label ahead of the header, and the id only as a last resort", () => {
    const labelled: Array<ColumnDef<Person, any>> = [
      {
        accessorKey: "name",
        header: "Name",
        meta: { label: "Full name" }
      },
      // A render-function header has no text to fall back on — meta.label is the fix; without
      // either, the raw column id leaks into the panel.
      {
        id: "email",
        accessorKey: "email",
        header: () => <span>Email</span>,
        meta: { label: "Email address" }
      },
      {
        id: "age",
        accessorKey: "age",
        header: () => <span>Age</span>
      }
    ];

    render(<Panel columns={labelled} />, { wrapper });

    expect(titles()).toEqual(["Full name", "Email address", "age"]);
  });

  it("disables the checkbox of a column that declares it cannot hide", () => {
    const fixed: Array<ColumnDef<Person, any>> = [
      {
        accessorKey: "name",
        header: "Name",
        enableHiding: false
      },
      { accessorKey: "age", header: "Age" }
    ];

    render(<Panel columns={fixed} />, { wrapper });

    expect(visibilityBox("Name").disabled).toBe(true);
    expect(visibilityBox("Age").disabled).toBe(false);
  });

  it("moves a column through the three pin states", () => {
    const onColumnPinningChange = vi.fn();

    render(<Panel onColumnPinningChange={onColumnPinningChange} />, { wrapper });

    fireEvent.click(within(rowFor("Name")).getByLabelText("Pin to start"));
    expect(onColumnPinningChange).toHaveBeenLastCalledWith({ start: ["name"], end: [] });

    fireEvent.click(within(rowFor("Name")).getByLabelText("Pin to end"));
    expect(onColumnPinningChange).toHaveBeenLastCalledWith({ start: [], end: ["name"] });

    fireEvent.click(within(rowFor("Name")).getByLabelText("Unpin"));
    expect(onColumnPinningChange).toHaveBeenLastCalledWith({ start: [], end: [] });
  });

  it("never leaks ledger's injected column ids into the pinning slice", () => {
    const onColumnPinningChange = vi.fn();

    render(<Panel enableRowSelection onColumnPinningChange={onColumnPinningChange} />, { wrapper });

    fireEvent.click(within(rowFor("Age")).getByLabelText("Pin to end"));

    // `getState().columnPinning` carries the merged `ledger:select`, so any write derived from it
    // would echo that id back to the consumer and into persisted layout.
    expect(onColumnPinningChange).toHaveBeenLastCalledWith({ start: [], end: ["age"] });
  });

  it("lists the pinned zones ahead of the centre, in the table's display order", () => {
    render(<Panel defaultColumnPinning={{ start: ["age"], end: ["name"] }} />, { wrapper });

    expect(titles()).toEqual(["Age", "Email", "Name"]);
  });

  it("captions the pinned zones, and shows no captions while nothing is pinned", () => {
    const flat = render(<Panel />, { wrapper });

    expect(screen.queryByText("Pinned start")).toBeNull();
    expect(screen.queryByText("Pinned end")).toBeNull();

    flat.unmount();
    render(<Panel defaultColumnPinning={{ start: ["age"], end: ["name"] }} />, { wrapper });

    expect(screen.getByText("Pinned start")).toBeTruthy();
    expect(screen.getByText("Pinned end")).toBeTruthy();
  });

  it("fixes a width and clears it back to auto", () => {
    const onColumnSizingChange = vi.fn();

    render(<Panel enableColumnResizing onColumnSizingChange={onColumnSizingChange} />, { wrapper });

    expect(widthInput("Name").value).toBe("");

    fireEvent.change(widthInput("Name"), { target: { value: "160" } });
    expect(onColumnSizingChange).toHaveBeenLastCalledWith({ name: 160 });

    // The override also survives at rest, as the row's dimmed width mark.
    expect(within(rowFor("Name")).getByText("160px")).toBeTruthy();

    // Cleared means "no override", not zero: the entry is dropped entirely, so the width engine
    // reads the column as unsized again (docs/sizing.md) — and the mark goes with it.
    fireEvent.change(widthInput("Name"), { target: { value: "" } });
    expect(onColumnSizingChange).toHaveBeenLastCalledWith({});
    expect(within(rowFor("Name")).queryByText("160px")).toBeNull();
  });

  it("shows what an unset width actually falls back to, never a blanket Auto", () => {
    render(<Panel enableColumnResizing />, { wrapper });

    // `name` declares `size: 130`, so clearing its override returns it to 130 — not to grow.
    // The placeholder has to say so, or the field lies about a fixed column.
    expect(widthInput("Name").placeholder).toBe("130");
    expect(widthInput("Email").placeholder).toBe("Auto");
  });

  it("offers width and grouping only while the table enables them", () => {
    const { rerender } = render(<Panel />, { wrapper });

    expect(within(rowFor("Name")).queryByLabelText("Width")).toBeNull();
    expect(within(rowFor("Name")).queryByLabelText("Group by this column")).toBeNull();
    expect(document.querySelectorAll(".ledger-columns-panel-handle")).toHaveLength(0);

    rerender(<Panel enableColumnOrdering enableColumnResizing enableGrouping />);

    expect(within(rowFor("Name")).getByLabelText("Width")).toBeTruthy();
    expect(within(rowFor("Name")).getByLabelText("Group by this column")).toBeTruthy();
    expect(document.querySelectorAll(".ledger-columns-panel-handle")).toHaveLength(3);
  });

  it("groups and ungroups through the panel, the only built-in trigger there is", () => {
    const onGroupingChange = vi.fn();

    render(<Panel enableGrouping onGroupingChange={onGroupingChange} />, { wrapper });

    fireEvent.click(within(rowFor("Name")).getByLabelText("Group by this column"));
    expect(onGroupingChange).toHaveBeenLastCalledWith(["name"]);

    fireEvent.click(within(rowFor("Name")).getByLabelText("Ungroup"));
    expect(onGroupingChange).toHaveBeenLastCalledWith([]);
  });

  it("resets to the layout the application declared, not to an empty one", () => {
    const onColumnPinningChange = vi.fn();

    render(
      <Panel defaultColumnPinning={{ start: ["name"], end: [] }} onColumnPinningChange={onColumnPinningChange} />,
      { wrapper }
    );

    fireEvent.click(within(rowFor("Name")).getByLabelText("Unpin"));
    expect(onColumnPinningChange).toHaveBeenLastCalledWith({ start: [], end: [] });

    fireEvent.click(screen.getByRole("button", { name: "Reset" }));

    // Every TanStack resetColumnX() restores `table.initialState`, which useDataTable seeds from
    // the defaultX options — without that seeding the reset would land on an empty slice.
    expect(onColumnPinningChange).toHaveBeenLastCalledWith({ start: ["name"], end: [] });
  });

  it("opens from whatever trigger it is handed, and assumes nothing about it", async () => {
    render(<PanelWithTrigger />, { wrapper });

    expect(rows()).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "Columns" }));

    await waitFor(() => expect(titles()).toEqual(["Name", "Email", "Age"]));
  });

  it("omits drag handles for enableOrdering: false columns and hides meta.columnsPanel: false columns", () => {
    const columnsWithFixed: Array<ColumnDef<Person, any>> = [
      {
        accessorKey: "name",
        header: "Name",
        enableOrdering: false
      },
      { accessorKey: "email", header: "Email" },
      { accessorKey: "age", header: "Age" },
      {
        id: "actions",
        header: () => null,
        enableHiding: false,
        enableOrdering: false,
        meta: { label: "Actions", columnsPanel: false },
        cell: () => null
      }
    ];

    render(<Panel enableColumnOrdering columns={columnsWithFixed} />, { wrapper });

    expect(titles()).toEqual(["Name", "Email", "Age"]);
    expect(within(rowFor("Name")).queryByLabelText("Drag to reorder column")).toBeNull();
    expect(within(rowFor("Email")).getByLabelText("Drag to reorder column")).toBeTruthy();
    expect(within(rowFor("Age")).getByLabelText("Drag to reorder column")).toBeTruthy();
    expect(document.querySelectorAll(".ledger-columns-panel-handle")).toHaveLength(2);
  });

  it("names a grip that can be dragged for assistive technology, with no tooltip to stand under the pointer", () => {
    render(<Panel enableColumnOrdering />, { wrapper });

    const handle = grip("Name");
    const instructions = document.querySelector(`#${CSS.escape(handle.getAttribute("aria-describedby") ?? "")}`);

    expect(handle.getAttribute("aria-roledescription")).toBe("draggable");
    expect(instructions?.textContent).toContain("Press Space or Enter to lift");
    expect(handle.hasAttribute("title")).toBe(false);

    vi.useFakeTimers();

    try {
      fireEvent.mouseEnter(handle);
      fireEvent.focus(handle);
      passTooltipOpening();

      // Under jsdom a tooltip carries an inline `display: none`: only a query that counts hidden
      // elements would find one.
      expect(screen.queryByRole("tooltip", { hidden: true })).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("holds a lone column's grip without letting it drag", () => {
    render(<Panel enableColumnOrdering defaultColumnPinning={{ start: ["name"], end: [] }} />, { wrapper });

    expect(grip("Name").getAttribute("aria-disabled")).toBe("true");
    expect((grip("Name") as HTMLButtonElement).disabled).toBe(false);
    expect(grip("Name").hasAttribute("aria-describedby")).toBe(false);
  });

  it.each([
    {
      locale: "en",
      labels: undefined,
      gripName: "Drag to reorder column",
      title: "Full name",
      lifted: "Full name lifted, position 1 of 3",
      dropped: "Full name dropped at position 1 of 3"
    },
    {
      locale: "zh-CN",
      labels: zhCN,
      gripName: zhCN.reorderColumn,
      title: "姓名",
      lifted: "已拿起“姓名”，位于第 1 位，共 3 项",
      dropped: "已放下“姓名”，现位于第 1 位，共 3 项"
    }
  ])("says a drag in $locale, naming the column by its header", async ({
    labels,
    gripName,
    title,
    lifted,
    dropped
  }) => {
    const named: Array<ColumnDef<Person, any>> = [
      {
        id: "col_full_name",
        accessorKey: "name",
        header: () => <span>{title}</span>,
        meta: { label: title }
      },
      { accessorKey: "email", header: "Email" },
      { accessorKey: "age", header: "Age" }
    ];
    render(<Panel enableColumnOrdering columns={named} panelLabels={labels} />, { wrapper });

    pressAndMove(grip(title, gripName));
    await waitFor(() => expect(status()).toBe(lifted));

    release();
    await waitFor(() => expect(status()).toBe(dropped));
  });

  it("says a drag given up on Escape put the column back at its place", async () => {
    render(<Panel enableColumnOrdering />, { wrapper });

    pressAndMove(grip("Email"));
    await waitFor(() => expect(document.body.dataset.ledgerDragging).toBe(""));
    fireEvent.keyDown(document.body, { key: "Escape" });

    await waitFor(() => expect(status()).toBe("Reorder canceled, Email returned to position 2"));
  });

  it("drops a keyboard drag on Tab, as Space and Enter do", async () => {
    render(<Panel enableColumnOrdering />, { wrapper });

    const handle = await liftByKeyboard("Name");
    fireEvent.keyDown(handle, { key: "ArrowDown", code: "ArrowDown" });
    fireEvent.keyDown(handle, { key: "Tab", code: "Tab" });

    await waitFor(() => expect(status()).toMatch(/^Name dropped at position/u));
    expect(document.body.dataset.ledgerDragging).toBeUndefined();
  });

  it("lets the page go when it unmounts mid-drag", async () => {
    const { unmount } = render(<Panel enableColumnOrdering />, { wrapper });

    pressAndMove(grip("Name"));
    await waitFor(() => expect(document.body.dataset.ledgerDragging).toBe(""));
    unmount();

    expect(document.body.dataset.ledgerDragging).toBeUndefined();
  });

  it("holds the page through a second drag as it did the first", async () => {
    render(<Panel enableColumnOrdering />, { wrapper });

    for (const title of ["Name", "Email"]) {
      pressAndMove(grip(title));
      await waitFor(() => expect(status()).toBe(`${title} lifted, position ${title === "Name" ? 1 : 2} of 3`));
      expect(document.body.dataset.ledgerDragging).toBe("");

      release();
      await waitFor(() => expect(document.body.dataset.ledgerDragging).toBeUndefined());
    }
  });

  it("holds the page while a drag runs, and adds no cursor or selection sheet", async () => {
    render(<Panel enableColumnOrdering />, { wrapper });
    const existing = new Set(document.head.querySelectorAll("style"));

    pressAndMove(grip("Name"));
    await waitFor(() => expect(document.body.dataset.ledgerDragging).toBe(""));

    const added = [...document.head.querySelectorAll("style")].filter(style => !existing.has(style));

    expect(added.map(style => style.textContent).join("")).not.toMatch(/cursor|user-select/u);

    release();
    await waitFor(() => expect(document.body.dataset.ledgerDragging).toBeUndefined());
  });

  it("stamps Mantine's style nonce on the one sheet Feedback adds for a drag", async () => {
    const nonce = "ledger-columns-panel-nonce";
    render(
      <StrictMode>
        <MantineProvider getStyleNonce={() => nonce}>
          <Panel enableColumnOrdering />
        </MantineProvider>
      </StrictMode>
    );
    const existing = new Set(document.head.querySelectorAll("style"));

    pressAndMove(grip("Name"));

    const added = [...document.head.querySelectorAll("style")].filter(style => !existing.has(style));

    expect(added).toHaveLength(1);
    expect(added[0]?.getAttribute("nonce")).toBe(nonce);

    release();
    await waitFor(() => expect(document.head.querySelectorAll("style")).toHaveLength(existing.size));
  });

  it("settles a drop with no motion where the reader asked for reduced motion", async () => {
    const durations: number[] = [];
    vi.spyOn(globalThis, "matchMedia").mockImplementation(query => {
      return {
        matches: query.includes("prefers-reduced-motion"),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(() => false)
      };
    });
    Element.prototype.animate = vi.fn((_keyframes, options) => {
      durations.push(typeof options === "number" ? options : Number(options?.duration));

      return {
        finished: Promise.resolve(),
        finish: vi.fn(),
        cancel: vi.fn()
      } as unknown as Animation;
    });

    try {
      render(<Panel enableColumnOrdering />, { wrapper });
      pressAndMove(grip("Name"));
      await waitFor(() => expect(document.body.dataset.ledgerDragging).toBe(""));
      // A drag that has moved since it lifted is one Feedback animates back into place.
      fireEvent.pointerMove(document, {
        clientX: 10,
        clientY: 50,
        isPrimary: true,
        pointerId: 1,
        pointerType: "mouse"
      });
      await new Promise<void>(resolve => {
        requestAnimationFrame(() => {
          resolve();
        });
      });
      release();

      await waitFor(() => expect(durations.length).toBeGreaterThan(0));
      expect(durations.every(duration => duration === 0)).toBe(true);
    } finally {
      Reflect.deleteProperty(Element.prototype, "animate");
      vi.restoreAllMocks();
    }
  });
});

describe("Escape giving a drag of the panel up", () => {
  it("leaves the panel's own popover open, and the next Escape closes it", async () => {
    render(<PanelWithTrigger enableColumnOrdering />, { wrapper });
    fireEvent.click(screen.getByRole("button", { name: "Columns" }));
    await waitFor(() => expect(rows()).toHaveLength(3));

    const handle = await liftByKeyboard("Email");
    vi.useFakeTimers();

    try {
      fireEvent.keyDown(handle, { key: "Escape", code: "Escape" });
      expect(status()).toBe("Reorder canceled, Email returned to position 2");
      passPopoverClosing();
    } finally {
      vi.useRealTimers();
    }

    // Still open past its closing: its rows stay once dnd-kit has put the lifted one back.
    await waitFor(() => expect(rows()).toHaveLength(3));

    fireEvent.keyDown(handle, { key: "Escape", code: "Escape" });
    await waitFor(() => expect(rows()).toHaveLength(0));
  });

  it("goes no further than the document once it gave a keyboard drag up", async () => {
    // In a browser the drag's end re-renders the popover between two listeners of one keypress,
    // so a popover that saw this Escape would close: what lies below the document never does.
    render(<Panel enableColumnOrdering />, { wrapper });
    const handle = await liftByKeyboard("Email");
    const below = vi.fn();
    document.body.addEventListener("keydown", below, { capture: true });

    try {
      fireEvent.keyDown(handle, { key: "Escape", code: "Escape" });
      await waitFor(() => expect(status()).toBe("Reorder canceled, Email returned to position 2"));
      expect(below).not.toHaveBeenCalled();

      fireEvent.keyDown(handle, { key: "Escape", code: "Escape" });
      expect(below).toHaveBeenCalledTimes(1);
    } finally {
      document.body.removeEventListener("keydown", below, { capture: true });
    }
  });

  it("leaves the panel's own popover open when it gives a pointer drag up", async () => {
    render(<PanelWithTrigger enableColumnOrdering />, { wrapper });
    fireEvent.click(screen.getByRole("button", { name: "Columns" }));
    await waitFor(() => expect(rows()).toHaveLength(3));

    const handle = grip("Email");
    handle.focus();
    pressAndMove(handle);
    await waitFor(() => expect(handle.getAttribute("aria-pressed")).toBe("true"));
    vi.useFakeTimers();

    try {
      fireEvent.keyDown(handle, { key: "Escape", code: "Escape" });
      expect(status()).toBe("Reorder canceled, Email returned to position 2");
      passPopoverClosing();
    } finally {
      vi.useRealTimers();
    }

    // Still open past its closing: its rows stay once dnd-kit has put the lifted one back.
    await waitFor(() => expect(rows()).toHaveLength(3));
    release();
  });

  it("leaves a modal the panel stands in open, and the next Escape closes it", async () => {
    const onClose = vi.fn();
    render(<PanelInModal onClose={onClose} />, { wrapper });

    const handle = await liftByKeyboard("Email");
    fireEvent.keyDown(handle, { key: "Escape", code: "Escape" });
    await waitFor(() => expect(document.body.dataset.ledgerDragging).toBeUndefined());

    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(handle, { key: "Escape", code: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

function PanelWithTrigger({ enableColumnOrdering }: { enableColumnOrdering?: boolean }) {
  const table = useDataTable({
    data: people,
    columns,
    getRowId: person => person.id,
    enableColumnOrdering
  });

  return (
    <DataTableColumnsPanel table={table}>
      <button type="button">Columns</button>
    </DataTableColumnsPanel>
  );
}

function PanelInModal({ onClose }: { onClose: () => void }) {
  const table = useDataTable({
    data: people,
    columns,
    getRowId: person => person.id,
    enableColumnOrdering: true
  });

  return (
    <Modal opened title="Columns" onClose={onClose}>
      <DataTableColumnsPanel table={table} />
    </Modal>
  );
}
