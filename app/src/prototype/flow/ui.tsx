import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  Button as RACButton, Dialog, Heading, Menu, MenuItem, MenuTrigger, Modal, ModalOverlay, Popover, Separator, MenuSection, Header,
} from "react-aria-components";
import { Drawer } from "vaul";
import { Strip } from "../../components/Drawings";
import { Motif, Sun } from "./motifs";
import { Button } from "../../components/Button";
import type { CoverId } from "./store";

/* ---------- hooks ---------- */

const MQ = "(max-width: 759px)";
export function useNarrow() {
  return useSyncExternalStore(
    (cb) => {
      const m = matchMedia(MQ);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => matchMedia(MQ).matches,
  );
}

/** Screen keys. Off while typing, or while a menu or dialog is open. */
export function useKeys(map: Record<string, (e: KeyboardEvent) => void>) {
  const ref = useRef(map);
  ref.current = map;
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable]")) return;
      if (document.querySelector('[role="dialog"], [role="menu"], [cmdk-root]')) return;
      const key = (e.ctrlKey || e.metaKey ? "Ctrl+" : "") + (e.key.length === 1 ? e.key.toLowerCase() : e.key);
      if (e.altKey) return;
      const f = ref.current[key];
      if (f) f(e);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);
}

/* ---------- drawings ---------- */

export function Cover({ cover, className = "" }: { cover: CoverId; className?: string }) {
  return (
    <div className={`fl-cover cover-${cover} ${className}`} aria-hidden="true">
      <Motif cover={cover} />
    </div>
  );
}

// Sun path of the big scene, in its 1600x800 box. t runs 0 to 1. It starts and ends above both hills and arcs clear of the review panel.
const rawAt = (t: number): [number, number] => [320 + 960 * t, 440 - 376 * (1 - Math.abs(2 * t - 1) ** 4)];
// Spread points by length along the path, so the dots sit evenly apart.
const ARC = (() => {
  const n = 600;
  const len = [0];
  for (let i = 1; i <= n; i++) {
    const [ax, ay] = rawAt((i - 1) / n);
    const [bx, by] = rawAt(i / n);
    len.push(len[i - 1] + Math.hypot(bx - ax, by - ay));
  }
  return len.map((l) => l / len[n]);
})();
const sceneAt = (u: number): [number, number] => {
  let i = 1;
  while (i < ARC.length - 1 && ARC[i] < u) i++;
  const k = (u - ARC[i - 1]) / (ARC[i] - ARC[i - 1] || 1);
  return rawAt((i - 1 + Math.min(1, Math.max(0, k))) / (ARC.length - 1));
};

/** The wide-window scene: the deck's drawing, edge to edge, in the strip's style. */
export function Scene({ t, set = false, bare = false }: { t: number; set?: boolean; bare?: boolean }) {
  const tt = Math.min(1, Math.max(0, t));
  const [x, y] = sceneAt(tt);
  const sy = set ? y + 140 : y;
  const dots = Array.from({ length: 15 }, (_, i) => sceneAt(i / 14));
  return (
    <svg className="fl-scene" viewBox="0 0 1600 800" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">
      <g filter="url(#hand)">
        <rect x="-100" y="-100" width="1800" height="1000" style={{ fill: "var(--n-sky)" }} />
        <g style={{ fill: "var(--n-dot)" }}>
          {dots.map(([cx, cy], i) => {
            const past = !bare && i <= tt * 14 + 0.001;
            return <circle key={i} cx={cx} cy={cy} r={past ? 9 : 7} opacity={past ? 0.95 : bare ? 0.45 : 0.3} />;
          })}
        </g>
        <Sun x={x} y={sy} r={46} cut={{ dx: 30, dy: -18, r: 44 }} anim />
        <g transform="scale(1.3333 1)">
          <path d="M-90 640C100 560 200 500 300 498c70-2 120 50 190 82 120 56 240 14 340-52 60-40 110-30 160 20 80 80 180 70 290 48v300H-90z" style={{ fill: "var(--n-far)" }} />
          <path d="M520 860c120-130 220-180 300-180 60 0 110 40 180 66 90 34 180 20 260-4v140z" style={{ fill: "var(--n-near)" }} />
          <path d="M-90 700c340-14 880-10 1400 4v140H-90z" style={{ fill: "var(--n-water)" }} />
          <path d="M-90 712c90-30 220-30 300 0 40 14 60 40 76 100H-90z" style={{ fill: "var(--n-land)" }} />
        </g>
        <g transform="translate(70 0)">
          <path d="M130 722l2-52 40-32 40 32 2 52z" style={{ fill: "var(--n-cabin)" }} />
          <path d="M116 672l56-48 56 48" fill="none" strokeWidth="14" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--n-roof)" }} />
          <rect x="160" y="676" width="26" height="24" rx="5" style={{ fill: "var(--n-win)" }} />
        </g>
      </g>
    </svg>
  );
}

