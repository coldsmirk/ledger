import type { ReactNode } from "react";

import type { ColumnDef } from "./types";

import { MantineProvider } from "@mantine/core";
import { act, render } from "@testing-library/react";
import { StrictMode } from "react";
import { describe, expect, it, vi } from "vitest";

import { DataTable } from "./data-table";
import { parseStaticRowHeight } from "./use-row-height";

interface Item {
  id: string;
  name: string;
}

const items: Item[] = Array.from({ length: 40 }, (_, index) => {
  return {
    id: `row-${index + 1}`,
    name: `Item ${index + 1}`
  };
});

const columns: Array<ColumnDef<Item, any>> = [{ accessorKey: "name", header: "Name" }];
const getRowId = (item: Item) => item.id;

let stubbedProbeHeight = 0;

class ProbeRectElement extends HTMLElement {
  override getBoundingClientRect(): DOMRect {
    if ("ledgerRowHeightProbe" in this.dataset) {
      return new DOMRect(0, 0, 0, stubbedProbeHeight);
    }

    return new DOMRect(0, 0, 0, 0);
  }
}

const probeRectDescriptor = Object.getOwnPropertyDescriptor(ProbeRectElement.prototype, "getBoundingClientRect");

function wrapper({ children }: { children: ReactNode }) {
  return (
    <StrictMode>
      <MantineProvider>{children}</MantineProvider>
    </StrictMode>
  );
}

function readSpacerHeight(container: HTMLElement): number {
  const spacer = container.querySelector<HTMLElement>("tr[data-ledger-spacer]");

  return spacer ? Number(spacer.style.height.replace("px", "")) : 0;
}

describe("parseStaticRowHeight", () => {
  it("parses positive numbers and px lengths and returns null for CSS units, variables, and non-positive values", () => {
    expect(parseStaticRowHeight(40)).toBe(40);
    expect(parseStaticRowHeight(32.5)).toBe(32.5);
    expect(parseStaticRowHeight("48px")).toBe(48);
    expect(parseStaticRowHeight(" 36.5PX ")).toBe(36.5);
    expect(parseStaticRowHeight(0)).toBeNull();
    expect(parseStaticRowHeight(-10)).toBeNull();
    expect(parseStaticRowHeight(NaN)).toBeNull();
    expect(parseStaticRowHeight(Infinity)).toBeNull();
    expect(parseStaticRowHeight("0px")).toBeNull();
    expect(parseStaticRowHeight("2.5rem")).toBeNull();
    expect(parseStaticRowHeight("var(--row-height)")).toBeNull();
    expect(parseStaticRowHeight(undefined)).toBeNull();
  });
});

