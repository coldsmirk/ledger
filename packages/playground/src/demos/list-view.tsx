import type { Cell, Row, SortingState, TableInstance } from "@coldsmirk/ledger-mantine";
import type { ComboboxItem } from "@mantine/core";

import type { Person } from "../data";

import { DataTable, flexRender, isInjectedColumn, useDataTable } from "@coldsmirk/ledger-mantine";
import { Box, Button, Group, SegmentedControl, Select, Slider, Stack, Text, VisuallyHidden } from "@mantine/core";
import { useElementSize } from "@mantine/hooks";
import { useCallback, useMemo, useState } from "react";

import { makePeople } from "../data";
import { useCopy, useLang } from "../i18n";
import { usePersonColumns } from "./columns";

const copy = {
  en: {
    view: "View",
    byRoom: "By room",
    table: "Table",
    list: "List",
    paneWidth: "Pane width",
    order: "Order",
    asGiven: "As given",
    ascending: (column: string) => `${column}, ascending`,
    descending: (column: string) => `${column}, descending`,
    selectAll: "Select all",
    clear: "Clear",
    selected: (count: number) => `${count} selected`
  },
  zh: {
    view: "视图",
    byRoom: "随宽度",
    table: "表格",
    list: "列表",
    paneWidth: "面板宽度",
    order: "排序",
    asGiven: "原始顺序",
    ascending: (column: string) => `${column}，升序`,
    descending: (column: string) => `${column}，降序`,
    selectAll: "全选",
    clear: "清除",
    selected: (count: number) => `已选 ${count} 项`
  }
};

/**
 * The room a table needs: narrower than this, the directory is read as a list.
 */
const TABLE_MIN_ROOM = 560;

type ViewChoice = "room" | "table" | "list";

/**
 * The columns whose values do not say what they are by themselves: their column's name stands before them,
 * and they are never cut.
 */
const FIGURES = new Set(["age", "balance", "joinedAt"]);

/**
 * A value of the second line, whole where it stands, or cut where it is words that begin the line. Its
 * column's name is always heard.
 */
function Value({ cell, leading }: { cell: Cell<Person, unknown>; leading: boolean }) {
  const figure = FIGURES.has(cell.column.id);
  const name = `${String(cell.column.columnDef.header)} `;

  return (
    <Box
      component="span"
      style={leading && !figure
        ? {
            minWidth: 0,
            overflow: "hidden",
            textOverflow: "ellipsis"
          }
        : { flex: "none" }}
    >
      {figure ? name : <VisuallyHidden>{name}</VisuallyHidden>}
      {flexRender(cell.column.columnDef.cell, cell.getContext())}
    </Box>
  );
}

/**
 * One person in two lines: who, and their state at the end of the first; what tells them from the next
 * on the second, each as its column draws it, in the order and visibility the reader arranged. The second
 * line wraps and is one line high, so what does not fit is not drawn, and nothing is measured.
 */
function PersonLines({ row }: { row: Row<Person> }) {
  const cells = row.getVisibleCells().filter(cell => !isInjectedColumn(cell.column.id));
  const status = cells.find(cell => cell.column.id === "status");
  const [first, ...rest] = cells.filter(cell => cell !== status);

  return (
    <Stack gap={2}>
      <Group justify="space-between" wrap="nowrap">
        <Text truncate fw={500} size="sm">
          {first && flexRender(first.column.columnDef.cell, first.getContext())}
        </Text>

        {status && flexRender(status.column.columnDef.cell, status.getContext())}
      </Group>

      <Group
        c="dimmed"
        fz="xs"
        gap="xs"
        h="1lh"
        style={{ overflow: "hidden", whiteSpace: "nowrap" }}
      >
        {rest.map((cell, index) => <Value key={cell.id} cell={cell} leading={index === 0} />)}
      </Group>
    </Stack>
  );
}

/**
 * What a press on a column's head does, offered where a list has no head.
 */