// Sun on the narrow strip's dot path (600x120 box). It starts right of the house and ends above the water.
const PATH: [number, number][] = Array.from({ length: 9 }, (_, i) => {
  const x = 130 + 42.5 * i;
  const u = (x - 300) / 170;
  return [x, 34 + 32 * u * u];
});
function stripAt(t: number) {
  const f = Math.min(1, Math.max(0, t)) * (PATH.length - 1);
  const i = Math.min(PATH.length - 2, Math.floor(f));
  const k = f - i;
  return [PATH[i][0] + (PATH[i + 1][0] - PATH[i][0]) * k, PATH[i][1] + (PATH[i + 1][1] - PATH[i][1]) * k];
}

/** Narrow strip with the sun on its path. */
export function SunStrip({ t, bare = false }: { t: number; bare?: boolean }) {
  const [x, y] = stripAt(t);
  const upto = Math.min(1, Math.max(0, t)) * (PATH.length - 1) + 0.001;
  return (
    <div className="fl-strip">
      <div className="fl-strip-box">
      <Strip />
      <svg className="fl-strip-dots" viewBox="0 0 600 120" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
        <g filter="url(#hand-sm)" style={{ fill: "var(--n-dot)" }}>
          {PATH.map(([cx, cy], i) => {
            const past = !bare && i <= upto;
            return <circle key={i} cx={cx} cy={cy} r={past ? 6 : 4.5} opacity={past ? 0.95 : 0.55} />;
          })}
        </g>
      </svg>
      <div className="fl-strip-sun" style={{ left: `${(x / 600) * 100}%`, top: `${(y / 120) * 100}%` }}>
        <svg className="fl-orb" aria-hidden="true">
          <use href="#i-sun" style={{ opacity: "var(--orb-sun)" }} />
          <use href="#i-moon" style={{ opacity: "var(--orb-moon)" }} />
        </svg>
      </div>
      </div>
    </div>
  );
}

/** Wide: the deck's scene fills the window. Narrow: the panel keeps the strip. */
export function Stage({ cover, t, set, bare, children, className = "" }: { cover: CoverId; t: number; set?: boolean; bare?: boolean; children: ReactNode; className?: string }) {
  return (
    <main className={`fl-stage cover-${cover}`}>
      <Scene t={t} set={set} bare={bare} />
      <section className={`fl-panel ${className}`}>
        <SunStrip t={set ? 1 : t} bare={bare} />
        {children}
      </section>
    </main>
  );
}

/* ---------- small pieces ---------- */

export function Dots() {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
      <circle cx="4" cy="10" r="2" fill="currentColor" /><circle cx="10" cy="10" r="2" fill="currentColor" /><circle cx="16" cy="10" r="2" fill="currentColor" />
    </svg>
  );
}

export function Cross() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

export function BackLink({ to, children = "Decks" }: { to: string; children?: ReactNode }) {
  return (
    <a className="fl-back" href={`#${to}`}>
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M10 3L5 8l5 5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none" /></svg>
      {children}
    </a>
  );
}

/* ---------- menus: popover on wide, sheet from the bottom on narrow ---------- */

export type MenuItemDef = { id: string; label: string; danger?: boolean; checked?: boolean; onAction: () => void };

export function MoreMenu({ label, groups, defaultOpen = false, className = "" }: { label: string; groups: MenuItemDef[][]; defaultOpen?: boolean; className?: string }) {
  const narrow = useNarrow();
  const [open, setOpen] = useState(defaultOpen);
  const run = (f: () => void) => {
    setOpen(false);
    setTimeout(f, 0);
  };
  if (narrow) {
    return (
      <>
        <RACButton className={`fl-icon ${className}`} aria-label={label} onPress={() => setOpen(true)}><Dots /></RACButton>
        <Drawer.Root open={open} onOpenChange={setOpen}>
          <Drawer.Portal>
            <Drawer.Overlay className="fl-overlay" />
            <Drawer.Content className="fl-drawer" aria-describedby={undefined}>
              <Drawer.Title className="fl-sr">{label}</Drawer.Title>
              <div className="fl-grab" />
              {groups.map((g, i) => (
                <div className="fl-drawer-group" key={i}>
                  {g.map((it) => (
                    <button key={it.id} className={`fl-drawer-item${it.danger ? " is-danger" : ""}`} onClick={() => run(it.onAction)}>
                      {it.label}
                      {it.checked && <Check />}
                    </button>
                  ))}
                </div>
              ))}
            </Drawer.Content>
          </Drawer.Portal>
        </Drawer.Root>
      </>
    );
  }
  return (
    <MenuTrigger isOpen={open} onOpenChange={setOpen}>
      <RACButton className={`fl-icon ${className}`} aria-label={label}><Dots /></RACButton>
      <Popover className="fl-pop" placement="bottom end">
        <Menu className="fl-menu" onAction={(k) => groups.flat().find((i) => i.id === k)?.onAction()}>
          {groups.map((g, i) => (
            <MenuSection key={i}>
              {i > 0 && <Separator className="fl-sep" />}
              {g.map((it) => (
                <MenuItem key={it.id} id={it.id} className={`fl-item${it.danger ? " is-danger" : ""}`} textValue={it.label}>
                  {it.label}
                  {it.checked && <Check />}
                </MenuItem>
              ))}
            </MenuSection>
          ))}
        </Menu>
      </Popover>
    </MenuTrigger>
  );
}
void Header;

