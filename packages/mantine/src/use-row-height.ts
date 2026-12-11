import { useLayoutEffect, useState } from "react";

const PIXEL_LENGTH = /^\s*(?<px>\d+(?:\.\d+)?)\s*px\s*$/i;

/**
 * Parses a positive finite pixel height from a `rowHeight` prop (`40` or `"40px"`), or `null`
 * for CSS units, `calc()`, `var(...)`, and invalid or non-positive values that must be measured
 * through layout instead.
 */
export function parseStaticRowHeight(value: number | string | undefined): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0 ? value : null;
  }

  if (typeof value === "string") {
    const match = PIXEL_LENGTH.exec(value);

    if (match?.groups?.px !== undefined) {
      const parsed = Number(match.groups.px);

      return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    }
  }

  return null;
}

function readMeasuredRowHeight(probe: HTMLElement): number | null {
  const layoutHeight = probe.getBoundingClientRect().height;

  if (Number.isFinite(layoutHeight) && layoutHeight > 0) {
    return layoutHeight;
  }

  // Fallback for environments without a layout engine (such as jsdom) where computed `height`
  // still resolves a plain pixel length.
  return parseStaticRowHeight(getComputedStyle(probe).height);
}

export interface ResolvedRowHeight {
  /**
   * The resolved row height in px, when `rowHeight` or `--ledger-row-height` resolves to a
   * positive length; `null` when rows take their height from `size` and cell padding.
   */
  height: number | null;
  /**
   * Whether the consumer set an explicit row height (either through the `rowHeight` prop or via
   * `--ledger-row-height` in CSS / `vars`). While true, body cells drop the size's default
   * vertical padding unless `verticalSpacing` is passed explicitly, so compact row heights are
   * never inflated by `size`'s padding.
   */
  explicit: boolean;
}

/**
 * Resolves `rowHeight` / `--ledger-row-height` to exact pixels for both body cells and the
 * virtualizer's initial estimate (docs/styling.md#row-height).
 *
 * A zero-width `aria-hidden` probe element inside `.ledger-root` carries
 * `height: var(--ledger-row-height, 0px)`. Reading it in a layout effect resolves any CSS length
 * or custom property (`rem`, `calc(...)`, `var(--row-height)`) before first paint, and a
 * `ResizeObserver` on the probe tracks ancestor-driven CSS changes (such as switching a
 * `data-density` attribute) with zero React re-renders while the height stays still.
 */
export function useRowHeight(
  rowHeight: number | string | undefined,
  probe: HTMLElement | null
): ResolvedRowHeight {
  const staticHeight = parseStaticRowHeight(rowHeight);
  const [measured, setMeasured] = useState<number | null>(null);

  useLayoutEffect(() => {
    if (!probe) {
      setMeasured(null);

      return;
    }

    const sync = () => {
      const next = readMeasuredRowHeight(probe);

      setMeasured(previous => previous === next ? previous : next);
    };

    sync();

    if (typeof ResizeObserver === "undefined") {
      return;
    }

    const observer = new ResizeObserver(entries => {
      const blockSize = Array.isArray(entries) ? entries[0]?.borderBoxSize?.[0]?.blockSize : undefined;

      if (blockSize !== undefined && Number.isFinite(blockSize) && blockSize > 0) {
        setMeasured(previous => previous === blockSize ? previous : blockSize);

        return;
      }

      sync();
    });

    observer.observe(probe);

    return () => observer.disconnect();
  }, [probe, rowHeight]);

  return {
    height: measured ?? staticHeight,
    explicit: rowHeight !== undefined || measured !== null
  };
}
