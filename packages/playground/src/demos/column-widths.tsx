import type { LogEntry, Order, Region } from "../data";

import { createColumnHelper, DataTable } from "@coldsmirk/ledger-mantine";
import { Badge, Flex, Group, SegmentedControl, Switch, Text } from "@mantine/core";
import { useEffect, useMemo, useState } from "react";

import { makeLogs, makeOrders, makeRegions } from "../data";
import { useCopy, useLang } from "../i18n";

/**
 * One model of width, three tables that could not be less alike, in a frame whose width is yours to
 * change: a log whose message takes what the fitted columns leave, a report whose figures are never
 * cut and never stretched, and a list of orders whose words give way before the table scrolls.
 * A column wants a width — its `size`, or its content under `meta.autosize` — takes a share of the
 * room to spare (`meta.grow`, the table's `columnGrow`), and gives way where there is too little
 * (`meta.shrink`).
 */
const copy = {
  en: {
    table: "Table",
    frame: "Frame",
    tables: {
      log: "Log",
      report: "Report",
      orders: "Orders"
    },
    frames: {
      narrow: "Narrow",
      medium: "Medium",
      full: "Full"
    },
    live: "Live",
    notes: {
      log: "The message has no width, so it takes what the others leave. New lines come in at the head and no column moves under you.",
      report: "columnGrow={false}: every column is as wide as its figures and stays so. Narrow, the table scrolls; wide, it stops short.",
      orders: "The items and the note shrink before the table scrolls, the longest first; what is left over is shared by every column."
    },
    time: "Time",
    level: "Level",
    actor: "User",
    message: "Message",
    messageOf: (entry: LogEntry) => `${entry.action} · ${entry.target} · from ${entry.ip}`,
    region: "Region",
    month: (month: number) => `Month ${month}`,
    orderNo: "Order",
    customer: "Customer",
    items: "Items",
    note: "Note",
    noteOf: (order: Order): string => order.items.length > 2 ? "Leave at the reception, and call before you come" : "—",
    amount: "Amount"
  },
  zh: {
    table: "表格",
    frame: "宽度",
    tables: {
      log: "日志",
      report: "报表",
      orders: "订单"
    },
    frames: {
      narrow: "窄",
      medium: "中",
      full: "满"
    },
    live: "实时",
    notes: {
      log: "“内容”没有声明宽度，其余列留下的都归它。新的一行从顶部进来，列宽纹丝不动。",
      report: "columnGrow={false}：每一列只有数字那么宽，不再撑开。窄了横向滚动，宽了右侧留白。",
      orders: "“商品”和“备注”先让出宽度，最长的先截断，让到下限才横向滚动；有富余时各列平分。"
    },
    time: "时间",
    level: "级别",
    actor: "用户",
    message: "内容",
    messageOf: (entry: LogEntry) => `${entry.action} · ${entry.target} · 来自 ${entry.ip}`,
    region: "区域",
    month: (month: number) => `${month} 月`,
    orderNo: "单号",
    customer: "客户",
    items: "商品",
    note: "备注",
    noteOf: (order: Order): string => order.items.length > 2 ? "放在前台即可，来之前请先打个电话" : "—",
    amount: "金额"
  }
};

type WidthsCopy = typeof copy.en;

const FRAMES = {
  narrow: 480,
  medium: 820,
  full: "100%"
} as const;
const LEVEL_COLOR: Record<LogEntry["level"], string> = {
  info: "blue",
  warn: "yellow",
  error: "red"
};
const LOG_LINES = 40;

const logHelper = createColumnHelper<LogEntry>();
const reportHelper = createColumnHelper<Region>();
const orderHelper = createColumnHelper<Order>();

function logColumns(t: WidthsCopy) {
  return [
    logHelper.accessor("time", { header: t.time, meta: { autosize: true } }),
    logHelper.accessor("level", {
      header: t.level,
      cell: info => <Badge color={LEVEL_COLOR[info.getValue()]} size="sm" variant="light">{info.getValue()}</Badge>,
      meta: { autosize: true }
    }),
    logHelper.accessor("actor", { header: t.actor, meta: { autosize: true } }),
    // No `size` and no `autosize`: the column takes the room the others leave.
    logHelper.accessor(t.messageOf, {
      id: "message",
      header: t.message,
      minSize: 200,
      meta: { truncate: true }
    })
  ];
}

