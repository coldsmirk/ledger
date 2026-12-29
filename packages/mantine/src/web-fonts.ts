/**
 * When web fonts have landed (docs/sizing.md#measured-widths), for what is measured of text: until its font
 * lands, a text is drawn in a fallback face and is the wrong width. The page's `document.fonts` tells of it by
 * an event, `loadingdone`, that WebKit does not fire. What every browser keeps is the promise of each font.
 */

/**
 * The web fonts some text has asked for and is drawn without. WebKit says of one that it failed (`error`) from
 * the moment its text is drawn in the fallback, which under `font-display: swap` is at once; what tells it from
 * one that did fail is its promise, which is not broken.
 */
function onTheirWay(): FontFace[] {
  // Absent outside browsers (jsdom); a typed `FontFaceSet` everywhere else.
  if (!("fonts" in document) || document.fonts.status !== "loading") {
    return [];
  }

  return [...document.fonts].filter(({ status }) => status === "loading" || status === "error");
}

/**
 * Has `landed` called once every web font that is on its way by now has landed or failed, together: a face
 * split by script comes in many pieces. Answers whether any is waited for, by this call or by one before it,
 * whose `landed` is then the one called.
 */
export type WebFontsWait = (landed: () => void) => boolean;

/**
 * The wait of one reader, which asks as often as it has read some text.
 */
export function createWebFontsWait(): WebFontsWait {
  // A font is waited for once: one that failed says so for good, and `document.fonts` may say for a moment
  // after the last has landed that some are loading.
  const awaited = new WeakSet<FontFace>();
  let waiting = false;

  return landed => {
    const fonts = waiting ? [] : onTheirWay().filter(font => !awaited.has(font));

    if (fonts.length === 0) {
      return waiting;
    }

    waiting = true;

    for (const font of fonts) {
      awaited.add(font);
    }

    void Promise.allSettled(fonts.map(font => font.loaded)).then(() => {
      waiting = false;
      landed();
    });

    return true;
  };
}
