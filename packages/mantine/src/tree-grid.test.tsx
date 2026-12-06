import type { ReactNode } from "react";

import type { ColumnDef, DataTableTreeRowDrop } from "./types";

import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen } from "@testing-library/react";
import axe from "axe-core";
import { StrictMode } from "react";
import { describe, expect, it, vi } from "vitest";

import { DataTable } from "./data-table";
import { pointerTreeDropTarget } from "./tree-reorder";

interface Department {
  id: string;
  name: string;
  code: string;
  hasChildren?: boolean;
  loading?: boolean;
  placeholder?: string;
  children?: Department[];
}

const sampleTree: Department[] = [
  {
    id: "clinical",
    name: "Clinical",
    code: "01",
    hasChildren: true,
    children: [
      {
        id: "surgery",
        name: "Surgery",
        code: "01.01"
      },
      {
        id: "medicine",
        name: "Medicine",
        code: "01.02",
        hasChildren: true,
        children: [
          {
            id: "cardiology",
            name: "Cardiology",
            code: "01.02.01"
          }
        ]
      }
    ]
  },
  {
    id: "admin",
    name: "Administration",
    code: "02"
  }
];

const columns: Array<ColumnDef<Department, any>> = [
  { accessorKey: "name", header: "Name" },
  { accessorKey: "code", header: "Code" }
];

function wrapper({ children }: { children: ReactNode }) {
  return (
    <StrictMode>
      <MantineProvider>{children}</MantineProvider>
    </StrictMode>
  );
}