function OrderControl({ table }: { table: TableInstance<Person> }) {
  const t = useCopy(copy);
  const [sort] = table.state.sorting;
  const data: ComboboxItem[] = [
    { value: "", label: t.asGiven },
    ...table.getAllLeafColumns()
      .filter(column => column.getCanSort())
      .flatMap(column => {
        const name = String(column.columnDef.header);

        return [
          { value: `${column.id}:asc`, label: t.ascending(name) },
          { value: `${column.id}:desc`, label: t.descending(name) }
        ];
      })
  ];

  return (
    <Select
      aria-label={t.order}
      data={data}
      size="xs"
      value={sort ? `${sort.id}:${sort.desc ? "desc" : "asc"}` : ""}
      w={200}
      onChange={value => {
        const [id, direction] = (value ?? "").split(":");
        const next: SortingState = id ? [{ id, desc: direction === "desc" }] : [];

        table.setSorting(next);
      }}
    />
  );
}

/**
 * The bar above a list: the order, which a list has no head to say, and the choosing of all.
 */
function ListTools({ table }: { table: TableInstance<Person> }) {
  const t = useCopy(copy);
  const selected = table.getSelectedRowModel().rows.length;

  return (
    <Group gap="sm">
      <OrderControl table={table} />

      <Button size="compact-xs" variant="subtle" onClick={() => table.toggleAllRowsSelected(true)}>
        {t.selectAll}
      </Button>

      {selected > 0 && (
        <>
          <Text size="sm">{t.selected(selected)}</Text>

          <Button size="compact-xs" variant="subtle" onClick={() => table.resetRowSelection()}>
            {t.clear}
          </Button>
        </>
      )}
    </Group>
  );
}

/**
 * A staff directory in a pane of any width: a table where there is room, a list where there is not,
 * or whichever the reader chooses. The width read is the pane's, never the table's own.
 */
export function ListViewDemo() {
  const t = useCopy(copy);
  const { lang } = useLang();
  const data = useMemo(() => makePeople(lang, 300), [lang]);
  const columns = usePersonColumns();
  const [choice, setChoice] = useState<ViewChoice>("room");
  const [paneWidth, setPaneWidth] = useState(900);
  const { ref, width } = useElementSize();
  const listView = choice === "list" || (choice === "room" && width > 0 && width < TABLE_MIN_ROOM);
  const renderListRow = useCallback((row: Row<Person>) => <PersonLines row={row} />, []);

  const table = useDataTable({
    data,
    columns,
    getRowId: person => person.id,
    getRowLabel: row => row.original.name,
    enableRowSelection: true,
    enableActiveRow: true,
    enableColumnOrdering: true
  });

  return (
    <Stack
      gap="xs"
      style={{
        flex: 1,
        minHeight: 0
      }}
    >
      <Group gap="md">
        <SegmentedControl
          aria-label={t.view}
          role="radiogroup"
          size="xs"
          value={choice}
          data={[
            { value: "room", label: t.byRoom },
            { value: "table", label: t.table },
            { value: "list", label: t.list }
          ]}
          onChange={value => setChoice(value as ViewChoice)}
        />

        <Slider
          aria-label={t.paneWidth}
          label={value => `${value}px`}
          max={1100}
          min={320}
          step={10}
          value={paneWidth}
          w={220}
          onChange={setPaneWidth}
        />

        <DataTable.ColumnsPanel table={table}>
          <Button size="compact-xs" variant="default">
            {lang === "zh" ? "列设置" : "Columns"}
          </Button>
        </DataTable.ColumnsPanel>
      </Group>

      {listView && <ListTools table={table} />}

      <Box
        ref={ref}
        maw={paneWidth}
        w="100%"
        style={{
          flex: 1,
          minHeight: 0,
          display: "flex",
          flexDirection: "column"
        }}
      >
        <DataTable
          highlightOnHover
          virtualizedRows
          withTableBorder
          flex={1}
          listView={listView}
          mih={0}
          renderListRow={renderListRow}
          rowHeight={listView ? 52 : undefined}
          table={table}
        />
      </Box>
    </Stack>
  );
}
