import type { TableFactory, TableProps } from "@mantine/core";

import type { StylesAnswer } from "./use-styles-revision";

/**
 * What Mantine's `Table` dresses the body's rows and cells in: its own classes, and whatever the theme has for
 * a `Table`'s (`theme.components.Table`). Resolved once for the table, so that a row and a cell are drawn as
 * the elements they are, `<tr>` and `<td>`: through `Table.Tr` and `Table.Td` each of them looks up the theme
 * and sorts its props from some seventy style props of its own, which was two fifths of the script of a mount.
 *
 * Mantine's components draw a row or a cell still where there is something for them to do: the host's
 * `rowProps` or `cellProps`, which may carry style props, or what the theme has for `Table.Tr` or `Table.Td`.
 */
import { Table as MantineTable, useMantineTheme, useProps, useStyles } from "@mantine/core";
import clsx from "clsx";
import { useMemo } from "react";

import { useStylesRevision } from "./use-styles-revision";

/**
 * What the parts are dressed in, beneath what ledger puts on them: `null` for one the theme has something for,
 * which Mantine's component draws.
 */
export interface TableParts {
  row: StylesAnswer | null;
  cell: StylesAnswer | null;
}

const PARTS = ["tr", "td"] as const;

/**
 * The parts of the table drawn with `tableProps`, of one identity for as long as they are dressed alike.
 */
export function useTableParts(tableProps: TableProps): TableParts {
  const { components } = useMantineTheme();
  const props = useProps("Table", null, tableProps);
  const getStyles = useStylesRevision<TableFactory>(
    useStyles<TableFactory>({
      name: "Table",
      classes: MantineTable.classes as Record<string, string>,
      props,
      classNames: props.classNames,
      styles: props.styles,
      unstyled: props.unstyled,
      attributes: props.attributes,
      rootSelector: "table"
    }),
    PARTS
  );
  const themesRow = components.TableTr !== undefined;
  const themesCell = components.TableTd !== undefined;

  return useMemo(
    () => {
      return {
        row: themesRow ? null : getStyles("tr"),
        cell: themesCell ? null : getStyles("td")
      };
    },
    [getStyles, themesRow, themesCell]
  );
}

/**
 * `props` for the element of a part dressed as `part` says.
 */
export function dressed<Props extends object>(part: StylesAnswer, props: Props & Partial<StylesAnswer>): Props & StylesAnswer {
  return {
    ...part,
    ...props,
    className: clsx(part.className, props.className),
    style: { ...part.style, ...props.style }
  };
}
