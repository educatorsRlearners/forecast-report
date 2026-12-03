import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { STATUS_TONES, StatusChip } from "../components/StatusChip";

describe("StatusChip", () => {
  it.each(STATUS_TONES)("tone %s shows its label as visible text, so colour is never the only cue", (tone) => {
    const { container } = render(<StatusChip tone={tone} label={`Label for ${tone}`} />);
    const label = screen.getByText(`Label for ${tone}`);
    expect(label).toBeInTheDocument();
    expect(label.textContent?.trim()).not.toBe("");
    expect(label).toBeVisible();
    // Neither the label nor any ancestor is hidden from assistive technology or the screen.
    for (let el: HTMLElement | null = label; el && el !== container.parentElement; el = el.parentElement) {
      expect(el).not.toHaveAttribute("aria-hidden", "true");
      expect(el.style.display).not.toBe("none");
    }
  });

  it("is exposed with its label as its accessible text", () => {
    const { container } = render(<StatusChip tone="accent" label="On track" />);
    expect(container).toHaveTextContent("On track");
  });

  it("is a type error to omit the label", () => {
    // @ts-expect-error the label is required
    const chip = <StatusChip tone="neutral" />;
    expect(chip).toBeTruthy();
  });
});
