import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Tabs } from "../ui";
import { axeViolations } from "./axe";

const tabs = [
  { id: "a", title: "Alpha", content: <p>Alpha panel</p> },
  { id: "b", title: "Beta", disabled: true, content: <p>Beta panel</p> },
  { id: "c", title: "Gamma", content: <p>Gamma panel</p> },
  { id: "d", title: "Delta", content: <button>In delta</button> },
];

describe("Tabs", () => {
  it("exposes tablist, tabs with aria-selected, and a panel labelled by its tab; no axe violations", async () => {
    render(<Tabs label="Sections" tabs={tabs} />);
    expect(screen.getByRole("tablist", { name: "Sections" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Alpha" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Gamma" })).toHaveAttribute("aria-selected", "false");
    expect(screen.getByRole("tabpanel", { name: "Alpha" })).toHaveTextContent("Alpha panel");
    expect(await axeViolations()).toEqual([]);
  });

  it("exposes a disabled tab as disabled and skips it with the arrow keys", async () => {
    const user = userEvent.setup();
    render(<Tabs label="Sections" tabs={tabs} />);
    expect(screen.getByRole("tab", { name: "Beta" })).toHaveAttribute("aria-disabled", "true");
    await user.click(screen.getByRole("tab", { name: "Alpha" }));
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Gamma" })).toHaveFocus();
    await user.keyboard("{ArrowLeft}");
    expect(screen.getByRole("tab", { name: "Alpha" })).toHaveFocus();
  });

  it("moves to the first and last tab with Home and End", async () => {
    const user = userEvent.setup();
    render(<Tabs label="Sections" tabs={tabs} />);
    await user.click(screen.getByRole("tab", { name: "Gamma" }));
    await user.keyboard("{End}");
    expect(screen.getByRole("tab", { name: "Delta" })).toHaveFocus();
    await user.keyboard("{Home}");
    expect(screen.getByRole("tab", { name: "Alpha" })).toHaveFocus();
  });

  it("moves focus from the tab list into the panel with Tab", async () => {
    const user = userEvent.setup();
    render(<Tabs label="Sections" tabs={tabs} />);
    await user.click(screen.getByRole("tab", { name: "Delta" }));
    await user.tab();
    expect(screen.getByRole("button", { name: "In delta" })).toHaveFocus();
  });

  it("renders with no tabs or one tab without throwing", () => {
    expect(() => render(<Tabs label="None" tabs={[]} />)).not.toThrow();
    expect(() => render(<Tabs label="One" tabs={[tabs[0]]} />)).not.toThrow();
    expect(screen.getAllByRole("tab")).toHaveLength(1);
  });

  it("reports selection and can be controlled, for syncing a tab to the URL", async () => {
    const user = userEvent.setup();
    const seen = vi.fn();
    function Controlled() {
      const [key, setKey] = useState("a");
      return <Tabs label="Sections" tabs={tabs} selectedKey={key} onSelectionChange={(k) => { seen(k); setKey(k); }} />;
    }
    render(<Controlled />);
    await user.click(screen.getByRole("tab", { name: "Gamma" }));
    expect(seen).toHaveBeenCalledWith("c");
    expect(screen.getByRole("tab", { name: "Gamma" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel", { name: "Gamma" })).toBeInTheDocument();
    expect(await axeViolations()).toEqual([]);
  });

  it("follows a selectedKey the parent changes (a URL change)", () => {
    const { rerender } = render(<Tabs label="Sections" tabs={tabs} selectedKey="a" onSelectionChange={() => {}} />);
    rerender(<Tabs label="Sections" tabs={tabs} selectedKey="d" onSelectionChange={() => {}} />);
    expect(screen.getByRole("tab", { name: "Delta" })).toHaveAttribute("aria-selected", "true");
  });

  it("is a type error to omit the label", () => {
    // @ts-expect-error the label is required
    const t = <Tabs tabs={[]} />;
    expect(t).toBeTruthy();
  });
});
