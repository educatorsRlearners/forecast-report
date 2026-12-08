import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { Dialog } from "../ui";
import { axeViolations } from "./axe";

function Harness({ isDismissable, role }: { isDismissable?: boolean; role?: "dialog" | "alertdialog" }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button onClick={() => setOpen(true)}>Open it</button>
      <Dialog
        title="Remove note"
        isOpen={open}
        onOpenChange={setOpen}
        isDismissable={isDismissable}
        role={role}
        actions={<button onClick={() => setOpen(false)}>Done</button>}
      >
        <input aria-label="Reason" />
      </Dialog>
    </div>
  );
}

describe("Dialog", () => {
  it("renders nothing when closed, with no axe violations", async () => {
    render(<Harness />);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await axeViolations()).toEqual([]);
  });

  it("when open has role dialog named by its title, no axe violations", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: "Open it" }));
    expect(screen.getByRole("dialog", { name: "Remove note" })).toBeInTheDocument();
    expect(await axeViolations()).toEqual([]);
  });

  it("can be an alertdialog", async () => {
    const user = userEvent.setup();
    render(<Harness role="alertdialog" />);
    await user.click(screen.getByRole("button", { name: "Open it" }));
    expect(screen.getByRole("alertdialog", { name: "Remove note" })).toBeInTheDocument();
  });

  it("moves focus inside, traps Tab and Shift+Tab, and returns focus on Escape", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const opener = screen.getByRole("button", { name: "Open it" });
    await user.click(opener);
    const dialog = screen.getByRole("dialog");
    expect(dialog.contains(document.activeElement)).toBe(true);
    for (let i = 0; i < 4; i++) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    for (let i = 0; i < 4; i++) {
      await user.tab({ shift: true });
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it("hides content behind it from assistive technology and stops background scroll", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: "Open it" }));
    expect(screen.queryByRole("button", { name: "Open it" })).not.toBeInTheDocument();
    expect(document.documentElement.style.overflow).toBe("hidden");
  });

  it("closes on a backdrop click by default", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: "Open it" }));
    const backdrop = document.querySelector(".dialog-backdrop") as HTMLElement;
    await user.pointer([{ target: backdrop, keys: "[MouseLeft>]" }, { target: backdrop, keys: "[/MouseLeft]" }]);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("stays open on a backdrop click when isDismissable is false, but Escape still closes", async () => {
    const user = userEvent.setup();
    render(<Harness isDismissable={false} />);
    await user.click(screen.getByRole("button", { name: "Open it" }));
    const backdrop = document.querySelector(".dialog-backdrop") as HTMLElement;
    await user.pointer([{ target: backdrop, keys: "[MouseLeft>]" }, { target: backdrop, keys: "[/MouseLeft]" }]);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    // The backdrop click moved focus out; put it back inside so Escape reaches the dialog.
    await user.click(screen.getByRole("textbox", { name: "Reason" }));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("is a type error to omit the title", () => {
    // @ts-expect-error the title is required
    const d = <Dialog isOpen={false} onOpenChange={() => {}} />;
    expect(d).toBeTruthy();
  });
});
