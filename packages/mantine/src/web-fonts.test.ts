/**
 * @vitest-environment jsdom
 */
import { expect, it, onTestFinished, vi } from "vitest";

import { createWebFontsWait } from "./web-fonts";

/**
 * A web font on its way, as `status` says it, until it lands or fails.
 */
function aFont(status: FontFaceLoadStatus = "loading") {
  const {
    promise: loaded,
    resolve: land,
    reject: fail
  } = Promise.withResolvers<void>();

  return {
    status,
    loaded,
    land,
    fail
  };
}

/**
 * The fonts of the page. jsdom has no `FontFaceSet`.
 */
function pageFonts(fonts: Array<ReturnType<typeof aFont>>, status: FontFaceSetLoadStatus = "loading"): void {
  Object.defineProperty(document, "fonts", { configurable: true, value: Object.assign(fonts, { status }) });
  onTestFinished(() => {
    Reflect.deleteProperty(document, "fonts");
  });
}

/**
 * Once every promise that is kept by now has been heard: a timer runs after them all.
 */
function settled(): Promise<void> {
  return new Promise(resolve => {
    setTimeout(resolve, 0);
  });
}

it("calls once all the fonts on their way have landed or failed, however often it was asked meanwhile", async () => {
  // WebKit says of one drawn in its fallback that it failed, before it has.
  const [latin, digits, cjk] = [aFont(), aFont("error"), aFont()];
  const wait = createWebFontsWait();
  const first = vi.fn();
  const second = vi.fn();

  pageFonts([latin, digits, cjk]);
  expect(wait(first)).toBe(true);
  expect(wait(second), "the wait under way answers for it").toBe(true);

  latin.land();
  digits.land();
  await settled();
  expect(first).not.toHaveBeenCalled();

  cjk.fail(new Error("not found"));
  await settled();
  expect(first).toHaveBeenCalledOnce();
  expect(second).not.toHaveBeenCalled();
});

it("waits for a font once, and for one that comes after it", async () => {
  const failed = aFont("error");
  const wait = createWebFontsWait();
  const landed = vi.fn();
  const fonts = [failed];

  pageFonts(fonts);
  wait(landed);
  failed.fail(new Error("not found"));
  await settled();
  // It says that it failed for good now.
  expect(wait(landed)).toBe(false);

  const next = aFont();

  fonts.push(next);
  expect(wait(landed)).toBe(true);
  next.land();
  await settled();
  expect(landed).toHaveBeenCalledTimes(2);
});

it("waits for none where none is on its way", () => {
  const wait = createWebFontsWait();
  const landed = vi.fn();

  expect(wait(landed), "a page with no fonts to tell of").toBe(false);
  pageFonts([aFont("unloaded"), aFont("loaded")]);
  expect(wait(landed), "none that some text asked for").toBe(false);
  pageFonts([aFont("error")], "loaded");
  expect(wait(landed), "one that failed before").toBe(false);
});
