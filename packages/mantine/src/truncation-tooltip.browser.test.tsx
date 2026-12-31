/**
 * What a tooltip says of a text that is cut, where cutting is the browser's (docs/columns.md#truncation-tooltips).
 */
import type { CSSProperties } from "react";

import type { ColumnDef } from "./types";

import { MantineProvider } from "@mantine/core";
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { DataTable } from "./data-table";
import { frames } from "./frames.testing";

import "@mantine/core/styles.css";
import "./styles.css";

interface Request {
  id: string;
  path: string;
}

const LONG = `/api/exams/${"0123456789".repeat(12)}/accommodation-requests`;

const columns: Array<ColumnDef<Request, any>> = [
  {
    accessorKey: "path",
    header: "Path",
    size: 200,
    maxSize: 200,
    meta: { truncate: true }
  }
];

function draw(path: string, place: CSSProperties = {}) {
  render(
    <MantineProvider>
      <div style={{
        position: "absolute",
        width: 200,
        ...place
      }}
      >
        <DataTable columns={columns} data={[{ id: "1", path }]} getRowId={({ id }) => id} />
      </div>
    </MantineProvider>
  );

  return document.querySelector<HTMLElement>(".ledger-cell [data-truncate]")!;
}

it("shows the whole of it within the page, though its cell stands at the page's edge", async () => {
  const cell = draw(LONG, { top: 100, right: 0 });

  await userEvent.hover(screen.getByRole("cell"));
  const tooltip = await screen.findByRole("tooltip");
  expect(tooltip.textContent).toBe(LONG);
  await frames(2);

  const box = tooltip.getBoundingClientRect();
  expect(box.left).toBeGreaterThanOrEqual(0);
  expect(box.right).toBeLessThanOrEqual(window.innerWidth);
  expect(box.width).toBe(480);
  expect(tooltip.scrollWidth).toBeLessThanOrEqual(tooltip.clientWidth);
  expect(box.bottom).toBeLessThanOrEqual(cell.getBoundingClientRect().top);
});

it("is as wide as a text that takes less than a line", async () => {
  draw("/api/exams/0123456789/seatings");

  await userEvent.hover(screen.getByRole("cell"));
  const tooltip = await screen.findByRole("tooltip");

  expect(tooltip.getBoundingClientRect().width).toBeLessThan(300);
});

it("is cut itself before it covers the page", async () => {
  draw("0123456789 ".repeat(2000), { top: 0 });

  await userEvent.hover(screen.getByRole("cell"));
  const tooltip = await screen.findByRole("tooltip");

  expect(tooltip.getBoundingClientRect().height).toBeLessThan(window.innerHeight * 0.75);
});

it("does not come where nothing is cut", async () => {
  draw("/api/exams");

  await userEvent.hover(screen.getByRole("cell"));
  await new Promise(resolve => {
    setTimeout(resolve, 800);
  });

  expect(document.querySelector("[role=tooltip]")).toBeNull();
});
