import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LEVEL_LEGEND, LevelChip, WorkloadChip } from "../components/LevelChip";
import { Tooltip } from "../ui";

afterEach(() => vi.unstubAllGlobals());

describe("Tooltip width cap", () => {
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
});

// Stubbed layout for placement (#195): a 1100 x 800 viewport, the trigger in a cell near the right edge, so there
// is no room to its right, and the only spot is left of the cell, above or below its row. Level chips in the rows
// above and below sit to the left of the cell, ending at `blockerRight`, and workload chips sit directly above and
// below the trigger, so the spots above and below the chip itself are taken. The tooltip's text is 400 px long on
// one line and wraps into 20 px lines at narrower widths.
describe("Tooltip placement with minWidth", () => {
  type Box = { x: number; y: number; w: number; h: number };
  const TEXT_WIDTH = 400;
  const LINE = 20;
  const rect = ({ x, y, w, h }: Box) =>
    ({ x, y, left: x, top: y, right: x + w, bottom: y + h, width: w, height: h, toJSON: () => ({}) }) as DOMRect;
  const tipWidth = (tip: HTMLElement) =>
    tip.style.width ? parseFloat(tip.style.width) : Math.min(TEXT_WIDTH, parseFloat(tip.style.maxWidth));

  const placeAt = async (blockerRight: number, chip: ReactNode) => {
    vi.stubGlobal("innerWidth", 1100);
    vi.stubGlobal("innerHeight", 800);
    const boxes = new Map<Element, Box>();
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this.getAttribute("role") === "tooltip") return rect({ x: 0, y: 0, w: tipWidth(this), h: 0 });
      return rect(boxes.get(this) ?? { x: 0, y: 0, w: 0, h: 0 });
    });
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.getAttribute("role") === "tooltip" ? Math.ceil(TEXT_WIDTH / tipWidth(this)) * LINE : 0;
    });
    const user = userEvent.setup();
    render(
      <table>
        <tbody>
          <tr data-testid="above"><td><span className="level-chip" data-testid="level-above" /></td><td><span className="level-chip" data-testid="hours-above" /></td></tr>
          <tr data-testid="row"><td /><td data-testid="cell">{chip}</td></tr>
          <tr data-testid="below"><td><span className="level-chip" data-testid="level-below" /></td><td><span className="level-chip" data-testid="hours-below" /></td></tr>
        </tbody>
      </table>,
    );
    const trigger = screen.getByTestId("cell").querySelector(".level-chip") as HTMLElement;
    const at = (id: string, box: Box) => boxes.set(screen.getByTestId(id), box);
    at("row", { x: 0, y: 400, w: 1100, h: 46 });
    at("cell", { x: 800, y: 400, w: 150, h: 46 });
    boxes.set(trigger, { x: 810, y: 410, w: 90, h: 26 });
    at("level-above", { x: blockerRight - 100, y: 364, w: 100, h: 26 });
    at("level-below", { x: blockerRight - 100, y: 456, w: 100, h: 26 });
    at("hours-above", { x: 810, y: 364, w: 90, h: 26 });
    at("hours-below", { x: 810, y: 456, w: 90, h: 26 });
    await user.hover(trigger);
    const tip = await screen.findByRole("tooltip");
    return { width: parseFloat(tip.style.width), left: parseFloat(tip.style.left), top: parseFloat(tip.style.top) };
  };
  afterEach(() => vi.restoreAllMocks());
  // Below the chip, at full width: the fallback when no spot fits.
  const FALLBACK = { width: 220, left: 810, top: 436 + 4 };

  const workload = (props: { minWidth?: number }) => (
    <Tooltip content="A sentence." className="tag level-chip" maxWidth={220} {...props}>Chip</Tooltip>
  );

  it("shrinks a cramped spot beside the cell to between minWidth and maxWidth, and uses it", async () => {
    // At 220 px the spot left of the cell reaches the level chip ending at x 600; narrower, it clears it.
    const { width, left, top } = await placeAt(600, workload({ minWidth: 160 }));
    expect(width).toBeGreaterThanOrEqual(160);
    expect(width).toBeLessThan(220);
    expect(left).toBe(800 - 4 - width);
    expect(left).toBeGreaterThanOrEqual(600);
    expect(top).toBeLessThan(400);
  });

  it("keeps the full width and the fallback below the chip without minWidth", async () => {
    expect(await placeAt(600, workload({}))).toEqual(FALLBACK);
  });

  it("falls back at full width when nothing fits even at minWidth", async () => {
    // At 160 px the spot left of the cell starts at x 636, still short of the level chip ending at x 700.
    expect(await placeAt(700, workload({ minWidth: 160 }))).toEqual(FALLBACK);
  });

  it("does not shrink a spot that fits at full width", async () => {
    expect(await placeAt(550, workload({ minWidth: 160 }))).toEqual({ width: 220, left: 800 - 4 - 220, top: 400 - 4 - 2 * LINE });
  });

  // #209: at 1024 px the Focus area column is about 133 px wide, so a 160 px floor finds no spot. With the blocker
  // ending at x 650, nothing fits at 160 px or wider (the right side needs 130 px or less, the left side 146 px or
  // less), so the Weekly hours chip's tooltip must shrink to 130 px to stay beside its cell.
  it("shrinks a Weekly hours chip's tooltip to 130 px when 160 px fits nowhere", async () => {
    expect(await placeAt(650, <WorkloadChip band="not_reported" hours={null} tooltip />)).toEqual({
      width: 130,
      left: 950 + 4,
      top: 400 - 4 - Math.ceil(TEXT_WIDTH / 130) * LINE,
    });
  });

  // #209: on a wide screen a 130 px spot right of the cell can fit before a 220 px spot left of it. The 160 px first
  // pass keeps the wide spot, as before #209.
  it("keeps a Weekly hours chip's tooltip at full width when a wide spot fits, though a 130 px one fits first", async () => {
    expect(await placeAt(550, <WorkloadChip band="not_reported" hours={null} tooltip />)).toEqual({
      width: 220,
      left: 800 - 4 - 220,
      top: 400 - 4 - 2 * LINE,
    });
  });

  it("does not shrink a level chip's tooltip", async () => {
    expect((await placeAt(600, <LevelChip level={LEVEL_LEGEND[1].level} />)).width).toBe(320);
  });
});
