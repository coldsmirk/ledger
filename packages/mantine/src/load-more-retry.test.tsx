import type { ReactNode } from "react";

import type { ColumnDef } from "./types";

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

import { MantineProvider } from "@mantine/core";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { describe, expect, it, vi } from "vitest";

import { DataTable } from "./data-table";
import { defaultLabels } from "./labels";

interface Person {
  id: string;
  name: string;
}

const people: Person[] = [
  { id: "1", name: "Carol" },
  { id: "2", name: "Alice" }
];

const nextPage: Person[] = [...people, { id: "3", name: "Bob" }];

const getRowId = (person: Person) => person.id;

const columns: Array<ColumnDef<Person, any>> = [{ accessorKey: "name", header: "Name" }];

function wrapper({ children }: { children: ReactNode }) {
  return (
    <StrictMode>
      <MantineProvider>{children}</MantineProvider>
    </StrictMode>
  );
}

/**
 * What the host passes about the next page.
 */
interface NextPage {
  data: Person[];
  loadingMore: boolean;
  loadMoreError: boolean | ReactNode;
}

const failed: NextPage = {
  data: people,
  loadingMore: false,
  loadMoreError: true
};
const answered: NextPage = {
  data: nextPage,
  loadingMore: false,
  loadMoreError: false
};

function table(page: NextPage, onEndReached: () => void) {
  return (
    <DataTable
      columns={columns}
      data={page.data}
      getRowId={getRowId}
      loadingMore={page.loadingMore}
      loadMoreError={page.loadMoreError}
      onEndReached={onEndReached}
    />
  );
}

const retryButton = () => screen.queryByRole("button", { name: defaultLabels.retry });

const viewport = () => document.querySelector(".ledger-scroller [role=\"rowgroup\"]") as HTMLElement;

/**
 * How the retry stands: held — busy, unavailable, a turning mark in its icon's place — or not, and
 * never natively disabled.
 */
function retryState(button: HTMLElement) {
  return {
    busy: button.getAttribute("aria-busy"),
    unavailable: button.getAttribute("aria-disabled"),
    disabled: button.hasAttribute("disabled"),
    turning: button.querySelector(".mantine-Loader-root") !== null
  };
}

const held = {
  busy: "true",
  unavailable: "true",
  disabled: false,
  turning: true
};
const idle = {
  busy: null,
  unavailable: null,
  disabled: false,
  turning: false
};

/**
 * What the row says: its polite status, and its alert, `null` where it has none.
 */
function said() {
  return {
    status: document.querySelector(".ledger-loader-row [role=\"status\"]")?.textContent ?? null,
    alert: document.querySelector(".ledger-loader-row [role=\"alert\"]")?.textContent ?? null
  };
}

/**
 * Lays the rows' viewport out at its end, as jsdom does not: content that fits a viewport of 200
 * pixels. Answers what puts jsdom back.
 */
function layOut() {
  const scrollHeight = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(200);
  const clientHeight = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(200);

  return () => {
    scrollHeight.mockRestore();
    clientHeight.mockRestore();
  };
}

/**
 * Lets the table look for the end as it does: a frame after it renders, and as its viewport scrolls.
 * The frame is the fake clock's.
 */
function lookForTheEnd() {
  act(() => vi.advanceTimersToNextFrame());
  fireEvent.scroll(viewport());
}