describe("treegrid semantics and inline expansion", () => {
  it("renders role=treegrid with gridcells, aria-level, aria-posinset, aria-setsize, and aria-expanded on branches only", async () => {
    const { container } = render(
      <DataTable
        aria-label="Departments"
        columns={columns}
        data={sampleTree}
        defaultExpanded={{ clinical: true }}
        expanderPlacement="inline"
        getRowCanExpand={row => Boolean(row.original.hasChildren)}
        getRowId={row => row.id}
        getSubRows={row => row.children}
      />,
      { wrapper }
    );

    const grid = screen.getByRole("treegrid", { name: "Departments" });
    expect(grid).toBeTruthy();

    // No separate expander column is injected when expanderPlacement="inline".
    expect(container.querySelector("th[data-ledger-column-id=\"ledger:expander\"]")).toBeNull();

    const clinical = container.querySelector("tr[data-row-id=\"clinical\"]")!;
    const surgery = container.querySelector("tr[data-row-id=\"surgery\"]")!;
    const medicine = container.querySelector("tr[data-row-id=\"medicine\"]")!;
    const admin = container.querySelector("tr[data-row-id=\"admin\"]")!;

    expect(clinical.getAttribute("aria-level")).toBe("1");
    expect(clinical.getAttribute("aria-posinset")).toBe("1");
    expect(clinical.getAttribute("aria-setsize")).toBe("2");
    expect(clinical.getAttribute("aria-expanded")).toBe("true");

    expect(surgery.getAttribute("aria-level")).toBe("2");
    expect(surgery.getAttribute("aria-posinset")).toBe("1");
    expect(surgery.getAttribute("aria-setsize")).toBe("2");
    expect(surgery.hasAttribute("aria-expanded")).toBe(false);
    expect(surgery.querySelector("[data-expander-spacer]")).toBeTruthy();

    expect(medicine.getAttribute("aria-level")).toBe("2");
    expect(medicine.getAttribute("aria-posinset")).toBe("2");
    expect(medicine.getAttribute("aria-setsize")).toBe("2");
    expect(medicine.getAttribute("aria-expanded")).toBe("false");

    expect(admin.getAttribute("aria-level")).toBe("1");
    expect(admin.getAttribute("aria-posinset")).toBe("2");
    expect(admin.getAttribute("aria-setsize")).toBe("2");
    expect(admin.hasAttribute("aria-expanded")).toBe(false);

    // Every body cell inside a treegrid carries role="gridcell".
    expect(container.querySelectorAll(":scope tbody td[role=\"gridcell\"]").length).toBeGreaterThan(0);
    expect(container.querySelectorAll(":scope tbody td[role=\"cell\"]")).toHaveLength(0);

    const results = await axe.run(container, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } });
    expect(results.violations).toEqual([]);
  });

  it("supports lazy branches, loading spinners without disabling focus, getRowTreeMeta, enableExpandAll=false, and renderFullWidthRow", () => {
    const onExpandedChange = vi.fn();
    const lazyData: Department[] = [
      {
        id: "root-a",
        name: "Root A",
        code: "A",
        hasChildren: true,
        loading: true,
        children: [
          {
            id: "root-a:more",
            name: "",
            code: "",
            placeholder: "Load more children"
          }
        ]
      },
      {
        id: "root-b",
        name: "Root B",
        code: "B",
        hasChildren: true
      }
    ];

    const { container } = render(
      <DataTable
        aria-label="Lazy tree"
        columns={columns}
        data={lazyData}
        defaultExpanded={{ "root-a": true }}
        enableExpandAll={false}
        getRowCanExpand={row => Boolean(row.original.hasChildren)}
        getRowId={row => row.id}
        getRowLoading={row => Boolean(row.original.loading)}
        getRowTreeMeta={row => row.id === "root-b" ? { posInSet: 2, setSize: 120 } : undefined}
        getSubRows={row => row.children}
        renderFullWidthRow={row => row.original.placeholder ? <span>{row.original.placeholder}</span> : null}
        onExpandedChange={onExpandedChange}
      />,
      { wrapper }
    );

    // Header expand-all button is omitted when enableExpandAll={false}.
    expect(container.querySelector(":scope th[data-ledger-column-id=\"ledger:expander\"] button")).toBeNull();

    // Loading row stays focusable with aria-busy and ignores toggle clicks.
    const rootA = container.querySelector("tr[data-row-id=\"root-a\"]")!;
    expect(rootA.getAttribute("aria-busy")).toBe("true");
    const loadingToggle = rootA.querySelector("button")!;
    expect(loadingToggle.disabled).toBe(false);
    expect(loadingToggle.getAttribute("aria-busy")).toBe("true");
    fireEvent.click(loadingToggle);
    expect(onExpandedChange).not.toHaveBeenCalled();

    // Unloaded lazy branch (`root-b`, no `children` yet) is still expandable via `getRowCanExpand`
    // and honors `getRowTreeMeta` overrides.
    const rootB = container.querySelector("tr[data-row-id=\"root-b\"]")!;
    expect(rootB.getAttribute("aria-expanded")).toBe("false");
    expect(rootB.getAttribute("aria-posinset")).toBe("2");
    expect(rootB.getAttribute("aria-setsize")).toBe("120");
    fireEvent.click(rootB.querySelector("button")!);
    expect(onExpandedChange).toHaveBeenCalledWith({ "root-a": true, "root-b": true });

    // Full-width placeholder row spans all columns and aligns past leading internal columns + depth.
    const moreRow = container.querySelector<HTMLElement>("tr[data-row-id=\"root-a:more\"]")!;
    expect(moreRow.dataset.fullWidthRow).toBe("true");
    expect(screen.getByText("Load more children")).toBeTruthy();
    expect(moreRow.querySelectorAll("td")).toHaveLength(1);
    expect(moreRow.querySelector("td")!.colSpan).toBe(3);
    const moreContent = moreRow.querySelector<HTMLElement>("[data-full-width-content]")!;
    expect(moreContent.style.paddingInlineStart).toBe("calc(var(--ledger-col-width-ledger_3a_expander, 0px) + 20px)");
  });

  it("indents inline-expander full-width placeholders deeper for deeper branches", () => {
    const deepLazyData: Department[] = [
      {
        id: "clinical",
        name: "Clinical",
        code: "01",
        hasChildren: true,
        children: [
          {
            id: "clinical:more",
            name: "",
            code: "",
            placeholder: "More clinical"
          },
          {
            id: "medicine",
            name: "Medicine",
            code: "01.02",
            hasChildren: true,
            children: [
              {
                id: "medicine:more",
                name: "",
                code: "",
                placeholder: "More medicine"
              }
            ]
          }
        ]
      }
    ];

    const { container } = render(
      <DataTable
        enableRowOrdering
        aria-label="Deep lazy tree"
        columns={columns}
        data={deepLazyData}
        defaultExpanded={{ clinical: true, medicine: true }}
        expanderPlacement="inline"
        getRowCanExpand={row => Boolean(row.original.hasChildren)}
        getRowId={row => row.id}
        getSubRows={row => row.children}
        renderFullWidthRow={row => row.original.placeholder ? <span>{row.original.placeholder}</span> : null}
        onTreeRowDrop={vi.fn()}
      />,
      { wrapper }
    );

    const depthOne = container.querySelector<HTMLElement>(":scope tr[data-row-id=\"clinical:more\"] [data-full-width-content]")!;
    const depthTwo = container.querySelector<HTMLElement>(":scope tr[data-row-id=\"medicine:more\"] [data-full-width-content]")!;

    expect(depthOne.style.paddingInlineStart).toBe(
      "calc(var(--ledger-col-width-ledger_3a_row-drag, 0px) + 20px + var(--ledger-expander-size, 0px) + 4px)"
    );
    expect(depthTwo.style.paddingInlineStart).toBe(
      "calc(var(--ledger-col-width-ledger_3a_row-drag, 0px) + 40px + var(--ledger-expander-size, 0px) + 4px)"
    );
  });

  it("navigates branches with ArrowRight and ArrowLeft under enableActiveRow and announces tree level", () => {
    const { container } = render(
      <DataTable
        enableActiveRow
        aria-label="Departments"
        columns={columns}
        data={sampleTree}
        defaultActiveRowId="clinical"
        expanderPlacement="inline"
        getRowCanExpand={row => Boolean(row.original.hasChildren)}
        getRowId={row => row.id}
        getSubRows={row => row.children}
      />,
      { wrapper }
    );

    const viewport = container.querySelector<HTMLElement>("[role=\"rowgroup\"]")!;
    const status = container.querySelector<HTMLElement>("[role=\"status\"]")!;
    expect(status.textContent).toBe("Clinical, level 1, 1 of 2");

    // ArrowRight on collapsed branch expands it.
    fireEvent.keyDown(viewport, { key: "ArrowRight" });
    expect(container.querySelector("tr[data-row-id=\"clinical\"]")!.getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelector("tr[data-row-id=\"surgery\"]")).toBeTruthy();

    // ArrowRight on expanded branch moves cursor to first child.
    fireEvent.keyDown(viewport, { key: "ArrowRight" });
    expect((container.querySelector<HTMLElement>("tr[data-row-id=\"surgery\"]")!).dataset.active).toBe("true");
    expect(status.textContent).toBe("Surgery, level 2, 1 of 2");

    // ArrowLeft on leaf moves cursor to parent row.
    fireEvent.keyDown(viewport, { key: "ArrowLeft" });
    expect((container.querySelector<HTMLElement>("tr[data-row-id=\"clinical\"]")!).dataset.active).toBe("true");

    // ArrowLeft on expanded branch collapses it.
    fireEvent.keyDown(viewport, { key: "ArrowLeft" });
    expect(container.querySelector("tr[data-row-id=\"clinical\"]")!.getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector("tr[data-row-id=\"surgery\"]")).toBeNull();
  });
});

