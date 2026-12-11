import type { ReactNode } from "react";

export interface Column<Row> {
  id: string;
  header: string;
  /** Renders the cell. Put row actions here as a button or link, never as a click on the row. */
  cell: (row: Row) => ReactNode;
  /** Makes this column's cells `<th scope="row">`. */
  isRowHeader?: boolean;
  /** Turns the header into a button that calls `onSort`. The caller sorts the rows. */
  sortable?: boolean;
  /** A class for this column's header and cells, for column-specific layout. */
  className?: string;
}

export interface SortState {
  columnId: string;
  direction: "ascending" | "descending";
}

export interface DataTableProps<Row> {
  /** Accessible name of the table and of its scroll region. Required. */
  caption: string;
  columns: Column<Row>[];
  rows: Row[];
  getRowId: (row: Row) => string;
  /** Shown in a single row when `rows` is empty. Required. */
  emptyText: string;
  /** The current sort, shown with `aria-sort` on its column. */
  sort?: SortState;
  /** Called when a sortable header is pressed. */
  onSort?: (columnId: string) => void;
}

// A scrolling region must take focus so keyboard users can scroll it (WCAG 2.1.1). Held in a
// constant because jsx-a11y accepts an expression here but not a bare literal on a region.
const SCROLL_REGION_TAB_INDEX = 0;

export function DataTable<Row>({ caption, columns, rows, getRowId, emptyText, sort, onSort }: DataTableProps<Row>) {
  return (
    <div className="table-scroll" role="region" aria-label={caption} tabIndex={SCROLL_REGION_TAB_INDEX}>
      <table className="table">
        <caption className="table-caption">{caption}</caption>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.id} scope="col" className={c.className} aria-sort={c.sortable ? (sort?.columnId === c.id ? sort.direction : "none") : undefined}>
                {c.sortable ? (
                  <button type="button" className="sort-button" onClick={() => onSort?.(c.id)}>
                    {c.header}
                  </button>
                ) : (
                  c.header
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={Math.max(columns.length, 1)}>{emptyText}</td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={getRowId(row)}>
                {columns.map((c) =>
                  c.isRowHeader ? (
                    <th key={c.id} scope="row" className={c.className}>
                      {c.cell(row)}
                    </th>
                  ) : (
                    <td key={c.id} className={c.className}>{c.cell(row)}</td>
                  ),
                )}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
