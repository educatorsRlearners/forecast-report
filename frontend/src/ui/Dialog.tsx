import type { ReactNode } from "react";
import { Dialog as AriaDialog, Heading, Modal, ModalOverlay } from "react-aria-components";

export interface DialogProps {
  // Focus: starts on the dialog container (the first Tab reaches its first control), stays inside while
  // open, even after a click on the backdrop (checked in Chrome), and returns to the opener on close.
  /** Accessible name, shown as the heading. Required. */
  title: string;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  /** Escape always closes; this controls whether a click on the backdrop does too. Default true. */
  isDismissable?: boolean;
  /** Use "alertdialog" for a confirmation that needs an answer. */
  role?: "dialog" | "alertdialog";
  children?: ReactNode;
  /** Buttons for the foot of the dialog. */
  actions?: ReactNode;
}

export function Dialog({ title, isOpen, onOpenChange, isDismissable = true, role = "dialog", children, actions }: DialogProps) {
  return (
    <ModalOverlay className="dialog-backdrop" isOpen={isOpen} onOpenChange={onOpenChange} isDismissable={isDismissable} isKeyboardDismissDisabled={false}>
      <Modal>
        <AriaDialog className="dialog" role={role}>
          <Heading slot="title" className="dialog-title">
            {title}
          </Heading>
          {children !== undefined && <div className="dialog-body">{children}</div>}
          {actions !== undefined && <div className="dialog-actions">{actions}</div>}
        </AriaDialog>
      </Modal>
    </ModalOverlay>
  );
}
