import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_CODE_MESSAGE, UNKNOWN_CODE_MESSAGE } from "../pages/SignIn";
import { mockApi, renderApp } from "./harness";

beforeEach(() => {
  mockApi();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("sign in", () => {
  it("shows the field and the demo codes, labelled demo only", () => {
    renderApp();
    expect(screen.getByRole("heading", { level: 1, name: "Sign in" })).toBeInTheDocument();
    expect(screen.getByLabelText("Access code")).toBeInTheDocument();
    expect(screen.getByText(/Demo only/)).toBeInTheDocument();
    for (const code of ["i1", "s01", "t01"]) {
      expect(screen.getByRole("button", { name: new RegExp(`^${code}\\b`) })).toBeInTheDocument();
    }
  });

  it("signs in by typing a code and pressing Enter", async () => {
    const user = userEvent.setup();
    renderApp();
    await user.type(screen.getByLabelText("Access code"), "i1{Enter}");
    expect(await screen.findByRole("heading", { level: 1, name: "Instructor home" })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/app/instructor");
    expect(window.sessionStorage.getItem("league-table.token")).toBe("i1");
  });

  it("signs in by clicking a demo code", async () => {
    const user = userEvent.setup();
    renderApp();
    await user.click(screen.getByRole("button", { name: /^s01\b/ }));
    expect(await screen.findByRole("heading", { level: 1, name: "Student home" })).toBeInTheDocument();
    expect(screen.getByText("Amara Okafor")).toBeInTheDocument();
  });

  it("moves focus to the page heading after signing in", async () => {
    const user = userEvent.setup();
    renderApp();
    await user.click(screen.getByRole("button", { name: /^i1\b/ }));
    const heading = await screen.findByRole("heading", { level: 1, name: "Instructor home" });
    await waitFor(() => expect(heading).toHaveFocus());
  });

  it("shows a field error for an empty code and stores no token", async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi();
    renderApp();
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText(EMPTY_CODE_MESSAGE)).toBeInTheDocument();
    expect(screen.getByLabelText("Access code")).toBeInvalid();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(window.sessionStorage.length).toBe(0);
    expect(window.localStorage.length).toBe(0);
  });

  it("rejects an unknown code, stays on sign-in and stores no token", async () => {
    const user = userEvent.setup();
    renderApp();
    await user.type(screen.getByLabelText("Access code"), "nonsense{Enter}");
    expect(await screen.findByText(UNKNOWN_CODE_MESSAGE)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Sign in" })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/app/sign-in");
    expect(window.sessionStorage.length).toBe(0);
    expect(window.localStorage.length).toBe(0);
  });
});
