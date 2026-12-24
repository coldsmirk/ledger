/**
 * What the browser tests wait by (`*.browser.test.tsx`). No part of the package.
 */
import { act } from "@testing-library/react";

/**
 * The next `count` frames, each drawn, and with it all that React draws for what came of it. A table hears
 * of its size from an observer, once the frame's own callbacks are done; left to itself, React draws what
 * is set there in a task of its own, before which a busy machine lets several frames pass.
 */
export async function frames(count: number): Promise<void> {
  for (let frame = 0; frame < count; frame += 1) {
    await act(async () => {
      await new Promise(resolve => {
        requestAnimationFrame(resolve);
      });
      // A task past the frame, so past its observers.
      await new Promise(resolve => {
        setTimeout(resolve, 0);
      });
    });
  }
}

/**
 * `read`, taken anew after each frame: what `expect.poll` waits by, where how many frames a thing takes is not
 * for the test to say. Read by the clock alone, a table lays itself out without a frame being drawn, and
 * WebKit lets more than a second pass before it tells the observers of that.
 */
export function afterEachFrame<Read>(read: () => Read): () => Promise<Read> {
  return async () => {
    await frames(1);

    return read();
  };
}
