import type { DragEndEvent, DragOverEvent, DragStartEvent } from "@dnd-kit/react";
import type { ReactNode } from "react";

import type { ColumnDef } from "./types";

import { MantineProvider } from "@mantine/core";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useColumnsPanelDrag } from "./columns-panel-drag";
import { defaultLabels } from "./labels";
import { useDataTable } from "./use-data-table";

interface Person {
  id: string;
  name: string;
  email: string;
  age: number;
}

const columns: Array<ColumnDef<Person, any>> = [
  { accessorKey: "name", header: "Name" },
  { accessorKey: "email", header: "Email" },
  { accessorKey: "age", header: "Age" }
];

function wrapper({ children }: { children: ReactNode }) {
  return <MantineProvider>{children}</MantineProvider>;
}

/**
 * The panel's drag over a table's center columns, driven by the events dnd-kit would hand it.
 */
function renderPanelDrag() {
  return renderHook(() => {
    const table = useDataTable({
      data: [],
      columns,
      getRowId: person => person.id,
      enableColumnOrdering: true
    });
    const drag = useColumnsPanelDrag(table, defaultLabels, [{ zone: "center", columns: table.getCenterLeafColumns() }]);

    return { table, drag };
  }, { wrapper });
}

function operation(source: string, target: string | null = null) {
  return { operation: { source: { id: source }, target: target === null ? null : { id: target } } };
}

const centerOrder = (result: ReturnType<typeof renderPanelDrag>["result"]) => result.current.table.getCenterLeafColumns().map(column => column.id);

describe("useColumnsPanelDrag", () => {
  it("commits the order the drag last showed, beside its new neighbour", () => {
    const { result } = renderPanelDrag();

    act(() => {
      result.current.drag.providerProps.onDragStart(operation("name") as unknown as DragStartEvent);
      result.current.drag.providerProps.onDragOver(operation("name", "age") as unknown as DragOverEvent);
      result.current.drag.providerProps.onDragEnd({ ...operation("name"), canceled: false } as unknown as DragEndEvent);
    });

    expect(centerOrder(result)).toEqual(["email", "age", "name"]);
  });

  it("commits nothing for a drag given up", () => {
    const { result } = renderPanelDrag();

    act(() => {
      result.current.drag.providerProps.onDragStart(operation("name") as unknown as DragStartEvent);
      result.current.drag.providerProps.onDragOver(operation("name", "age") as unknown as DragOverEvent);
      result.current.drag.providerProps.onDragEnd({ ...operation("name"), canceled: true } as unknown as DragEndEvent);
    });

    expect(centerOrder(result)).toEqual(["name", "email", "age"]);
    expect(document.body.dataset.ledgerDragging).toBeUndefined();
  });
});
