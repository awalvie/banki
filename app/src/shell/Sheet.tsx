import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { Dialog, Heading, Modal, ModalOverlay } from "react-aria-components";
import { Drawer } from "vaul";
import { useNarrow } from "./media";

const CONTROLS = 'input:not([type="hidden"]), textarea, select, button, a[href], [tabindex="0"]';

/** Focus the first control in `box`, unless one in it has focus already (`autoFocus`). With no control, the box itself. */
function focusFirst(box: HTMLElement) {
  if (box !== document.activeElement && box.contains(document.activeElement)) return;
  const first = [...box.querySelectorAll<HTMLElement>(CONTROLS)].find((el) => !el.matches(':disabled, [tabindex="-1"]'));
  // A list that scrolls must not move the title out of view.
  (first ?? box).focus({ preventScroll: true });
}

/** Put it in a dialog: the dialog opens with focus on its first control, not on itself. */
function FirstFocus() {
  const here = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const box = here.current?.closest<HTMLElement>('[role="dialog"], [role="alertdialog"]');
      if (box) focusFirst(box);
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  return <span ref={here} hidden />;
}

/** Centre dialog on wide windows, sheet from the bottom on phones. One component for every dialog. `alert` is for a question that needs an answer. `hideTitle` keeps the title for screen readers only. */
export function Sheet({ isOpen, onClose, title, alert = false, hideTitle = false, children }: { isOpen: boolean; onClose: () => void; title: string; alert?: boolean; hideTitle?: boolean; children: ReactNode }) {
  const narrow = useNarrow();
  // The phone sheet has no trigger button, so it must hand focus back to what had it before it opened.
  const opener = useRef<Element | null>(null);
  useLayoutEffect(() => { if (isOpen) opener.current = document.activeElement; }, [isOpen]);
  if (narrow) {
    return (
      <Drawer.Root open={isOpen} onOpenChange={(open) => !open && onClose()}>
        <Drawer.Portal>
          <Drawer.Overlay className="bk-overlay" />
          <Drawer.Content tabIndex={-1} className="bk-drawer bk-sheet" aria-describedby={undefined} onOpenAutoFocus={(e) => e.preventDefault()} onEscapeKeyDown={(e) => {
            // Esc in a list that is open over the sheet closes the list only.
            if ((e.target as Element).closest(".bk-pop")) e.preventDefault();
          }} onCloseAutoFocus={(e) => {
            e.preventDefault();
            // A sheet that opened from this one (the deck menu) keeps the focus.
            const now = document.activeElement?.closest('[role="dialog"], [role="alertdialog"]');
            if (now && now !== e.target) return;
            if (opener.current instanceof HTMLElement) opener.current.focus();
          }} role={alert ? "alertdialog" : "dialog"}>
            <div className="bk-grab" />
            <Drawer.Title className={hideTitle ? "bk-sr" : "bk-dialog-title"}>{title}</Drawer.Title>
            {children}
            {/* A new title is a new question in the same sheet: focus its first control too. */}
            <FirstFocus key={title} />
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    );
  }
  return (
    <ModalOverlay isOpen={isOpen} onOpenChange={(open) => !open && onClose()} isDismissable className="bk-overlay">
      <Modal className={`bk-modal${alert ? " is-small" : ""}`}>
        <Dialog role={alert ? "alertdialog" : "dialog"} className="bk-dialog" aria-label={title}>
          <Heading slot="title" className={hideTitle ? "bk-sr" : "bk-dialog-title"}>{title}</Heading>
          {children}
          <FirstFocus key={title} />
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
