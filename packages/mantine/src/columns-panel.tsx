import type { PopoverProps } from "@mantine/core";
import type { ColumnPinningPosition, RowData } from "@tanstack/react-table";
import type { CSSProperties, ReactElement, ReactNode } from "react";

import type { ColumnZone } from "./column-order";
import type { DataTableIcons } from "./icons";
import type { DataTableLabels } from "./labels";
import type { Column, TableInstance } from "./types";

/**
 * `DataTable.ColumnsPanel` — one surface for every column-layout decision: order (drag),
 * visibility, pinning, width, and grouping. It replaces the per-column header menu, whose
 * "hide column" item was a trap door — a hidden column took its own menu with it.
 *
 * Trigger-agnostic by construction. `children` IS the trigger and the panel opens from it in a
 * Popover; with no children the panel renders bare, so a drawer, a sidebar, or a settings page
 * hosts it just as well. Bare is the primary shape — the rest of the compound family
 * (`.Search` / `.Pagination` / `.SelectionBar`) is bare content the page places, too.
 *
 * Presentation contract (docs/columns.md): at rest a row is identity — checkbox and name — plus
 * dimmed marks only where the layout deviates from default (captions over pinned zones and what one of
 * them has no room to hold, an overridden width, a grouped column, a dimmed hidden name). The machinery — drag handle, width
 * field, pin segment, group toggle — surfaces on the hovered or keyboard-focused row and stays
 * inline where hover does not exist. The reveal is stylesheet-only: every control is always in
 * the DOM and the accessibility tree.
 */
import { DragDropProvider } from "@dnd-kit/react";
import { useSortable } from "@dnd-kit/react/sortable";
import {
  ActionIcon,
  Button,
  Center,
  Checkbox,
  Group,
  NumberInput,
  Popover,
  ScrollArea,
  SegmentedControl,
  Text,
  Tooltip,
  useProps,
  VisuallyHidden
} from "@mantine/core";
import clsx from "clsx";

import { columnEnableResizing, columnHeaderText, isInjectedColumn, rawColumnSizing } from "./build-columns";
import { getOrderableZoneColumns, getZoneLeafColumns, isColumnOrderingEnabled } from "./column-order";
import { useColumnsPanelDrag } from "./columns-panel-drag";
import { DragInstructions, DragLiveRegion } from "./drag-announcer";
import { SORTABLE_TRANSITION } from "./drag-preset";
import { resolveIcons } from "./icons";
import { resolveLabels } from "./labels";
import { useReleasedColumns } from "./released-columns";
import { DEFAULT_SIZE, MIN_TARGET_SIZE, SIZES } from "./size";

export interface DataTableColumnsPanelProps<TData extends RowData> {
  table: TableInstance<TData>;
  /**
   * The control that opens the panel, wrapped as the Popover target — a button, an icon in a
   * header cell, anything. Omitted: the panel renders bare for a drawer, a sidebar, or a page
   * of its own.
   */
  children?: ReactElement;
  /**
   * Forwarded to the Popover; only meaningful alongside a trigger.
   */
  popoverProps?: Omit<PopoverProps, "children">;
  /**
   * Content at the end of the columns' list, scrolling with it: a host's own rows, such as columns
   * it names and does not offer.
   */
  listFooter?: ReactNode;
  labels?: Partial<DataTableLabels>;
  icons?: Partial<DataTableIcons>;
  className?: string;
  style?: CSSProperties;
}

interface ColumnsPanelZone<TData extends RowData> {
  id: ColumnZone;
  columns: Array<Column<TData, unknown>>;
  /**
   * The zone's listed columns a drag moves, in display order.
   */
  orderable: Array<Column<TData, unknown>>;
}

const COLUMN_ZONES: readonly ColumnZone[] = ["start", "center", "end"];

/**
 * Leaf columns per zone — hidden ones included (bringing them back is what the panel is for) and
 * ledger's injected columns excluded (they can never be reordered, hidden, or unpinned). The
 * order is TanStack's: a pinned zone reads its `columnPinning` array, the center reads
 * `columnOrder`.
 */
