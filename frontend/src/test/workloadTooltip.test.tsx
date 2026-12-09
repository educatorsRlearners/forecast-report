import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WORKLOAD_LEGEND, WORKLOAD_TIP_WIDTH, WorkloadChip } from "../components/LevelChip";
import { Tooltip } from "../ui";
import { assertNoBannedWords } from "../wording/bannedWords";
import { axeViolations } from "./axe";
import { json, mockApi, renderApp } from "./harness";

// #195: the Weekly hours chip explains its band on hover.
afterEach(() => vi.unstubAllGlobals());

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
      "not_reported Not reported (n/a): No approved baseline this week, so no hours to count.",
    ]);
    for (const { label, text } of WORKLOAD_LEGEND) assertNoBannedWords(`${label} ${text}`);
  });
});

describe("tooltip width cap", () => {
  const capOf = async (props: { maxWidth?: number }) => {
    const user = userEvent.setup();
    render(
      <Tooltip content="A sentence." className="tag level-chip" {...props}>
        Chip
      </Tooltip>,
    );
    await user.hover(screen.getByText("Chip"));
    return (await screen.findByRole("tooltip")).style.maxWidth;
  };

  it("caps at the given maxWidth", async () => {
    expect(await capOf({ maxWidth: 220 })).toBe("220px");
  });

  it("caps at 320 px without a maxWidth", async () => {
    expect(await capOf({})).toBe("320px");
  });

  it("caps at the viewport less 8 px each side when that is narrower", async () => {
    vi.stubGlobal("innerWidth", 200);
    expect(await capOf({ maxWidth: 220 })).toBe("184px");
  });

  it("gives the Weekly hours tooltip a 220 px cap", async () => {
    const user = userEvent.setup();
    render(<WorkloadChip band="not_reported" hours={null} tooltip />);
    await user.hover(screen.getByText("Not reported", { exact: false }));
    expect(WORKLOAD_TIP_WIDTH).toBe(220);
    expect((await screen.findByRole("tooltip")).style.maxWidth).toBe("220px");
  });
});

describe("workload tooltip in the class view", () => {
  const student = (id: string, name: string, score: number) => ({
    studentId: id, displayName: name, score, band: { label: "0-59", lower: 0, upper: 59 }, movement: "same band",
    forecast: { state: "available", label: "x", message: null, caption: "x" },
    level: { key: "priority_support", label: "Priority support", code: "- -" }, focusArea: null,
    workload: { hours: null, band: "not_reported" }, approval: "none",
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
