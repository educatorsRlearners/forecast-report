import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { StatusChip } from "../components/StatusChip";
import { DataTable, type Column } from "../ui";
import { axeViolations } from "./axe";

interface Row {
  id: string;
  name: string;
  status: string;
}
const rows: Row[] = [
  { id: "1", name: "Ada", status: "On track" },
  { id: "2", name: "Grace", status: "Needs attention" },
];
const onOpen = vi.fn();
const columns: Column<Row>[] = [
  { id: "name", header: "Name", isRowHeader: true, cell: (r) => r.name },
  { id: "status", header: "Status", cell: (r) => <StatusChip tone={r.id === "1" ? "accent" : "neutral"} label={r.status} /> },
  { id: "act", header: "Action", cell: (r) => <button onClick={() => onOpen(r.id)}>Open {r.name}</button> },
];

describe("DataTable", () => {
  it("renders a real table with caption, column headers and row headers; no axe violations", async () => {
    render(<DataTable caption="Students" columns={columns} rows={rows} getRowId={(r) => r.id} emptyText="No students" />);
    const table = screen.getByRole("table", { name: "Students" });
    expect(table.querySelector("caption")).toHaveTextContent("Students");
    expect(table.querySelector("thead")).toBeInTheDocument();
    const colHeaders = within(table).getAllByRole("columnheader");
    expect(colHeaders.map((h) => h.getAttribute("scope"))).toEqual(["col", "col", "col"]);
    const rowHeaders = within(table).getAllByRole("rowheader");
    expect(rowHeaders.map((h) => h.textContent)).toEqual(["Ada", "Grace"]);
    expect(rowHeaders[0]).toHaveAttribute("scope", "row");
    expect(await axeViolations()).toEqual([]);
  });

  it("shows tone as text, not colour alone", () => {
    render(<DataTable caption="Students" columns={columns} rows={rows} getRowId={(r) => r.id} emptyText="No students" />);
    expect(screen.getByText("On track")).toBeVisible();
    expect(screen.getByText("Needs attention")).toBeVisible();
  });

  it("reaches row actions with Tab, as buttons", async () => {
    const user = userEvent.setup();
    render(<DataTable caption="Students" columns={columns} rows={rows} getRowId={(r) => r.id} emptyText="No students" />);
    await user.tab(); // the scroll region
    await user.tab();
    expect(screen.getByRole("button", { name: "Open Ada" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(onOpen).toHaveBeenCalledWith("1");
    await user.tab();
    expect(screen.getByRole("button", { name: "Open Grace" })).toHaveFocus();
  });

  it("renders one visible empty-state row when rows is empty, no axe violations", async () => {
    render(<DataTable caption="Students" columns={columns} rows={[]} getRowId={(r) => r.id} emptyText="No students yet" />);
    const body = screen.getByRole("table").querySelector("tbody") as HTMLElement;
    expect(within(body).getAllByRole("row")).toHaveLength(1);
    expect(screen.getByText("No students yet")).toBeVisible();
    expect(screen.getByText("No students yet")).toHaveAttribute("colspan", "3");
    expect(await axeViolations()).toEqual([]);
  });

  it("puts a column's className on its header and every cell", () => {
    const classed: Column<Row>[] = [columns[0], { ...columns[1], className: "status-column" }];
    render(<DataTable caption="Students" columns={classed} rows={rows} getRowId={(r) => r.id} emptyText="x" />);
    expect(screen.getByRole("columnheader", { name: "Status" })).toHaveClass("status-column");
    expect(screen.getAllByRole("cell").filter((c) => c.classList.contains("status-column"))).toHaveLength(2);
    expect(screen.getByRole("columnheader", { name: "Name" })).not.toHaveAttribute("class");
  });

  it("scrolls inside a labelled, focusable region", () => {
    render(<DataTable caption="Students" columns={columns} rows={rows} getRowId={(r) => r.id} emptyText="x" />);
    const region = screen.getByRole("region", { name: "Students" });
    expect(region).toHaveAttribute("tabindex", "0");
    expect(region).toHaveClass("table-scroll");
    expect(region).toContainElement(screen.getByRole("table"));
  });

  it("makes a sortable header a button and marks the sorted column with aria-sort", async () => {
    const sortable: Column<Row>[] = [
      { id: "name", header: "Name", isRowHeader: true, sortable: true, cell: (r) => r.name },
      { id: "status", header: "Status", cell: (r) => r.status },
    ];
    const onSort = vi.fn();
    const user = userEvent.setup();
    render(
      <DataTable caption="Students" columns={sortable} rows={rows} getRowId={(r) => r.id} emptyText="x"
        sort={{ columnId: "name", direction: "descending" }} onSort={onSort} />,
    );
    const headers = screen.getAllByRole("columnheader");
    expect(headers[0]).toHaveAttribute("aria-sort", "descending");
    expect(headers[1]).not.toHaveAttribute("aria-sort");
    await user.tab(); // the scroll region
    await user.tab();
    expect(screen.getByRole("button", { name: "Name" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(onSort).toHaveBeenCalledWith("name");
    expect(screen.queryByRole("button", { name: "Status" })).toBeNull();
    expect(await axeViolations()).toEqual([]);
  });

  it("marks an unsorted sortable column as none", () => {
    const sortable: Column<Row>[] = [{ id: "name", header: "Name", sortable: true, cell: (r) => r.name }];
    render(<DataTable caption="Students" columns={sortable} rows={rows} getRowId={(r) => r.id} emptyText="x" />);
    expect(screen.getByRole("columnheader")).toHaveAttribute("aria-sort", "none");
  });

  it("is a type error to omit the caption or emptyText", () => {
    // @ts-expect-error the caption is required
    const a = <DataTable columns={columns} rows={[]} getRowId={(r: Row) => r.id} emptyText="x" />;
    // @ts-expect-error emptyText is required
    const b = <DataTable caption="c" columns={columns} rows={[]} getRowId={(r: Row) => r.id} />;
    expect([a, b]).toBeTruthy();
  });
});