describe("tree row reordering", () => {
  it("splits pointer rows into 25% before, 50% inside, and 25% after — or whole row inside when sibling ordering is off", () => {
    const rows = [
      {
        id: "a",
        top: 0,
        bottom: 40
      },
      {
        id: "b",
        top: 40,
        bottom: 80
      }
    ];
    const measure = (row: (typeof rows)[number]) => row;

    expect(pointerTreeDropTarget(rows, measure, 5, true)).toEqual({ row: rows[0], side: "before" });
    expect(pointerTreeDropTarget(rows, measure, 20, true)).toEqual({ row: rows[0], side: "inside" });
    expect(pointerTreeDropTarget(rows, measure, 35, true)).toEqual({ row: rows[0], side: "after" });
    expect(pointerTreeDropTarget(rows, measure, 5, false)).toEqual({ row: rows[0], side: "inside" });
    expect(pointerTreeDropTarget(rows, measure, 35, false)).toEqual({ row: rows[0], side: "inside" });
  });

  it("supports keyboard tree reordering with cycle exclusion, root drop zone, and per-row drag predicate", () => {
    const onTreeRowDrop = vi.fn<(drop: DataTableTreeRowDrop<Department>) => void>();
    const { container } = render(
      <DataTable
        enableTreeRootDrop
        aria-label="Departments"
        columns={columns}
        data={sampleTree}
        defaultExpanded={{ clinical: true, medicine: true }}
        enableRowOrdering={row => row.id !== "admin"}
        getRowId={row => row.id}
        getSubRows={row => row.children}
        onTreeRowDrop={onTreeRowDrop}
      />,
      { wrapper }
    );

    // Immovable row (`admin`) renders no drag handle.
    expect(container.querySelector(":scope tr[data-row-id=\"admin\"] .ledger-row-drag-cell button")).toBeNull();

    // Lift nested row `cardiology` via keyboard: root drop zone appears as an out-of-flow overlay
    // without inserting a row into `tbody` or shifting body rows.
    const bodyRowCountBefore = container.querySelectorAll(":scope tbody tr").length;
    const cardiologyHandle = container.querySelector<HTMLButtonElement>(":scope tr[data-row-id=\"cardiology\"] .ledger-row-drag-cell button")!;
    fireEvent.keyDown(cardiologyHandle, { key: " " });
    expect(container.querySelector("tr[data-root-drop-zone]")).toBeNull();
    expect(container.querySelectorAll(":scope tbody tr")).toHaveLength(bodyRowCountBefore);
    const rootZone = container.querySelector<HTMLElement>("[data-root-drop-zone]");
    expect(rootZone).toBeTruthy();
    expect(rootZone?.getAttribute("aria-hidden")).toBe("true");

    fireEvent.keyDown(cardiologyHandle, { key: "Home" });
    expect((container.querySelector<HTMLElement>("[data-root-drop-zone]")!).dataset.dropSide).toBe("inside");

    fireEvent.keyDown(cardiologyHandle, { key: " " });
    expect(onTreeRowDrop).toHaveBeenCalledTimes(1);
    expect(onTreeRowDrop.mock.calls[0]?.[0].row.id).toBe("cardiology");
    expect(onTreeRowDrop.mock.calls[0]?.[0].targetRow).toBeNull();
    expect(onTreeRowDrop.mock.calls[0]?.[0].position).toBe("inside");

    // Lift root row `clinical`: root drop zone does NOT appear, and descendants (`surgery`, `medicine`, `cardiology`) are skipped.
    onTreeRowDrop.mockClear();
    const clinicalHandle = container.querySelector<HTMLButtonElement>(":scope tr[data-row-id=\"clinical\"] .ledger-row-drag-cell button")!;
    fireEvent.keyDown(clinicalHandle, { key: " " });
    expect(container.querySelector("[data-root-drop-zone]")).toBeNull();

    // Stepping upward from the first row hits the top wall without jumping to the bottom.
    fireEvent.keyDown(clinicalHandle, { key: "ArrowUp" });
    expect(container.querySelector("[data-drop-side]")).toBeNull();

    // First legal stop below `clinical` is `inside admin` (skipping all descendants and the no-op `before admin`).
    fireEvent.keyDown(clinicalHandle, { key: "ArrowDown" });
    expect((container.querySelector<HTMLElement>("tr[data-row-id=\"admin\"]")!).dataset.dropSide).toBe("inside");

    fireEvent.keyDown(clinicalHandle, { key: " " });
    expect(onTreeRowDrop).toHaveBeenCalledTimes(1);
    expect(onTreeRowDrop.mock.calls[0]?.[0].row.id).toBe("clinical");
    expect(onTreeRowDrop.mock.calls[0]?.[0].targetRow?.id).toBe("admin");
    expect(onTreeRowDrop.mock.calls[0]?.[0].position).toBe("inside");
  });

  it("anchors keyboard tree drags at the lifted row so ArrowUp steps above and ArrowDown steps below", () => {
    const onTreeRowDrop = vi.fn<(drop: DataTableTreeRowDrop<Department>) => void>();
    const { container, unmount } = render(
      <DataTable
        enableRowOrdering
        enableTreeRootDrop
        aria-label="Departments"
        columns={columns}
        data={sampleTree}
        defaultExpanded={{ clinical: true, medicine: true }}
        getRowId={row => row.id}
        getSubRows={row => row.children}
        onTreeRowDrop={onTreeRowDrop}
      />,
      { wrapper }
    );

    // Middle nested row `cardiology`: ArrowUp goes to nearest stop above (`after medicine`), never the bottom (`after admin`).
    const cardiologyHandle = container.querySelector<HTMLButtonElement>(":scope tr[data-row-id=\"cardiology\"] .ledger-row-drag-cell button")!;
    fireEvent.keyDown(cardiologyHandle, { key: " " });
    fireEvent.keyDown(cardiologyHandle, { key: "ArrowUp" });
    expect((container.querySelector<HTMLElement>("tr[data-row-id=\"medicine\"]")!).dataset.dropSide).toBe("after");
    fireEvent.keyDown(cardiologyHandle, { key: "Escape" });

    // Lifting `cardiology` again: ArrowDown goes to nearest stop below (`before admin`), never the root drop zone.
    fireEvent.keyDown(cardiologyHandle, { key: " " });
    fireEvent.keyDown(cardiologyHandle, { key: "ArrowDown" });
    expect((container.querySelector<HTMLElement>("tr[data-row-id=\"admin\"]")!).dataset.dropSide).toBe("before");
    fireEvent.keyDown(cardiologyHandle, { key: "Escape" });

    // Bottom row `admin`: ArrowDown hits the bottom wall with no target, while ArrowUp goes to `after cardiology`.
    const adminHandle = container.querySelector<HTMLButtonElement>(":scope tr[data-row-id=\"admin\"] .ledger-row-drag-cell button")!;
    fireEvent.keyDown(adminHandle, { key: " " });
    fireEvent.keyDown(adminHandle, { key: "ArrowDown" });
    expect(container.querySelector("[data-drop-side]")).toBeNull();

    fireEvent.keyDown(adminHandle, { key: "ArrowUp" });
    expect((container.querySelector<HTMLElement>("tr[data-row-id=\"cardiology\"]")!).dataset.dropSide).toBe("after");
    fireEvent.keyDown(adminHandle, { key: "Escape" });
    unmount();

    // Non-sibling-ordered tree (reparent-only with root drop zone, matching Chart of accounts).
    const accounts: Department[] = [
      {
        id: "cash",
        name: "Cash on hand",
        code: "1001"
      },
      {
        id: "bank",
        name: "Bank deposits",
        code: "1002",
        hasChildren: true,
        children: [
          {
            id: "operating",
            name: "Operating account",
            code: "100201"
          },
          {
            id: "fx",
            name: "Foreign currency account",
            code: "100202"
          }
        ]
      },
      {
        id: "receivable",
        name: "Accounts receivable",
        code: "1122"
      },
      {
        id: "costs",
        name: "Finance costs",
        code: "6603"
      }
    ];
    const accountsView = render(
      <DataTable
        enableRowOrdering
        enableTreeRootDrop
        aria-label="Chart of accounts"
        columns={columns}
        data={accounts}
        defaultExpanded={{ bank: true }}
        enableTreeSiblingOrdering={false}
        getRowId={row => row.id}
        getSubRows={row => row.children}
        onTreeRowDrop={onTreeRowDrop}
      />,
      { wrapper }
    );

    const fxHandle = accountsView.container.querySelector<HTMLButtonElement>(":scope tr[data-row-id=\"fx\"] .ledger-row-drag-cell button")!;
    fireEvent.keyDown(fxHandle, { key: " " });

    // First ArrowUp steps to nearest target above (`operating`), then `cash`, then root drop zone.
    fireEvent.keyDown(fxHandle, { key: "ArrowUp" });
    expect((accountsView.container.querySelector<HTMLElement>("tr[data-row-id=\"operating\"]")!).dataset.dropSide).toBe("inside");
    fireEvent.keyDown(fxHandle, { key: "ArrowUp" });
    expect((accountsView.container.querySelector<HTMLElement>("tr[data-row-id=\"cash\"]")!).dataset.dropSide).toBe("inside");
    fireEvent.keyDown(fxHandle, { key: "ArrowUp" });
    expect((accountsView.container.querySelector<HTMLElement>("[data-root-drop-zone]")!).dataset.dropSide).toBe("inside");
    fireEvent.keyDown(fxHandle, { key: "Escape" });

    // First ArrowDown steps to nearest target below (`receivable`), never jumping up to root.
    fireEvent.keyDown(fxHandle, { key: " " });
    fireEvent.keyDown(fxHandle, { key: "ArrowDown" });
    expect((accountsView.container.querySelector<HTMLElement>("tr[data-row-id=\"receivable\"]")!).dataset.dropSide).toBe("inside");
    fireEvent.keyDown(fxHandle, { key: " " });

    expect(onTreeRowDrop).toHaveBeenCalledTimes(1);
    expect(onTreeRowDrop.mock.calls[0]?.[0].row.id).toBe("fx");
    expect(onTreeRowDrop.mock.calls[0]?.[0].targetRow?.id).toBe("receivable");
    expect(onTreeRowDrop.mock.calls[0]?.[0].position).toBe("inside");
  });

  it("restricts keyboard tree stops to inside-only when enableTreeSiblingOrdering is false", () => {
    const onTreeRowDrop = vi.fn<(drop: DataTableTreeRowDrop<Department>) => void>();
    const { container } = render(
      <DataTable
        enableRowOrdering
        aria-label="Departments"
        columns={columns}
        data={sampleTree}
        defaultExpanded={{ clinical: true }}
        enableTreeSiblingOrdering={false}
        getRowId={row => row.id}
        getSubRows={row => row.children}
        onTreeRowDrop={onTreeRowDrop}
      />,
      { wrapper }
    );

    const surgeryHandle = container.querySelector<HTMLButtonElement>(":scope tr[data-row-id=\"surgery\"] .ledger-row-drag-cell button")!;
    fireEvent.keyDown(surgeryHandle, { key: " " });
    fireEvent.keyDown(surgeryHandle, { key: "ArrowDown" });

    // `clinical` is already `surgery`'s direct parent (no-op for `"inside"`), so first legal stop is `inside medicine`.
    expect((container.querySelector<HTMLElement>("tr[data-row-id=\"medicine\"]")!).dataset.dropSide).toBe("inside");

    fireEvent.keyDown(surgeryHandle, { key: "ArrowDown" });
    expect((container.querySelector<HTMLElement>("tr[data-row-id=\"admin\"]")!).dataset.dropSide).toBe("inside");

    fireEvent.keyDown(surgeryHandle, { key: " " });
    expect(onTreeRowDrop.mock.calls[0]?.[0].targetRow?.id).toBe("admin");
    expect(onTreeRowDrop.mock.calls[0]?.[0].position).toBe("inside");
  });
});
