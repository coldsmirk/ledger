import { fileURLToPath } from "node:url";

import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

const fromHere = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: {
    // Resolve workspace packages to their TypeScript sources so tests run against source
    // (fast, no build step) and share a single React instance. The subpath needs its own
    // entry — the bare alias matches exactly, and without it "./locales" would fall back to
    // the packed dist (stale or absent).
    alias: {
      "@coldsmirk/ledger-mantine/locales": fromHere("./packages/mantine/src/locales.ts"),
      "@coldsmirk/ledger-mantine": fromHere("./packages/mantine/src/index.ts")
    }
  },
  test: {
    globals: true,
    clearMocks: true,
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          environment: "jsdom",
          setupFiles: ["./vitest.setup.ts"],
          include: ["packages/*/src/**/*.test.{ts,tsx}"],
          exclude: ["**/*.browser.test.tsx", "**/node_modules/**"],
          // A whole table rendered in jsdom takes a second or two, and several of them on a loaded machine.
          testTimeout: 20_000
        }
      },
      {
        // What jsdom cannot say, since it lays nothing out: where a thing stands once it is drawn.
        extends: true,
        // Read before the first test: a dependency found while one runs has the page loaded anew under it.
        optimizeDeps: { entries: ["packages/*/src/**/*.browser.test.tsx"] },
        test: {
          name: "browser",
          include: ["packages/*/src/**/*.browser.test.tsx"],
          // Three engines at once share the machine, and what a test waits for comes when it gets to it.
          testTimeout: 30_000,
          expect: { poll: { timeout: 5000 } },
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            // Each engine scrolls to what is focused, and at what moment, by its own rules.
            instances: [{ browser: "chromium" }, { browser: "firefox" }, { browser: "webkit" }],
            viewport: { width: 1200, height: 700 },
            screenshotFailures: false
          }
        }
      }
    ]
  }
});