function resolveZones<TData extends RowData>(table: TableInstance<TData>): Array<ColumnsPanelZone<TData>> {
  const listed = (column: Column<TData, unknown>) => !isInjectedColumn(column.id) && column.columnDef.meta?.columnsPanel !== false;

  return COLUMN_ZONES.map(zone => {
    return {
      id: zone,
      columns: getZoneLeafColumns(table, zone).filter(column => listed(column)),
      orderable: getOrderableZoneColumns(table, zone).filter(column => listed(column))
    };
  });
}

/**
 * The pinned zones caption themselves — the zone's pin glyph beside its name, the same pair the
 * row's pin segments speak; the center is the default territory and stays unlabeled.
 */
const zoneCaptions = {
  start: {
    label: "pinnedStart",
    icon: "pinStart"
  },
  end: {
    label: "pinnedEnd",
    icon: "pinEnd"
  }
} satisfies Partial<Record<ColumnZone, { label: keyof DataTableLabels; icon: keyof DataTableIcons }>>;

interface ZoneCaptionProps {
  zone: keyof typeof zoneCaptions;
  labels: Required<DataTableLabels>;
  icons: DataTableIcons;
}

function ZoneCaption({
  zone,
  labels,
  icons
}: ZoneCaptionProps) {
  const caption = zoneCaptions[zone];
  const Glyph = icons[caption.icon];

  // A ledger-owned div, not <Text>: the host may load Mantine's stylesheet unlayered, where the
  // Text reset (`padding: 0` on its <p>) beats anything the ledger layer declares — the caption's
  // box, type, and color all live in the stylesheet instead.
  return (
    <div className="ledger-columns-panel-zone-label">
      <Glyph size={12} />
      {labels[caption.label]}
    </div>
  );
}

/**
 * The three-state position control, one segment per TanStack `ColumnPinningPosition`. `key`
 * addresses both registries — the icon slots are named for their label keys. `value` stands in
 * for the position inside the SegmentedControl, whose values must be strings ("center" is the
 * zone name for TanStack's `false`).
 */
const pinSegments: Array<{
  position: ColumnPinningPosition;
  value: "start" | "center" | "end";
  key: "pinStart" | "unpin" | "pinEnd";
}> = [
  {
    position: "start",
    value: "start",
    key: "pinStart"
  },
  {
    position: false,
    value: "center",
    key: "unpin"
  },
  {
    position: "end",
    value: "end",
    key: "pinEnd"
  }
];

/**
 * The width field's own width: room for a four-character word in a full-width script — the
 * longest placeholder the shipped locales say ("适应内容") — or a five-digit width, beside the
 * field's padding and its steppers. Counted in the theme's extra-small type, the size the field
 * is drawn at, so a host that scales its type scales the field with it.
 */
const widthFieldWidth = "calc(var(--mantine-font-size-xs) * 4 + 2.25rem * var(--mantine-scale, 1))";

const columnsPanelDefaultProps = {} satisfies Partial<DataTableColumnsPanelProps<RowData>>;

export function DataTableColumnsPanel<TData extends RowData>(props: DataTableColumnsPanelProps<TData>) {
  const {
    table,
    children,
    popoverProps,
    listFooter,
    labels,
    icons,
    className,
    style
  } = useProps("DataTableColumnsPanel", columnsPanelDefaultProps, props);

  const content = (
    <ColumnsPanelContent
      className={className}
      icons={resolveIcons(icons)}
      labels={resolveLabels(labels)}
      listFooter={listFooter}
      style={style}
      table={table}
    />
  );

  if (!children) {
    return content;
  }

  // 360 fits the widest row a column can ask for — handle, checkbox, a comfortable title, and
  // the revealed toolbar — so the default never squeezes; `popoverProps` tunes it for column
  // sets that need less or titles that need more.
  return (
    <Popover position="bottom-end" shadow="md" width={360} {...popoverProps}>
      <Popover.Target>{children}</Popover.Target>

      {/* A dropdown grows without bound, so it gets a definite cap here and the panel's own list
          becomes the scroller; p={0} because the panel brings its own padding. */}
      <Popover.Dropdown display="flex" mah="60vh" p={0}>
        {content}
      </Popover.Dropdown>
    </Popover>
  );
}