function reportColumns(t: WidthsCopy) {
  return [
    reportHelper.accessor("name", { header: t.region, meta: { autosize: true } }),
    ...Array.from({ length: 6 }, (_, month) => reportHelper.accessor(
      // Deterministic figures, a different one for each month.
      region => (region.revenue * (((month * 7) % 5) + 3)).toLocaleString("en-US"),
      {
        id: `month-${month + 1}`,
        header: t.month(month + 1),
        meta: { align: "end", autosize: true }
      }
    ))
  ];
}

function orderColumns(t: WidthsCopy) {
  return [
    orderHelper.accessor("orderNo", { header: t.orderNo, meta: { autosize: true } }),
    // Words, but short ones that name the row: never under 160 pixels of the longest.
    orderHelper.accessor("customer", {
      header: t.customer,
      meta: {
        truncate: true,
        autosize: true,
        shrink: true,
        minSizeFromContent: 160
      }
    }),
    orderHelper.accessor(order => order.items.map(item => item.product).join(", "), {
      id: "items",
      header: t.items,
      minSize: 120,
      meta: {
        truncate: true,
        autosize: true,
        shrink: true
      }
    }),
    // A `size` gives way as a fitted width does.
    orderHelper.accessor(t.noteOf, {
      id: "note",
      header: t.note,
      size: 240,
      minSize: 100,
      meta: { truncate: true, shrink: true }
    }),
    orderHelper.accessor("amount", {
      header: t.amount,
      cell: info => info.getValue().toFixed(2),
      meta: { align: "end", autosize: true }
    })
  ];
}

/**
 * The newest lines of a log, one more at the head every other second while `live`.
 */
function useLiveLog(live: boolean): LogEntry[] {
  const { lang } = useLang();
  const all = useMemo(() => makeLogs(lang, LOG_LINES * 20), [lang]);
  const [newest, setNewest] = useState(all.length - LOG_LINES);

  useEffect(() => {
    if (!live) {
      return;
    }

    const timer = setInterval(() => setNewest(before => before > 0 ? before - 1 : before), 2000);

    return () => clearInterval(timer);
  }, [live]);

  return useMemo(() => all.slice(newest, newest + LOG_LINES), [all, newest]);
}

function LogTable({ live }: { live: boolean }) {
  const t = useCopy(copy);
  const columns = useMemo(() => logColumns(t), [t]);

  return <DataTable withTableBorder columns={columns} data={useLiveLog(live)} getRowId={entry => entry.id} />;
}

function ReportTable() {
  const t = useCopy(copy);
  const { lang } = useLang();
  const columns = useMemo(() => reportColumns(t), [t]);
  const data = useMemo(() => makeRegions(lang).flatMap(region => region.children ?? [region]), [lang]);

  return (
    <DataTable
      tabularNums
      withColumnBorders
      withTableBorder
      columnGrow={false}
      columns={columns}
      data={data}
      getRowId={region => region.id}
    />
  );
}

function OrdersTable() {
  const t = useCopy(copy);
  const { lang } = useLang();
  const columns = useMemo(() => orderColumns(t), [t]);
  const data = useMemo(() => makeOrders(lang, 40), [lang]);

  return (
    <DataTable
      columnGrow
      enableColumnResizing
      tabularNums
      withTableBorder
      columns={columns}
      data={data}
      getRowId={order => order.id}
    />
  );
}

type TableId = keyof WidthsCopy["tables"];

type FrameId = keyof typeof FRAMES;

function optionsOf<Id extends string>(labels: Record<Id, string>): Array<{ value: Id; label: string }> {
  return (Object.entries(labels) as Array<[Id, string]>).map(([value, label]) => {
    return { value, label };
  });
}

export function ColumnWidthsDemo() {
  const t = useCopy(copy);
  const [table, setTable] = useState<TableId>("log");
  const [frame, setFrame] = useState<FrameId>("full");
  const [live, setLive] = useState(true);

  return (
    <>
      <Group gap="sm">
        <SegmentedControl<TableId> aria-label={t.table} data={optionsOf(t.tables)} size="xs" value={table} onChange={setTable} />
        <SegmentedControl<FrameId> aria-label={t.frame} data={optionsOf(t.frames)} size="xs" value={frame} onChange={setFrame} />
        {table === "log" && <Switch checked={live} label={t.live} size="xs" onChange={event => setLive(event.currentTarget.checked)} />}
      </Group>

      <Text c="dimmed" size="xs">{t.notes[table]}</Text>

      <Flex flex={1} maw="100%" mih={0} w={FRAMES[frame]}>
        {table === "log" && <LogTable live={live} />}
        {table === "report" && <ReportTable />}
        {table === "orders" && <OrdersTable />}
      </Flex>
    </>
  );
}
