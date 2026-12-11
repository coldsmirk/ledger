import type { RefObject } from "react";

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
  /**
   * Whether the mount-time probe read has completed (always `true` when `rowHeight` is a static
   * pixel length, when `waitForProbe` is `false`, or outside a DOM environment). Used by
   * `TableBody` so a CSS-variable probe settles before the row virtualizer initializes and
   * resolves an `initialScroll` snapshot.
   */
  settled: boolean;
}

/**
 * Resolves `rowHeight` / `--ledger-row-height` to exact pixels for both body cells and the
 * virtualizer's initial estimate (docs/styling.md#row-height).
 *
 * A zero-width `aria-hidden` probe element inside `.ledger-root` carries
 * `height: var(--ledger-row-height, 0)`. Holding it via a ref (not state) lets the layout effect
 * measure it on the very first commit before paint, and a `ResizeObserver` on the probe tracks
 * ancestor-driven CSS changes (such as switching a `data-density` attribute) with zero React
 * re-renders while the height stays still.
 */
export function useRowHeight(
  rowHeight: number | string | undefined,
  probeRef: RefObject<HTMLElement | null>,
  waitForProbe = false
): ResolvedRowHeight {
  const staticHeight = parseStaticRowHeight(rowHeight);
  const canMeasure = typeof document !== "undefined";
  const [probeState, setProbeState] = useState<{ height: number | null; settled: boolean }>(() => {
    return {
      height: null,
      settled: staticHeight !== null || !waitForProbe || !canMeasure
    };
  });

  useLayoutEffect(() => {
    const probe = probeRef.current;

    if (!probe) {
      setProbeState(previous => previous.height === null && previous.settled
        ? previous
        : { height: null, settled: true });

      return;
    }

    const sync = () => {
      const next = readMeasuredRowHeight(probe);

      setProbeState(previous => previous.height === next && previous.settled
        ? previous
        : { height: next, settled: true });
    };

    sync();

    if (typeof ResizeObserver === "undefined") {
      return;
    }

    const observer = new ResizeObserver(entries => {
      const blockSize = Array.isArray(entries) ? entries[0]?.borderBoxSize?.[0]?.blockSize : undefined;

      if (blockSize !== undefined && Number.isFinite(blockSize) && blockSize > 0) {
        setProbeState(previous => previous.height === blockSize && previous.settled
          ? previous
          : { height: blockSize, settled: true });

        return;
      }

      sync();
    });

    observer.observe(probe);

    return () => observer.disconnect();
  }, [probeRef, rowHeight]);

  return {
    height: probeState.height ?? staticHeight,
    explicit: rowHeight !== undefined || probeState.height !== null,
    settled: staticHeight !== null || probeState.settled
  };
}
