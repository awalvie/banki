import type { ReactNode } from "react";
import { Dialog, Heading, Modal, ModalOverlay } from "react-aria-components";
import { Drawer } from "vaul";
import { useNarrow } from "./media";

/** Centre dialog on wide windows, sheet from the bottom on phones. One component for every dialog. `alert` is for a question that needs an answer. `hideTitle` keeps the title for screen readers only (phone sheet). */
export function Sheet({ isOpen, onClose, title, alert = false, hideTitle = false, children }: { isOpen: boolean; onClose: () => void; title: string; alert?: boolean; hideTitle?: boolean; children: ReactNode }) {
  const narrow = useNarrow();
  if (narrow) {
    return (
      <Drawer.Root open={isOpen} onOpenChange={(open) => !open && onClose()}>
        <Drawer.Portal>
          <Drawer.Overlay className="bk-overlay" />
          <Drawer.Content className="bk-drawer bk-sheet" aria-describedby={undefined} role={alert ? "alertdialog" : "dialog"}>
            <div className="bk-grab" />
            <Drawer.Title className={hideTitle ? "bk-sr" : "bk-dialog-title"}>{title}</Drawer.Title>
            {children}
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    );
  }
  return (
    <ModalOverlay isOpen={isOpen} onOpenChange={(open) => !open && onClose()} isDismissable className="bk-overlay">
      <Modal className={`bk-modal${alert ? " is-small" : ""}`}>
        <Dialog role={alert ? "alertdialog" : "dialog"} className="bk-dialog" aria-label={title}>
          <Heading slot="title" className="bk-dialog-title">{title}</Heading>
          {children}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