describe("the retry of a next page that could not be read", () => {
  // Each case: the host, and what it passes while it asks for the page again — the error kept
  // standing, or cleared as it asks.
  const hosts: Array<[string, NextPage]> = [
    [
      "a host that keeps loadMoreError while it asks again",
      {
        data: people,
        loadingMore: true,
        loadMoreError: true
      }
    ],
    [
      "a host that clears loadMoreError as it asks again",
      {
        data: people,
        loadingMore: true,
        loadMoreError: false
      }
    ]
  ];

  it.each(hosts)("is held from its press until the page is answered, keeping the focus — %s", (_host, asking) => {
    const onEndReached = vi.fn();
    const { rerender } = render(table(failed, onEndReached), { wrapper });
    const retry = retryButton() as HTMLElement;

    retry.focus();
    fireEvent.click(retry);

    // Held from the press, before the host has said anything: a second press asks nothing.
    expect(retryState(retry)).toEqual(held);
    fireEvent.click(retry);
    expect(onEndReached).toHaveBeenCalledTimes(1);

    rerender(table(asking, onEndReached));
    expect(retryButton()).toBe(retry);
    expect(document.activeElement).toBe(retry);
    expect(retryState(retry)).toEqual(held);
    expect(said()).toEqual({ status: defaultLabels.loadingMore, alert: null });
    fireEvent.click(retry);
    expect(onEndReached).toHaveBeenCalledTimes(1);

    // Answered with a failure again: the same button keeps the focus, and the failure is the alert.
    rerender(table(failed, onEndReached));
    expect(retryButton()).toBe(retry);
    expect(document.activeElement).toBe(retry);
    expect(retryState(retry)).toEqual(idle);
    expect(said()).toEqual({ status: "", alert: defaultLabels.loadMoreError });

    // Answered with the page: the row goes, and the rows the page brought take the focus.
    fireEvent.click(retry);
    expect(onEndReached).toHaveBeenCalledTimes(2);
    rerender(table(asking, onEndReached));
    rerender(table(answered, onEndReached));
    expect(retryButton()).toBeNull();
    expect(document.activeElement).toBe(viewport());
    expect(viewport().getAttribute("aria-label")).toBe(defaultLabels.rows);
  });

  it("is held between its press and the host's loadingMore, for a host that says it a turn later", () => {
    const onEndReached = vi.fn();
    render(table(failed, onEndReached), { wrapper });
    const retry = retryButton() as HTMLElement;

    fireEvent.click(retry);
    fireEvent.click(retry);

    expect(onEndReached).toHaveBeenCalledTimes(1);
    expect(retryState(retry)).toEqual(held);
  });

  it("says the page asked for again as a polite status, and only the failure as an alert", () => {
    const onEndReached = vi.fn();
    const { rerender } = render(table({
      data: people,
      loadingMore: true,
      loadMoreError: true
    }, onEndReached), { wrapper });

    // Asked again by the host itself, with its error standing: no alert is raised for it.
    expect(said()).toEqual({ status: defaultLabels.loadingMore, alert: null });
    expect(retryState(retryButton() as HTMLElement)).toEqual(held);

    rerender(table(failed, onEndReached));
    expect(said()).toEqual({ status: "", alert: defaultLabels.loadMoreError });
  });

  describe("asks for the page once a press, at a viewport laid out at its end", () => {
    // Each case: the host, what it passes while it asks for the page, and what it passes as the
    // page fails again. A host that never says loadingMore tells a failure by a new loadMoreError.
    const askingHosts: Array<[string, NextPage, NextPage]> = [
      [...hosts[0]!, failed],
      [...hosts[1]!, failed],
      [
        "a host that never says loadingMore",
        failed,
        {
          data: people,
          loadingMore: false,
          loadMoreError: "The next page could not be read."
        }
      ]
    ];

    const settled: NextPage = {
      data: people,
      loadingMore: false,
      loadMoreError: false
    };

    it.each(askingHosts)("%s", (_host, asking, failing) => {
      const restore = layOut();
      vi.useFakeTimers();

      try {
        const onEndReached = vi.fn();
        const { rerender } = render(table(settled, onEndReached), { wrapper });

        // The first arrival at the end asks once for its data, and a failure asks nothing more.
        lookForTheEnd();
        expect(onEndReached).toHaveBeenCalledTimes(1);
        rerender(table(asking, onEndReached));
        rerender(table(failing, onEndReached));
        lookForTheEnd();
        expect(onEndReached).toHaveBeenCalledTimes(1);

        // A retry that fails asks once, and leaves its row idle and focused until it is pressed.
        const retry = retryButton() as HTMLElement;
        retry.focus();
        fireEvent.click(retry);
        expect(onEndReached).toHaveBeenCalledTimes(2);
        rerender(table(asking, onEndReached));
        rerender(table(failing, onEndReached));
        lookForTheEnd();
        expect(onEndReached).toHaveBeenCalledTimes(2);
        expect(retryButton()).toBe(retry);
        expect(document.activeElement).toBe(retry);
        expect(retryState(retry)).toEqual(idle);

        // A retry that succeeds lets the next arrival at the new end ask, once.
        fireEvent.click(retry);
        expect(onEndReached).toHaveBeenCalledTimes(3);
        rerender(table(asking, onEndReached));
        rerender(table(answered, onEndReached));
        lookForTheEnd();
        lookForTheEnd();
        expect(onEndReached).toHaveBeenCalledTimes(4);
      } finally {
        vi.useRealTimers();
        restore();
      }
    });
  });

  it("hands no focus over when the row goes while the focus is elsewhere", () => {
    const onEndReached = vi.fn();
    const { rerender } = render(
      <>
        <button type="button">Elsewhere</button>
        {table(failed, onEndReached)}
      </>,
      { wrapper }
    );

    fireEvent.click(retryButton() as HTMLElement);
    const elsewhere = screen.getByRole("button", { name: "Elsewhere" });
    elsewhere.focus();
    rerender(
      <>
        <button type="button">Elsewhere</button>
        {table(answered, onEndReached)}
      </>
    );

    expect(retryButton()).toBeNull();
    expect(document.activeElement).toBe(elsewhere);
    // The viewport stays no focus stop over content that fits.
    expect(viewport().hasAttribute("tabindex")).toBe(false);
  });

  it("leaves its focus mark room at the scroll viewport's end, as a focused element is scrolled into view", () => {
    render(table(failed, vi.fn()), { wrapper });

    expect(retryButton()?.classList.contains("ledger-loader-row-retry")).toBe(true);

    // jsdom lays nothing out, so the stylesheet's own rule is what is held: a browser scrolls a
    // focused element in by its border box, and the mark drawn outside it needs this margin, past what
    // lies over that end: the rows pinned there, or the sideways bar.
    const stylesheet = readFileSync(join(import.meta.dirname, "styles.css"), "utf-8");
    const margin = /\.ledger-loader-row-retry\s*\{[^}]*scroll-margin-block:(?<margin>[^;]*);/.exec(stylesheet)?.groups?.margin;

    expect(margin).toContain("calc(max(var(--ledger-pinned-bottom-height, 0px), var(--ledger-bar-room, 0px)) + var(--mantine-spacing-xs))");
  });

  it("stands its focus mark clear of the line beside it, in every state of the row", () => {
    // jsdom lays nothing out, so the distance is read from the two stylesheets that set it: the
    // row's gap between the line and the retry's border box, less the mark Mantine draws outside
    // that box (its outline's width and offset).
    const ring = focusRing();
    const clearances = loaderRowGaps().map(gap => gap - ring.width - ring.offset);

    expect(clearances.length).toBeGreaterThan(0);

    for (const clearance of clearances) {
      expect(clearance).toBeGreaterThanOrEqual(4);
    }
  });

  it("draws its turning mark in its label's colour, at its icon's size, so the two dim together while held", () => {
    const { rerender } = render(table(failed, vi.fn()), { wrapper });
    const iconSize = Number(retryButton()?.querySelector("svg")?.getAttribute("width"));

    rerender(table({
      data: people,
      loadingMore: true,
      loadMoreError: true
    }, vi.fn()));
    const mark = retryButton()?.querySelector<HTMLElement>(".mantine-Loader-root");

    expect(mark?.style.getPropertyValue("--loader-color")).toBe("currentColor");
    expect(pixels(mark?.style.getPropertyValue("--loader-size") ?? "")).toBe(iconSize);
  });
});