function Check() {
  return (
    <svg className="fl-check" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d="M3 8.5l3.2 3L13 4.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </svg>
  );
}

/* ---------- dialogs ---------- */

/** Centre dialog on wide, sheet from the bottom on narrow. One component for every dialog. */
export function Sheet({ isOpen, onClose, title, children, full = false, small = false, alert = false }: { isOpen: boolean; onClose: () => void; title: string; children: ReactNode; full?: boolean; small?: boolean; alert?: boolean }) {
  const narrow = useNarrow();
  if (narrow) {
    return (
      <Drawer.Root open={isOpen} onOpenChange={(o) => !o && onClose()}>
        <Drawer.Portal>
          <Drawer.Overlay className="fl-overlay" />
          <Drawer.Content className={`fl-drawer fl-sheet${full ? " is-full" : ""}`} aria-describedby={undefined} role={alert ? "alertdialog" : "dialog"}>
            <div className="fl-grab" />
            <Drawer.Title className="fl-dialog-title">{title}</Drawer.Title>
            {children}
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    );
  }
  return (
    <ModalOverlay isOpen={isOpen} onOpenChange={(o) => !o && onClose()} isDismissable className="fl-overlay">
      <Modal className={`fl-modal${small ? " is-small" : ""}`}>
        <Dialog role={alert ? "alertdialog" : "dialog"} className="fl-dialog" aria-label={title}>
          <Heading slot="title" className="fl-dialog-title">{title}</Heading>
          {children}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

/** Small question. Same sheet, same button row. */
export function Confirm({
  isOpen, title, body, confirm, cancel = "Cancel", danger, onConfirm, onCancel,
}: { isOpen: boolean; title: string; body?: string; confirm: string; cancel?: string; danger?: boolean; onConfirm: () => void; onCancel: () => void }) {
  return (
    <Sheet isOpen={isOpen} onClose={onCancel} title={title} small alert>
      {body && <p className="fl-dialog-body">{body}</p>}
      <div className={`fl-dialog-actions${danger ? " is-danger" : ""}`}>
        <Button variant="secondary" onPress={onCancel}>{cancel}</Button>
        <Button onPress={onConfirm}>{confirm}</Button>
      </div>
    </Sheet>
  );
}

/* ---------- landscape band: sky, hills, water, a small cabin ---------- */

/** Wide drawn band for the top of a page. A cover class on a parent sets the sky. */
export function Band() {
  return (
    <svg className="fl-band-art" viewBox="0 -180 1600 500" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">
      <g filter="url(#hand)">
        <Sun x={1240} y={190} r={44} cut={{ dx: 28, dy: -16, r: 42 }} />
        <g transform="translate(0 28)">
          <path d="M-100 250C100 190 220 150 340 150c90 0 150 50 240 80 140 46 260 6 380-46 70-30 130-24 190 22 90 70 200 60 340 30l210-30v150H-100z" style={{ fill: "var(--n-far)" }} />
          <path d="M700 340c140-100 260-140 360-140 80 0 140 36 220 58 110 28 220 14 330-14v100H700z" style={{ fill: "var(--n-near)" }} />
          <path d="M-100 284c420-14 1000-10 1800 6v60H-100z" style={{ fill: "var(--n-water)" }} />
          <path d="M-100 276c110-26 250-26 340 0 50 14 70 36 90 70H-100z" style={{ fill: "var(--n-land)" }} />
          <g transform="translate(760 -2)">
            <path d="M130 282l2-42 36-28 36 28 2 42z" style={{ fill: "var(--n-cabin)" }} />
            <path d="M118 242l50-42 50 42" fill="none" strokeWidth="12" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--n-roof)" }} />
            <rect x="158" y="246" width="22" height="20" rx="5" style={{ fill: "var(--n-win)" }} />
          </g>
        </g>
      </g>
    </svg>
  );
}

/** Page head on the band. The title sits on the drawing. */
export function BandHead({ cover, children, tall = false }: { cover: CoverId; children: ReactNode; tall?: boolean }) {
  return (
    <header className={`fl-band cover-${cover}${tall ? " is-tall" : ""}`}>
      <Band />
      <div className="fl-band-in">{children}</div>
    </header>
  );
}
