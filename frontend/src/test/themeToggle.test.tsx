import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockApi, renderApp } from "./harness";

beforeEach(() => {
  localStorage.removeItem("theme");
  delete document.documentElement.dataset.theme;
  mockApi();
});
afterEach(() => vi.unstubAllGlobals());

describe("theme toggle", () => {
  it("switches to dark and back, names the theme it switches to, and remembers the choice", async () => {
    const user = userEvent.setup();
    renderApp("/app/sign-in");
    await user.click(await screen.findByRole("button", { name: "Dark mode" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem("theme")).toBe("dark");
    await user.click(screen.getByRole("button", { name: "Light mode" }));
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(localStorage.getItem("theme")).toBe("light");
  });

  it("starts from the saved choice", async () => {
    localStorage.setItem("theme", "dark");
    document.documentElement.dataset.theme = "dark";
    renderApp("/app/sign-in");
    expect(await screen.findByRole("button", { name: "Light mode" })).toBeVisible();
  });

  it("is in the header for a signed-in user", async () => {
    renderApp("/app/instructor", { token: "i1" });
    expect(await screen.findByRole("button", { name: "Dark mode" })).toBeVisible();
  });
});
