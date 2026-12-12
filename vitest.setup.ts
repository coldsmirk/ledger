import { vi } from "vitest";

import "@testing-library/jest-dom/vitest";

// Browser APIs Mantine components read that jsdom does not implement.
Object.defineProperty(globalThis, "matchMedia", {
  configurable: true,
  writable: true,
  value: (query: string) => {
    return {
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(() => false)
    };
  }
});

class ResizeObserverStub {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
}

vi.stubGlobal("ResizeObserver", ResizeObserverStub);

if (typeof HTMLElement !== "undefined") {
  HTMLElement.prototype.scrollIntoView = vi.fn();
}

// What dnd-kit's drags read that jsdom does not implement: pointer capture (without it a pointer
// drag is cancelled the moment it starts), hit-testing (nothing is laid out, so nothing is hit; a
// test that needs a hit stubs it on `document`), running animations, and intersection observation.
if (typeof Element !== "undefined") {
  Document.prototype.elementFromPoint = () => null;
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.getAnimations = () => [];
  Document.prototype.getAnimations = () => [];
}

const noEntries = (): IntersectionObserverEntry[] => [];

class IntersectionObserverStub {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
  takeRecords = vi.fn(noEntries);
}

vi.stubGlobal("IntersectionObserver", IntersectionObserverStub);
