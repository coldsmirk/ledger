import type { MantineSize } from "@mantine/core";

import type { Product } from "../data";

import { createColumnHelper, DataTable } from "@coldsmirk/ledger-mantine";
import { Badge, Group, SegmentedControl, Switch } from "@mantine/core";
import { useMemo, useState } from "react";

import { makeProducts } from "../data";
import { useCopy, useLang } from "../i18n";

const copy = {
  en: {
    name: "Product",
    spec: "Spec",
    warehouse: "Bin",
    price: "Price",
    stock: "Stock",
    status: "Status",
    listed: "On sale",
    delisted: "Delisted",
    borders: "Borders",
    frame: "Frame + rows",
    grid: "Grid (spreadsheet)",
    horizontal: "Row lines only",
    rounded: "Rounded",
    closingLine: "Closing line",
    striped: "Stripes",
    hover: "Hover",
    size: "Size",
    rowHeight: "Row height",
    rowHeightAuto: "Auto",
    loading: "Loading",
    empty: "No data",
    tintedHeader: "Tinted header",
    showHeader: "Show header"
  },
  zh: {
    name: "品名",
    spec: "规格",
    warehouse: "仓位",
    price: "单价",
    stock: "库存",
    status: "状态",
    listed: "在售",
    delisted: "下架",
    borders: "边框",
    frame: "外框 + 横线",
    grid: "网格（电子表格）",
    horizontal: "纯横线",
    rounded: "圆角",
    closingLine: "收口线",
    striped: "斑马纹",
    hover: "悬停高亮",
    size: "尺寸",
    rowHeight: "行高",
    rowHeightAuto: "自动",
    loading: "加载中",
    empty: "空数据",
    tintedHeader: "表头底色",
    showHeader: "显示表头"
  }
};

type AppearanceCopy = typeof copy.en;

const helper = createColumnHelper<Product>();

/* The five sizes, as the segmented control offers them. */
const SIZES: MantineSize[] = ["xs", "sm", "md", "lg", "xl"];

/* Explicit row-height presets (`auto` lets `size` govern row height through padding). */
const ROW_HEIGHTS = ["auto", "32", "40", "48"] as const;

type RowHeightChoice = (typeof ROW_HEIGHTS)[number];

/* The three border shapes, expressed by the Mantine border props. */
type BorderPreset = "frame" | "grid" | "horizontal";

/**
 * Everything the bar sets about the table's look and state.
 */
interface Appearance {
  borders: BorderPreset;
  rounded: boolean;
  closingLine: boolean;
  striped: boolean;
  hover: boolean;
  size: MantineSize;
  rowHeight: RowHeightChoice;
  loading: boolean;
  empty: boolean;
  tintedHeader: boolean;
  showHeader: boolean;
}

/**
 * The settings a switch turns on and off; each is labelled by the copy entry of its own name.
 */
type AppearanceSwitch = "rounded" | "closingLine" | "striped" | "hover" | "loading" | "empty" | "tintedHeader" | "showHeader";

const INITIAL_APPEARANCE: Appearance = {
  borders: "frame",
  rounded: true,
  closingLine: false,
  striped: false,
  hover: true,
  size: "sm",
  rowHeight: "auto",
  loading: false,
  empty: false,
  tintedHeader: false,
  showHeader: true
};

/* The switches of the look, before the size controls, and of the state, after them. */
const LOOK_SWITCHES: AppearanceSwitch[] = ["rounded", "closingLine", "striped", "hover"];
const STATE_SWITCHES: AppearanceSwitch[] = ["loading", "empty", "tintedHeader", "showHeader"];

/**
 * The product columns the demo draws: text, numbers aligned to the end, and a status badge.
 */