interface ReleasedNoteProps<TData extends RowData> {
  columns: Array<Column<TData, unknown>>;
  table: TableInstance<TData>;
  labels: Required<DataTableLabels>;
}

/**
 * What a pinned zone says of the columns in it that the table has no room to hold: they stand among the
 * pinned ones, and scroll all the same. It is said aloud as it changes, since who pins one by the keyboard
 * may not see the table: so the line stands, empty, before there is anything to say.
 */
function ReleasedNote<TData extends RowData>({
  columns,
  table,
  labels
}: ReleasedNoteProps<TData>) {
  const released = useReleasedColumns(table);
  const names = columns.filter(({ id }) => released.includes(id)).map(column => columnHeaderText(column));

  return (
    <div className="ledger-columns-panel-zone-note" role="status">
      {names.length > 0 && labels.releasedColumns(names)}
    </div>
  );
}

interface ColumnsPanelContentProps<TData extends RowData> {
  table: TableInstance<TData>;
  labels: Required<DataTableLabels>;
  icons: DataTableIcons;
  listFooter?: ReactNode;
  className?: string;
  style?: CSSProperties;
}

/**
 * A zone's rows. `instructionsId` names the grips' keyboard model where columns are ordered here,
 * and is `null` where they are not.
 */
function renderZoneItems<TData extends RowData>(
  zone: ColumnsPanelZone<TData>,
  instructionsId: string | null,
  table: TableInstance<TData>,
  labels: Required<DataTableLabels>,
  icons: DataTableIcons
) {
  return zone.columns.map(column => {
    const index = zone.orderable.findIndex(candidate => candidate.id === column.id);

    if (instructionsId !== null && index !== -1) {
      return (
        <SortableColumnsPanelItem
          key={column.id}
          column={column}
          dragDisabled={zone.orderable.length <= 1}
          icons={icons}
          index={index}
          instructionsId={instructionsId}
          labels={labels}
          table={table}
          zone={zone.id}
        />
      );
    }

    return (
      <ColumnsPanelItemContent
        key={column.id}
        column={column}
        icons={icons}
        labels={labels}
        table={table}
      />
    );
  });
}

function ColumnsPanelContent<TData extends RowData>({
  table,
  labels,
  icons,
  listFooter,
  className,
  style
}: ColumnsPanelContentProps<TData>) {
  const zones = resolveZones(table);
  // The header drag's own rule (`isColumnOrderingEnabled`); that hook carries the dev warning.
  const orderable = isColumnOrderingEnabled(table);
  const drag = useColumnsPanelDrag(
    table,
    labels,
    zones.map(zone => {
      return { zone: zone.id, columns: zone.orderable };
    })
  );

  const handleReset = () => {
    // Exactly the layout set `persistState` persists by default (docs/state.md). Each reset
    // targets `table.initialState`, which useDataTable seeds from the `defaultX` options — so
    // this restores the application's declared layout, not merely an empty one.
    table.resetColumnOrder();
    table.resetColumnVisibility();
    table.resetColumnPinning();
    table.resetColumnSizing();
  };

  return (
    <DragDropProvider {...drag.providerProps}>
      <div className={clsx("ledger-columns-panel", className)} style={style}>
        {orderable && (
          <>
            <DragLiveRegion announcer={drag.announcer} />
            <DragInstructions id={drag.instructionsId} labels={labels} />
          </>
        )}

        <Group className="ledger-columns-panel-header" gap="xs" justify="space-between" wrap="nowrap">
          <Text fw={600} size="sm">
            {labels.columnsPanel}
          </Text>

          <Button
            color="gray"
            leftSection={<icons.resetColumns size={14} />}
            mih={MIN_TARGET_SIZE}
            size="compact-xs"
            variant="subtle"
            onClick={handleReset}
          >
            {labels.resetColumns}
          </Button>
        </Group>

        {/* The bar the tables scroll by (`BodyScroller`): the host's theme gives both their thumb. */}
        <ScrollArea
          className="ledger-columns-panel-list"
          scrollbars="y"
          styles={{ scrollbar: { backgroundColor: "transparent" } }}
          type="hover"
        >
          {zones
            .filter(zone => zone.columns.length > 0)
            .map(zone => (
              <div key={zone.id} className="ledger-columns-panel-zone" data-pinned={zone.id !== "center" || undefined}>
                {zone.id !== "center" && <ZoneCaption icons={icons} labels={labels} zone={zone.id} />}
                {renderZoneItems(zone, orderable ? drag.instructionsId : null, table, labels, icons)}
                {zone.id !== "center" && <ReleasedNote columns={zone.columns} labels={labels} table={table} />}
              </div>
            ))}

          {listFooter}
        </ScrollArea>
      </div>
    </DragDropProvider>
  );
}

