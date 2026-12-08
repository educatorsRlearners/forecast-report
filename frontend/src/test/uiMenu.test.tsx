import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Menu } from "../ui";
import { axeViolations } from "./axe";

function setup(onAction = vi.fn()) {
  const items = [
    { id: "one", label: "One", onAction },
    { id: "two", label: "Two", disabled: true, onAction: vi.fn() },
    { id: "three", label: "Three", onAction: vi.fn() },
  ];
  render(<Menu label="Actions" trigger="Actions" items={items} />);
  return { onAction, trigger: screen.getByRole("button", { name: "Actions" }) };
}

describe("Menu", () => {
  it.each([
    ["click", async (u: ReturnType<typeof userEvent.setup>) => u.click(screen.getByRole("button"))],
    ["Enter", async (u: ReturnType<typeof userEvent.setup>) => { screen.getByRole("button").focus(); await u.keyboard("{Enter}"); }],
    ["Space", async (u: ReturnType<typeof userEvent.setup>) => { screen.getByRole("button").focus(); await u.keyboard(" "); }],
    ["ArrowDown", async (u: ReturnType<typeof userEvent.setup>) => { screen.getByRole("button").focus(); await u.keyboard("{ArrowDown}"); }],
  ])("opens with %s and focuses the first item", async (_name, open) => {
    const user = userEvent.setup();
    setup();
    await open(user);
    expect(screen.getByRole("menu", { name: "Actions" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("menuitem", { name: "One" })).toHaveFocus());
  });

  it("exposes aria-haspopup and aria-expanded on the trigger, with no axe violations open", async () => {
    const user = userEvent.setup();
    const { trigger } = setup();
    expect(trigger).toHaveAttribute("aria-haspopup");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getAllByRole("menuitem")).toHaveLength(3);
    expect(await axeViolations()).toEqual([]);
  });

  it("moves with arrows skipping disabled items, and activates with Enter", async () => {
    const user = userEvent.setup();
    const { onAction, trigger } = setup();
    await user.click(trigger);
    // The menu moves focus to the first item a frame after it opens; wait for that before pressing keys.
    await waitFor(() => expect(screen.getByRole("menuitem", { name: "One" })).toHaveFocus());
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitem", { name: "Three" })).toHaveFocus();
    expect(screen.getByRole("menuitem", { name: "Two" })).toHaveAttribute("aria-disabled", "true");
    await user.keyboard("{ArrowUp}");
    expect(screen.getByRole("menuitem", { name: "One" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(onAction).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
  });

  it("activates with Space", async () => {
    const user = userEvent.setup();
    const { onAction, trigger } = setup();
    await user.click(trigger);
    await waitFor(() => expect(screen.getByRole("menuitem", { name: "One" })).toHaveFocus());
    await user.keyboard(" ");
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it("closes on Escape and returns focus to the trigger", async () => {
    const user = userEvent.setup();
    const { trigger } = setup();
    await user.click(trigger);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("closes on Tab", async () => {
    const user = userEvent.setup();
    const { trigger } = setup();
    await user.click(trigger);
    await user.tab();
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
  });

  it("names an icon-only trigger by the label", () => {
    render(<Menu label="More actions" iconOnly trigger={<svg aria-hidden="true" />} items={[{ id: "x", label: "X", onAction: () => {} }]} />);
    expect(screen.getByRole("button", { name: "More actions" })).toBeInTheDocument();
  });

  it("renders no open menu and no error for an empty item list", async () => {
    const user = userEvent.setup();
    render(<Menu label="Actions" trigger="Actions" items={[]} />);
    await user.click(screen.getByRole("button", { name: "Actions" }));
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    expect(await axeViolations()).toEqual([]);
  });

  it("is a type error to omit the label", () => {
    // @ts-expect-error the label is required
    const m = <Menu trigger="x" items={[]} />;
    expect(m).toBeTruthy();
  });
});