describe("DataTable rowHeight and --ledger-row-height", () => {
  it("writes --ledger-row-height on the root, drops default body vertical spacing, keeps header spacing, and keeps rowHeight off the DOM", () => {
    const { container, rerender } = render(
      <DataTable columns={columns} data={items.slice(0, 3)} getRowId={getRowId} rowHeight={32} />,
      { wrapper }
    );

    const root = container.querySelector<HTMLElement>(".ledger-root")!;
    const headerTable = container.querySelector<HTMLElement>(":scope .ledger-header .ledger-table")!;
    const bodyTable = container.querySelector<HTMLElement>(":scope .ledger-scroller .ledger-table")!;

    expect(root.style.getPropertyValue("--ledger-row-height")).toBe("32px");
    expect(root.hasAttribute("rowHeight")).toBe(false);
    // Body drops `size`'s default padding so compact heights are not inflated, while header keeps it.
    expect(bodyTable.style.getPropertyValue("--table-vertical-spacing")).toBe("0rem");
    expect(headerTable.style.getPropertyValue("--table-vertical-spacing")).toBe("calc(0.4375rem * var(--mantine-scale))");

    // String CSS variable passes through verbatim.
    rerender(
      <DataTable columns={columns} data={items.slice(0, 3)} getRowId={getRowId} rowHeight="var(--row-height)" />
    );
    expect(root.style.getPropertyValue("--ledger-row-height")).toBe("var(--row-height)");
    expect(bodyTable.style.getPropertyValue("--table-vertical-spacing")).toBe("0rem");

    // Explicit `verticalSpacing` overrides the body's zero default.
    rerender(
      <DataTable columns={columns} data={items.slice(0, 3)} getRowId={getRowId} rowHeight={48} verticalSpacing={4} />
    );
    expect(bodyTable.style.getPropertyValue("--table-vertical-spacing")).toBe("calc(0.25rem * var(--mantine-scale))");

    // Removing `rowHeight` restores `size`'s body vertical spacing and clears the variable.
    rerender(
      <DataTable columns={columns} data={items.slice(0, 3)} getRowId={getRowId} />
    );
    expect(root.style.getPropertyValue("--ledger-row-height")).toBe("");
    expect(bodyTable.style.getPropertyValue("--table-vertical-spacing")).toBe("calc(0.4375rem * var(--mantine-scale))");
  });

  it("feeds numeric rowHeight into the virtualizer's initial total size and lets explicit estimateHeight override it", () => {
    const { container, rerender } = render(
      <DataTable
        virtualizedRows
        columns={columns}
        data={items}
        getRowId={getRowId}
        rowHeight={48}
      />,
      { wrapper }
    );

    // Unlaid-out viewport reserves `rows.length * estimateHeight` in the trailing spacer.
    expect(readSpacerHeight(container)).toBe(40 * 48);

    // Explicit `virtualizedRows.estimateHeight` still outranks `rowHeight`.
    rerender(
      <DataTable
        columns={columns}
        data={items}
        getRowId={getRowId}
        rowHeight={48}
        virtualizedRows={{ estimateHeight: 72 }}
      />
    );
    expect(readSpacerHeight(container)).toBe(40 * 72);
  });

  it("measures CSS-variable rowHeight from the probe and updates the virtualizer when the probe resizes", () => {
    const observerState: {
      callback: ResizeObserverCallback | null;
      probe: HTMLElement | null;
    } = {
      callback: null,
      probe: null
    };

    class MockResizeObserver {
      callback: ResizeObserverCallback;
      unobserve = vi.fn();
      disconnect = vi.fn();

      constructor(callback: ResizeObserverCallback) {
        this.callback = callback;
      }

      observe(target: Element) {
        if (!(target instanceof HTMLElement) || !("ledgerRowHeightProbe" in target.dataset)) {
          return;
        }

        observerState.probe = target;
        observerState.callback = this.callback;
      }
    }

    stubbedProbeHeight = 40;
    vi.stubGlobal("ResizeObserver", MockResizeObserver);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(probeRectDescriptor!.value as () => DOMRect);

    try {
      const { container } = render(
        <DataTable
          virtualizedRows
          columns={columns}
          data={items}
          getRowId={getRowId}
          rowHeight="var(--row-height)"
        />,
        { wrapper }
      );

      expect(observerState.probe).not.toBeNull();
      expect(observerState.probe?.getAttribute("aria-hidden")).toBe("true");
      expect(readSpacerHeight(container)).toBe(40 * 40);

      // Simulate switching an ancestor density attribute (`regular` 40px -> `compact` 32px) with no React prop change.
      stubbedProbeHeight = 32;
      act(() => {
        observerState.callback?.(
          [
            {
              target: observerState.probe!,
              borderBoxSize: [{ blockSize: 32, inlineSize: 0 }],
              contentBoxSize: [{ blockSize: 32, inlineSize: 0 }],
              devicePixelContentBoxSize: [{ blockSize: 32, inlineSize: 0 }],
              contentRect: new DOMRectReadOnly(0, 0, 0, 32)
            } as unknown as ResizeObserverEntry
          ],
          {} as ResizeObserver
        );
      });

      expect(readSpacerHeight(container)).toBe(40 * 32);
    } finally {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  });
});