interface SortableColumnsPanelItemProps<TData extends RowData> {
  column: Column<TData, unknown>;
  table: TableInstance<TData>;
  labels: Required<DataTableLabels>;
  icons: DataTableIcons;
  index: number;
  zone: ColumnZone;
  dragDisabled: boolean;
  instructionsId: string;
}

function SortableColumnsPanelItem<TData extends RowData>({
  column,
  table,
  labels,
  icons,
  index,
  zone,
  dragDisabled,
  instructionsId
}: SortableColumnsPanelItemProps<TData>) {
  // `type`/`accept` both carry the zone, so a column only ever sorts among its own kind: moving
  // between zones is what the pin controls are for, and an empty zone has no drop target anyway.
  const {
    ref,
    handleRef,
    isDragging
  } = useSortable({
    id: column.id,
    index,
    group: zone,
    type: zone,
    accept: zone,
    disabled: dragDisabled,
    transition: SORTABLE_TRANSITION
  });

  return (
    <ColumnsPanelItemContent
      column={column}
      icons={icons}
      labels={labels}
      table={table}
      sortable={{
        itemRef: ref,
        handleRef,
        isDragging,
        disabled: dragDisabled,
        instructionsId
      }}
    />
  );
}

/**
 * What a row that sorts hands its content: its own element's ref, its grip's, and how the grip
 * drags.
 */
interface ColumnsPanelItemSortable {
  itemRef: (element: HTMLElement | null) => void;
  handleRef: (element: HTMLElement | null) => void;
  isDragging: boolean;
  /**
   * A lone column's grip: held, but dragging nowhere.
   */
  disabled: boolean;
  instructionsId: string;
}

interface ColumnsPanelItemContentProps<TData extends RowData> {
  column: Column<TData, unknown>;
  table: TableInstance<TData>;
  labels: Required<DataTableLabels>;
  icons: DataTableIcons;
  /**
   * Absent for a column that keeps its slot: it has no grip.
   */
  sortable?: ColumnsPanelItemSortable;
}

