// Sealed shared config (github.com/coldsmirk/canon): React rules on, `lib` for the strict
// publishable package.json checks, plus ledger's own layers over non-test sources: the size of a
// module and of a function in the published package, and the browser floor in every package.
// CSS is linted separately by Stylelint (see stylelint.config.ts).
import type { Linter } from "eslint";

import { defineEslintConfig } from "@coldsmirk/eslint-config";
import compat from "eslint-plugin-compat";

import { BROWSER_FLOOR_CONFIG_PATH } from "./browser-floor";

const BROWSER_SOURCE_FILES = ["packages/*/src/**/*.{ts,tsx}"];
const BROWSER_SOURCE_IGNORES = ["packages/*/src/**/*.test.{ts,tsx}"];
const PACKAGE_SOURCE_FILES = ["packages/mantine/src/**/*.{ts,tsx}"];
const PACKAGE_SOURCE_IGNORES = ["packages/mantine/src/**/*.test.{ts,tsx}"];

const ledgerConfigs: readonly Linter.Config[] = [
  {
    // A module holds one concern and a function takes one job: past these sizes either is cut
    // along what it holds, never allowed away in a file or on a line.
    name: "ledger/size",
    files: PACKAGE_SOURCE_FILES,
    ignores: PACKAGE_SOURCE_IGNORES,
    rules: {
      "max-lines": [
        "error",
        {
          max: 800,
          skipBlankLines: true,
          skipComments: true
        }
      ],
      "max-lines-per-function": [
        "error",
        {
          max: 100,
          skipBlankLines: true,
          skipComments: true,
          IIFEs: true
        }
      ],
      "@eslint-community/eslint-comments/no-restricted-disable": ["error", "max-lines", "max-lines-per-function"]
    }
  },
  {
    name: "ledger/browser-floor-compat",
    files: BROWSER_SOURCE_FILES,
    ignores: BROWSER_SOURCE_IGNORES,
    plugins: {
      compat
    },
    settings: {
      browserslistOpts: {
        config: BROWSER_FLOOR_CONFIG_PATH
      }
    },
    rules: {
      "compat/compat": "error"
    }
  },
  {
    name: "ledger/browser-floor-unicorn",
    files: BROWSER_SOURCE_FILES,
    ignores: BROWSER_SOURCE_IGNORES,
    rules: {
      // `AbortSignal.any()` — Chrome/Edge 116, Safari/iOS 17.4.
      "unicorn/prefer-abort-signal-any": "off",
      // `AbortSignal.timeout()` — partial until Chrome/Edge 124 (aborts with AbortError before 124).
      "unicorn/prefer-abort-signal-timeout": "off",
      // `Array.fromAsync()` — Chrome/Edge 121.
      "unicorn/prefer-array-from-async": "off",
      // `Element.prototype.getHTML()` (Chrome/Edge 125, Safari/iOS 18) and `setHTML()` (unshipped).
      "unicorn/prefer-dom-node-html-methods": "off",
      // `Map.prototype.getOrInsertComputed()` — Chrome/Edge 145, Firefox 144, Safari/iOS 26.2.
      "unicorn/prefer-get-or-insert-computed": "off",
      // `Object.groupBy()` / `Map.groupBy()` — Chrome/Edge 117, Safari/iOS 17.4.
      "unicorn/prefer-group-by": "off",
      // `Iterator.prototype` helpers (`.map()`, `.filter()`, …) — Chrome/Edge 122, Firefox 131, Safari/iOS 18.4.
      "unicorn/prefer-iterator-helpers": "off",
      // `Iterator.prototype.toArray()` — Chrome/Edge 122, Firefox 131, Safari/iOS 18.4.
      "unicorn/prefer-iterator-to-array": "off",
      // `Promise.try()` — Chrome/Edge 128, Firefox 134, Safari/iOS 18.2.
      "unicorn/prefer-promise-try": "off",
      // `Promise.withResolvers()` — Chrome/Edge 119, Safari/iOS 17.4.
      "unicorn/prefer-promise-with-resolvers": "off",
      // `Response.json()` — Safari/iOS 17.
      "unicorn/prefer-response-static-json": "off",
      // ES2025 `Set` methods (`union`, `intersection`, `difference`, …) — Chrome/Edge 122, Safari/iOS 17.
      "unicorn/prefer-set-methods": "off",
      // `URL.canParse()` — Chrome/Edge 120, Safari/iOS 17.
      "unicorn/prefer-url-can-parse": "off"
    }
  }
];

export default defineEslintConfig({ type: "lib", react: true }, ...ledgerConfigs);
