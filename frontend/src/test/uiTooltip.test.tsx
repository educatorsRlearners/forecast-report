import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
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