function productColumns(t: AppearanceCopy) {
  return [
    helper.accessor("sku", { header: "SKU", size: 120 }),
    helper.accessor("name", { header: t.name, size: 180 }),
    helper.accessor("spec", { header: t.spec, size: 110 }),
    helper.accessor("warehouse", { header: t.warehouse, size: 100 }),
    helper.accessor("price", {
      header: t.price,
      size: 120,
      cell: context => context.getValue().toFixed(2),
      meta: { align: "end" }
    }),
    helper.accessor("stock", {
      header: t.stock,
      size: 100,
      meta: { align: "end" }
    }),
    helper.accessor("listed", {
      header: t.status,
      size: 100,
      cell: context => (
        <Badge color={context.getValue() ? "teal" : "gray"} size="sm" variant="light">
          {context.getValue() ? t.listed : t.delisted}
        </Badge>
      )
    })
  ];
}

interface AppearanceControlsProps {
  appearance: Appearance;
  onChange: (change: Partial<Appearance>) => void;
}

/**
 * The bar above the table: the border shape, the look's switches, the size and the row height,
 * then the state's switches.
 */
function AppearanceControls({ appearance, onChange }: AppearanceControlsProps) {
  const t = useCopy(copy);

  const switches = (keys: AppearanceSwitch[]) => keys.map(key => (
    <Switch
      key={key}
      checked={appearance[key]}
      label={t[key]}
      size="xs"
      onChange={event => onChange({ [key]: event.currentTarget.checked })}
    />
  ));

  return (
    <Group gap="lg">
      <SegmentedControl
        aria-label={t.borders}
        role="radiogroup"
        size="xs"
        value={appearance.borders}
        data={[
          { value: "frame", label: t.frame },
          { value: "grid", label: t.grid },
          { value: "horizontal", label: t.horizontal }
        ]}
        onChange={value => onChange({ borders: value as BorderPreset })}
      />

      {switches(LOOK_SWITCHES)}

      <SegmentedControl
        aria-label={t.size}
        data={SIZES}
        role="radiogroup"
        size="xs"
        value={appearance.size}
        onChange={value => onChange({ size: value as MantineSize })}
      />

      <SegmentedControl
        aria-label={t.rowHeight}
        role="radiogroup"
        size="xs"
        value={appearance.rowHeight}
        data={ROW_HEIGHTS.map(choice => {
          return {
            value: choice,
            label: choice === "auto" ? t.rowHeightAuto : `${choice}px`
          };
        })}
        onChange={value => onChange({ rowHeight: value as RowHeightChoice })}
      />

      {switches(STATE_SWITCHES)}
    </Group>
  );
}

export function AppearanceDemo() {
  const t = useCopy(copy);
  const { lang } = useLang();
  const data = useMemo(() => makeProducts(lang, 40), [lang]);
  const columns = useMemo(() => productColumns(t), [t]);
  const [appearance, setAppearance] = useState(INITIAL_APPEARANCE);

  return (
    <>
      <AppearanceControls
        appearance={appearance}
        onChange={change => setAppearance(previous => { return { ...previous, ...change }; })}
      />

      <DataTable
        tabularNums
        // The header tint has no prop by design (it would not match Mantine's own bare
        // `<thead>`); it is a CSS variable an application sets, reached here through the
        // Styles API's root slot. See app.css.
        classNames={{ root: appearance.tintedHeader ? "app-tinted-header" : "" }}
        columns={columns}
        data={appearance.empty ? [] : data}
        flex={1}
        getRowId={product => product.id}
        highlightOnHover={appearance.hover}
        loading={appearance.loading}
        mih={0}
        radius={appearance.rounded ? "md" : undefined}
        rowHeight={appearance.rowHeight === "auto" ? undefined : Number(appearance.rowHeight)}
        size={appearance.size}
        striped={appearance.striped}
        withBottomBorder={appearance.closingLine}
        withColumnBorders={appearance.borders === "grid"}
        withColumnHeaders={appearance.showHeader}
        withTableBorder={appearance.borders !== "horizontal"}
      />
    </>
  );
}