/**
 * A length as a stylesheet writes it, in pixels: `Npx`, or Mantine's `calc(Nrem * var(--mantine-scale))`
 * at the browser's 16-pixel rem and Mantine's default scale of 1.
 */
function pixels(length: string): number {
  const inPixels = /^(?<pixels>-?[\d.]+)px$/.exec(length.trim())?.groups?.pixels;

  if (inPixels !== undefined) {
    return Number(inPixels);
  }

  const inRem = /^calc\((?<rem>-?[\d.]+)rem \* var\(--mantine-scale\)\)$/.exec(length.trim())?.groups?.rem;

  if (inRem !== undefined) {
    return Number(inRem) * 16;
  }

  throw new Error(`Not a length this test reads: ${length}`);
}

/**
 * The value of each `property` a rule's declarations set.
 */
function declared(declarations: string, property: string): string[] {
  return declarations
    .split(";")
    .map(declaration => declaration.split(":"))
    .filter(([name]) => name?.trim() === property)
    .map(([, value]) => value?.trim() ?? "");
}

/**
 * The declarations of each rule of `stylesheet` whose selector list ends in `selector`: what
 * stands between a rule's last `{` and its `}`, so a rule nested in a layer is read as one.
 */
function rulesEndingIn(stylesheet: string, selector: string): string[] {
  return stylesheet
    .split("}")
    .map(rule => rule.split("{"))
    .filter(parts => parts.at(-2)?.trim().endsWith(selector))
    .map(parts => parts.at(-1) ?? "");
}

/**
 * The focus mark Mantine draws around a focused button, outside its border box.
 */
function focusRing() {
  const stylesheet = readFileSync(createRequire(import.meta.url).resolve("@mantine/core/styles.css"), "utf-8");
  const [rule = ""] = rulesEndingIn(stylesheet, ".mantine-focus-auto:focus-visible");
  const [outline = ""] = declared(rule, "outline");
  const [offset = ""] = declared(rule, "outline-offset");
  const [width = ""] = outline.split(" ", 1);

  return { width: pixels(width), offset: pixels(offset) };
}

/**
 * Each gap ledger's stylesheet sets between the loader row's line and its retry, in pixels.
 */
function loaderRowGaps(): number[] {
  const stylesheet = readFileSync(join(import.meta.dirname, "styles.css"), "utf-8");

  return rulesEndingIn(stylesheet, ".ledger-loader-row-content")
    .flatMap(rule => declared(rule, "gap"))
    .map(gap => pixels(gap));
}
