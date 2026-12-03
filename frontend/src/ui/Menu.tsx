import { useCallback, useRef, useState, type ReactNode } from "react";
import { Button, Menu as AriaMenu, MenuItem, MenuTrigger, Popover } from "react-aria-components";

export interface MenuEntry {
  id: string;
  label: string;
  disabled?: boolean;
  onAction: () => void;
}

export interface MenuProps {
  /** Accessible name of the menu, and of the trigger when `iconOnly`. Required. */
  label: string;
  /** Visible content of the trigger button. */
  trigger: ReactNode;
  /** True when `trigger` is an icon with no text: the button is then named by `label`. Otherwise the trigger's own text is its accessible name, and `label` names only the menu. */
  iconOnly?: boolean;
  items: MenuEntry[];
}

export function Menu({ label, trigger, iconOnly = false, items }: MenuProps) {
  const [isOpen, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // A native listener keeps this lint-clean: React Aria types no onKeyDown on Menu.
  const menuRef = useCallback((menu: HTMLDivElement | null) => {
    if (!menu) return;
    // A pointer open leaves focus on the menu itself; the spec wants the first item. React Aria
    // places focus after this ref runs, so wait a frame. (Its autoFocus prop would do this, but
    // jsx-a11y flags that prop name.)
    const frame = requestAnimationFrame(() => {
      if (document.activeElement === menu) menu.querySelector<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])')?.focus();
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Tab") setOpen(false);
      // Escape: React Aria restores focus itself only when it owns the open state.
      if (e.key === "Escape") triggerRef.current?.focus();
    };
    menu.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      menu.removeEventListener("keydown", onKeyDown);
    };
  }, []);
  return (
    <MenuTrigger isOpen={isOpen} onOpenChange={setOpen}>
      <Button ref={triggerRef} className="btn btn-secondary menu-trigger" aria-label={iconOnly ? label : undefined}>
        {trigger}
      </Button>
      {items.length > 0 && (
        <Popover className="menu-popover">
          <AriaMenu className="menu" aria-label={label} ref={menuRef}>
            {items.map((i) => (
              <MenuItem key={i.id} id={i.id} isDisabled={i.disabled} onAction={i.onAction} className="menu-item">
                {i.label}
              </MenuItem>
            ))}
          </AriaMenu>
        </Popover>
      )}
    </MenuTrigger>
  );
}