function ColumnsPanelItemContent<TData extends RowData>({
  column,
  table,
  labels,
  icons,
  sortable
}: ColumnsPanelItemContentProps<TData>) {
  const title = columnHeaderText(column);
  const grouped = column.getIsGrouped();
  const canPin = column.getCanPin();
  // Ledger's own gate — the TanStack `columnResizingFeature` (and `getCanResize`) is unregistered.
  const canResize
    = table.options.meta?.ledger?.enableColumnResizing === true
      && columnEnableResizing(column.columnDef) !== false;
  const canGroup = table.options.enableGrouping === true && column.getCanGroup();
  // Read through the slice atom, not `table.state`: `.state` exists only on the hook's wrapper,
  // while a panel hosted in a header cell receives the core instance — atoms live on both.
  const width = table.atoms.columnSizing.get()[column.id];

  return (
    <Group
      ref={sortable?.itemRef}
      className="ledger-columns-panel-item"
      data-dragging={sortable?.isDragging === true || undefined}
      data-hidden={!column.getIsVisible() || undefined}
      gap="xs"
      wrap="nowrap"
    >
      {sortable !== undefined && <ColumnGrip icons={icons} labels={labels} sortable={sortable} title={title} />}

      {/* miw={0} is load-bearing: a flex item defaults to `min-width: auto`, so the nowrap title
          would set an unshrinkable floor — long names would shove the rest of the row instead of
          ellipsing. The tooltip rides `wrapperProps` because Checkbox forwards bare props to its
          INPUT, and a title there would only answer on the box, never on the truncated text. */}
      <Checkbox
        checked={column.getIsVisible()}
        classNames={{ labelWrapper: "ledger-columns-panel-label" }}
        disabled={!column.getCanHide()}
        flex={1}
        label={title}
        miw={0}
        // The box of a table at its default size, as the panel's other controls are.
        size={SIZES[DEFAULT_SIZE].control}
        wrapperProps={{ title }}
        onChange={event => column.toggleVisibility(event.currentTarget.checked)}
      />

      {/* Rest-state marks for the two deviations the zone captions cannot carry. The toolbar
          covers them while revealed, and the touch stylesheet drops them outright — there the
          real controls sit inline and already say the same thing. */}
      {(grouped || width !== undefined) && (
        <div className="ledger-columns-panel-indicators">
          {grouped && <icons.groupByColumn size={12} />}
          {/* lh=1 collapses the line box onto the digits, so flex centering lands the mark on the
              row's true midline instead of the taller line box's. */}
          {width !== undefined && <Text lh={1} size="xs">{`${width}px`}</Text>}
        </div>
      )}

      {(canResize || canGroup || canPin) && (
        <div className="ledger-columns-panel-controls">
          {canResize && <ColumnWidthField column={column} labels={labels} table={table} width={width} />}
          {canGroup && <GroupToggle column={column} grouped={grouped} icons={icons} labels={labels} />}
          {canPin && <PinControl column={column} icons={icons} labels={labels} />}
        </div>
      )}
    </Group>
  );
}

interface ColumnGripProps {
  title: string;
  labels: Required<DataTableLabels>;
  icons: DataTableIcons;
  sortable: ColumnsPanelItemSortable;
}

/**
 * The grip a column is dragged or lifted by, named for the column it moves.
 */
function ColumnGrip({
  title,
  labels,
  icons,
  sortable
}: ColumnGripProps) {
  return (
    <ActionIcon
      ref={sortable.handleRef}
      aria-describedby={sortable.disabled ? undefined : sortable.instructionsId}
      aria-disabled={sortable.disabled || undefined}
      aria-label={labels.reorderItem(title)}
      aria-pressed={sortable.isDragging || undefined}
      aria-roledescription={labels.dragRoleDescription}
      className="ledger-columns-panel-handle"
      color="gray"
      size={MIN_TARGET_SIZE}
      // Inline: Mantine's button ships an unlayered `cursor: pointer`, which beats any
      // cursor the stylesheet's layer could give the grip (docs/styling.md).
      style={{ cursor: sortable.disabled ? "default" : sortable.isDragging ? "grabbing" : "grab" }}
      variant="subtle"
    >
      <icons.reorderColumn size={14} />
    </ActionIcon>
  );
}

interface ColumnWidthFieldProps<TData extends RowData> {
  column: Column<TData, unknown>;
  table: TableInstance<TData>;
  labels: Required<DataTableLabels>;
  /**
   * The column's `columnSizing` override, absent where it has none.
   */
  width: number | undefined;
}

/**
 * The keyboard's route to a column's width: the field holding its `columnSizing` override.
 */
