import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LEVEL_LEGEND, LevelChip, WORKLOAD_LEGEND, WorkloadChip } from "../components/LevelChip";
import { assertNoBannedWords } from "../wording/bannedWords";
import { axeViolations } from "./axe";
import { json, mockApi, renderApp } from "./harness";

afterEach(() => vi.unstubAllGlobals());

describe("level tooltip", () => {
  it.each(LEVEL_LEGEND)("shows the legend rule on hover for $level.label", async ({ level, text }) => {
    const user = userEvent.setup();
    render(<LevelChip level={level} />);
    const chip = screen.getByText(level.label).closest(".level-chip") as HTMLElement;
    await user.hover(chip);
    const tip = await screen.findByRole("tooltip");
    expect(tip).toHaveTextContent(text);
    expect(tip.textContent).toBe(text);
    expect(chip).toHaveAttribute("aria-describedby", tip.id);
    expect(chip).not.toHaveAttribute("title");
    expect(chip).not.toHaveAttribute("tabindex");
    expect(chip).toHaveTextContent(`${level.label} (${level.code})`);
    assertNoBannedWords(tip.textContent ?? "");
    await user.unhover(chip);
    await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
    expect(chip).not.toHaveAttribute("aria-describedby");
  });

  it("shows no tooltip for No level", async () => {
    const user = userEvent.setup();
    render(<LevelChip level={null} />);
    await user.hover(screen.getByText("No level"));
    await new Promise((r) => setTimeout(r, 500));
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("stays open while the pointer is on the tooltip, closes when it leaves both", async () => {
    const user = userEvent.setup();
    render(<LevelChip level={LEVEL_LEGEND[3].level} />);
    const chip = screen.getByText("Priority support").closest(".level-chip") as HTMLElement;
    await user.hover(chip);
    const tip = await screen.findByRole("tooltip");
    await user.unhover(chip);
    await user.hover(tip);
    await new Promise((r) => setTimeout(r, 400));
    expect(screen.getByRole("tooltip")).toBeVisible();
    await user.unhover(tip);
    await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
  });

  it("closes when the pointer moves elsewhere even if no leave event fired", async () => {
    const user = userEvent.setup();
    render(<LevelChip level={LEVEL_LEGEND[1].level} />);
    await user.hover(screen.getByText("Check-in could help"));
    await screen.findByRole("tooltip");
    fireEvent.mouseMove(document.body);
    await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
  });

  it("closes on Escape without moving focus or reaching other handlers", async () => {
    const user = userEvent.setup();
    const outer = vi.fn();
    render(
      // eslint-disable-next-line jsx-a11y/no-static-element-interactions
      <div onKeyDown={outer}>
        <button type="button">Before</button>
        <LevelChip level={LEVEL_LEGEND[0].level} />
      </div>,
    );
    screen.getByRole("button", { name: "Before" }).focus();
    await user.hover(screen.getByText("On track"));
    await screen.findByRole("tooltip");
    expect(await axeViolations()).toEqual([]);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(screen.getByRole("button", { name: "Before" })).toHaveFocus();
    expect(outer).not.toHaveBeenCalled();
  });

  it("is one tab stop when focusable, opening on focus and closing on blur or Escape", async () => {
    const user = userEvent.setup();
    render(
      <>
        <LevelChip level={LEVEL_LEGEND[2].level} focusable />
        <button type="button">After</button>
      </>,
    );
    await user.tab();
    const chip = screen.getByText("Support recommended").closest(".level-chip") as HTMLElement;
    expect(chip).toHaveFocus();
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Two factors need support.");
    expect(await axeViolations()).toEqual([]);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(chip).toHaveFocus();
    await user.tab({ shift: true });
    await user.tab();
    await screen.findByRole("tooltip");
    await user.tab();
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(screen.getByRole("button", { name: "After" })).toHaveFocus();
  });
});

describe("workload tooltip", () => {
  const chipFor = (label: string) => screen.getByText(label, { exact: false }).closest(".level-chip") as HTMLElement;

  it.each(WORKLOAD_LEGEND)("shows the band's sentence on hover for $label, and closes on Escape", async ({ key, label, code, text }) => {
    const user = userEvent.setup();
    render(<WorkloadChip band={key} hours={null} tooltip />);
    const chip = chipFor(label);
    expect(chip).toHaveTextContent(`${label} (${code})`);
    expect(chip).toHaveClass("tag", "level-chip");
    expect(chip).not.toHaveAttribute("tabindex");
    expect(chip).not.toHaveAttribute("role");
    await user.hover(chip);
    const tip = await screen.findByRole("tooltip");
    expect(tip.textContent).toBe(text);
    expect(chip).toHaveAttribute("aria-describedby", tip.id);
    expect(await axeViolations()).toEqual([]);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(chip).not.toHaveAttribute("aria-describedby");
  });

  it("gives the same sentence with or without hours", async () => {
    const user = userEvent.setup();
    render(
      <>
        <WorkloadChip band="could_help" hours={52} tooltip />
        <WorkloadChip band="could_help" hours={null} tooltip />
      </>,
    );
    const [withHours, without] = screen.getAllByText(/Could help/).map((el) => el.closest(".level-chip") as HTMLElement);
    expect(withHours).toHaveTextContent("52 h, Could help (avg)");
    for (const chip of [withHours, without]) {
      await user.hover(chip);
      expect((await screen.findByRole("tooltip")).textContent).toBe(WORKLOAD_LEGEND.find((e) => e.key === "could_help")!.text);
      await user.keyboard("{Escape}");
    }
  });

  it("falls back to Not reported, with its tone and sentence, for an unknown band", async () => {
    const user = userEvent.setup();
    render(<WorkloadChip band="something_else" hours={null} tooltip />);
    const chip = chipFor("Not reported");
    expect(chip).toHaveTextContent("Not reported (n/a)");
    expect(chip).toHaveClass("level-none");
    await user.hover(chip);
    expect((await screen.findByRole("tooltip")).textContent).toBe(WORKLOAD_LEGEND.find((e) => e.key === "not_reported")!.text);
  });

  it("shows no tooltip unless asked to", async () => {
    const user = userEvent.setup();
    render(<WorkloadChip band="needs_support" hours={null} />);
    await user.hover(chipFor("Needs support"));
    await new Promise((r) => setTimeout(r, 500));
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("keeps the labels and codes, in order, and uses no banned wording", () => {
    expect(WORKLOAD_LEGEND.map((e) => `${e.key} ${e.label} (${e.code}): ${e.text}`)).toEqual([
      "on_track On track (+): Under 50 hours in the week.",
      "could_help Could help (avg): 50 hours or more in the week, but under 60.",
      "needs_support Needs support (-): 60 hours or more in the week.",
      "not_reported Not reported (n/a): No approved baseline for this week, so there are no hours to count.",
    ]);
    for (const { label, text } of WORKLOAD_LEGEND) assertNoBannedWords(`${label} ${text}`);
  });
});

describe("level tooltip in the screens", () => {
  const LEVEL = { key: "priority_support", label: "Priority support", code: "- -" };
  const student = (id: string, name: string, score: number) => ({
    studentId: id, displayName: name, score, band: { label: "0-59", lower: 0, upper: 59 }, movement: "same band",
    forecast: { state: "available", label: "x", message: null, caption: "x" }, level: LEVEL, focusArea: null,
    workload: { hours: null, band: "not_reported" }, approval: "none",
  });
  it("adds no tab stops to the class view table and opens on hover", async () => {
    mockApi(undefined, async (url) => {
      if (/^\/classes\/c1\/students$/.test(url.pathname)) return json({ classId: "c1", week: 11, students: [student("a", "Ann", 50), student("b", "Bo", 40)] });
      return undefined;
    });
    const user = userEvent.setup();
    renderApp("/app/instructor/class?class=c1&week=11", { token: "i1" });
    const table = await screen.findByRole("table", { name: /every student/ });
    const chips = Array.from(table.querySelectorAll<HTMLElement>(".level-priority_support"));
    expect(chips).toHaveLength(2);
    expect(chips.filter((c) => c.tabIndex >= 0)).toHaveLength(0);
    await user.hover(chips[0]);
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Three or more factors need support.");
    await user.click(screen.getByRole("button", { name: "Score" }));
    await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
    expect(within(table).queryByRole("tooltip")).toBeNull();
  });

  it("adds no workload tab stops, opens a Weekly hours tooltip on hover, and closes it after sorting by any column", async () => {
    const rows = [
      { ...student("a", "Ann", 50), workload: { hours: 52, band: "could_help" } },
      { ...student("b", "Bo", 40), workload: { hours: 61, band: "needs_support" } },
      student("c", "Cy", 30),
    ];
    mockApi(undefined, async (url) => {
      if (/^\/classes\/c1\/students$/.test(url.pathname)) return json({ classId: "c1", week: 11, students: rows });
      return undefined;
    });
    const user = userEvent.setup();
    renderApp("/app/instructor/class?class=c1&week=11", { token: "i1" });
    const table = await screen.findByRole("table", { name: /every student/ });
    const workload = within(table).getAllByText(/Could help|Needs support|Not reported/).map((el) => el.closest(".level-chip") as HTMLElement);
    expect(workload).toHaveLength(3);
    for (const chip of workload) {
      expect(chip).not.toHaveAttribute("tabindex");
      expect(chip).not.toHaveAttribute("role");
    }
    const could = WORKLOAD_LEGEND.find((e) => e.key === "could_help")!.text;
    for (const header of ["Student", "Score", "Band", "Support level", "Weekly hours"]) {
      const ann = within(screen.getByRole("row", { name: /Ann/ })).getByText(/52 h, Could help/).closest(".level-chip") as HTMLElement;
      await user.hover(ann);
      expect((await screen.findByRole("tooltip")).textContent).toBe(could);
      expect(ann).toHaveAttribute("aria-describedby");
      await user.click(within(table).getByRole("button", { name: new RegExp(`^${header}`) }));
      await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull(), { timeout: 2000 });
    }
  });
});
