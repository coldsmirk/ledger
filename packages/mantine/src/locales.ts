/**
 * Locale presets for `DataTableLabels`. This module is also published as the "./locales"
 * subpath so applications can import a preset without touching the main entry:
 *
 * ```ts
 * import { zhCN } from "@coldsmirk/ledger-mantine/locales";
 * theme.components.DataTable = DataTable.extend({ defaultProps: { labels: zhCN } });
 * ```
 */
import type { DataTableLabels } from "./labels";

export const zhCN: Required<DataTableLabels> = {
  paginationSummary: (from, to, total) => `第 ${from}–${to} 条，共 ${total} 条`,
  rowsPerPage: "每页行数",
  firstPage: "第一页",
  previousPage: "上一页",
  nextPage: "下一页",
  lastPage: "最后一页",

  selectAllRows: "全选",
  selectRow: row => `选择“${row}”`,
  selectedCount: count => `已选 ${count} 项`,
  clearSelection: "清除选择",

  rows: "表格行",
  rowLabel: index => `第 ${index} 行`,

  rowNavigation: "使用方向键在行间移动",
  treeNavigation: "使用方向键在行间移动并展开或收起分支",
  currentRow: (row, index, count) => `${row}，第 ${index} 行，共 ${count} 行`,
  currentTreeRow: (row, level, posInSet, setSize) => `${row}，第 ${level} 级，第 ${posInSet} 项，共 ${setSize} 项`,

  expandRow: row => `展开“${row}”`,
  collapseRow: row => `收起“${row}”`,
  expandAll: "展开全部",
  collapseAll: "收起全部",

  columnsPanel: "列设置",
  resetColumns: "重置",
  pinStart: "固定到左侧",
  pinEnd: "固定到右侧",
  unpin: "取消固定",
  pinnedStart: "左侧固定",
  pinnedEnd: "右侧固定",
  releasedColumns: columns => `现在放不下“${columns.join("”“")}”，表格变宽后恢复固定`,
  groupByColumn: "按此列分组",
  ungroupColumn: "取消分组",
  columnWidth: "宽度",
  columnWidthAuto: "自适应",
  columnWidthFit: "适应内容",

  resizeColumn: "拖动调整列宽；双击自适应内容",

  reorderItem: item => `拖拽调整“${item}”的顺序`,

  dragRoleDescription: "可拖动项",
  reorderInstructions: "按空格键或回车键拿起，按方向键移动，再按空格键或回车键放下，按 Esc 键取消",
  reorderLifted: (item, position, count) => `已拿起“${item}”，位于第 ${position} 位，共 ${count} 项`,
  reorderMoved: (item, position, count) => `已将“${item}”移至第 ${position} 位，共 ${count} 项`,
  reorderDropped: (item, position, count) => `已放下“${item}”，现位于第 ${position} 位，共 ${count} 项`,
  reorderCanceled: (item, position) => `已取消移动，“${item}”已回到第 ${position} 位`,

  filterColumn: column => `筛选${column}`,
  clearFilter: "清除筛选",
  filterPlaceholder: "筛选…",
  filterRangeMin: "最小值",
  filterRangeMax: "最大值",
  previousMonth: "上个月",
  nextMonth: "下个月",
  previousYear: "上一年",
  nextYear: "下一年",
  previousDecade: "上一个十年",
  nextDecade: "下一个十年",

  searchPlaceholder: "搜索…",

  loading: "加载中",
  empty: "暂无数据",
  noResults: "没有匹配的记录",
  loadingMore: "加载更多",
  error: "数据加载失败",
  retry: "重试",
  loadMoreError: "加载更多失败",

  editColumn: column => `编辑${column}`,
  editPending: "保存中",

  rowOrderingUnavailable: "清除排序、筛选和分组后才能调整行顺序",
  rowReorderLifted: row => `已拿起“${row}”`,
  rowReorderTarget: (row, side) => side === "before"
    ? `“${row}”之前`
    : side === "inside"
      ? `移入“${row}”`
      : `“${row}”之后`,
  rowReorderToRoot: "移至顶层",
  rowReorderDropped: row => `已放下“${row}”`,
  rowReorderCanceled: "已取消移动"
};