function ColumnWidthField<TData extends RowData>({
  column,
  table,
  labels,
  width
}: ColumnWidthFieldProps<TData>) {
  // The field holds the OVERRIDE; empty falls back to whatever the definition prescribes — fitting
  // the content under `meta.autosize`, else the author's `size`, else growing where none is
  // declared. The placeholder shows that fallback rather than a blanket "auto", which would
  // misdescribe every column that declares a size or fits its content.
  // Author sizing comes from the RAW registry, never `columnDef.size`: TanStack merges its
  // `size: 150` default into every resolved definition, which would make "unsized"
  // unrepresentable (docs/sizing.md).
  const declaredWidth = rawColumnSizing(column.columnDef)?.size ?? table.options.defaultColumn?.size;
  const placeholder = column.columnDef.meta?.autosize === true
    ? labels.columnWidthFit
    : declaredWidth === undefined ? labels.columnWidthAuto : String(declaredWidth);

  const handleChange = (value: number | string) => {
    table.setColumnSizing(previous => {
      // Cleared: drop the entry entirely rather than zeroing it — the same move the resize drag
      // makes on Escape (use-column-resize.ts), and the only state the width engine reads as
      // "no override" (docs/sizing.md).
      if (value === "") {
        const { [column.id]: _dropped, ...rest } = previous;

        return rest;
      }

      return { ...previous, [column.id]: Number(value) };
    });
  };

  // startValue mirrors the placeholder: stepping an empty field materializes the declared width
  // as the override and counts on from there, instead of jumping to minSize the way the default
  // (0, clamped) would.
  return (
    <NumberInput
      aria-label={labels.columnWidth}
      classNames={{ input: "ledger-columns-panel-width-input" }}
      max={column.columnDef.maxSize}
      min={column.columnDef.minSize}
      placeholder={placeholder}
      size="xs"
      startValue={declaredWidth}
      step={10}
      value={width ?? ""}
      w={widthFieldWidth}
      onChange={handleChange}
    />
  );
}

interface GroupToggleProps<TData extends RowData> {
  column: Column<TData, unknown>;
  grouped: boolean;
  labels: Required<DataTableLabels>;
  icons: DataTableIcons;
}

/**
 * The toggle that groups the rows by a column, or stops grouping by it.
 */
function GroupToggle<TData extends RowData>({
  column,
  grouped,
  labels,
  icons
}: GroupToggleProps<TData>) {
  const label = grouped ? labels.ungroupColumn : labels.groupByColumn;

  return (
    <Tooltip label={label} openDelay={500}>
      <ActionIcon
        aria-label={label}
        aria-pressed={grouped}
        size="input-xs"
        variant={grouped ? "light" : "subtle"}
        onClick={() => column.toggleGrouping()}
      >
        <icons.groupByColumn />
      </ActionIcon>
    </Tooltip>
  );
}

interface PinControlProps<TData extends RowData> {
  column: Column<TData, unknown>;
  labels: Required<DataTableLabels>;
  icons: DataTableIcons;
}

/**
 * Where a column is pinned, as one radio group, not three toggle buttons: the pin state is a
 * single choice of position, and the selected segment says which without a tooltip. Each glyph
 * rides a <Center> (Mantine's own recipe for icon segments): left inline, the svg would sit on the
 * text baseline and hang above the segment's midline by the descender's height. The label key
 * serves twice — the visually hidden accessible name and the Tooltip label.
 */
function PinControl<TData extends RowData>({
  column,
  labels,
  icons
}: PinControlProps<TData>) {
  const pinned = column.getIsPinned();

  return (
    <SegmentedControl
      size="xs"
      value={pinSegments.find(segment => segment.position === pinned)?.value ?? "center"}
      data={pinSegments.map(({ value, key }) => {
        const Glyph = icons[key];

        return {
          value,
          label: (
            <Tooltip label={labels[key]} openDelay={500}>
              {/* h=18: the 14px glyph alone would size the control at 26px next to the width
                  input's 30 — 18 plus the segment's own chrome lands both at 30. */}
              <Center h={18}>
                <Glyph size={14} />
                <VisuallyHidden>{labels[key]}</VisuallyHidden>
              </Center>
            </Tooltip>
          )
        };
      })}
      onChange={value => {
        column.pin(pinSegments.find(segment => segment.value === value)?.position ?? false);
      }}
    />
  );
}
