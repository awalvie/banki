import { useEffect, useSyncExternalStore } from "react";
import { toast } from "sonner";

/** Install and offline. All of it is off on file:// and plain http. See docs/adr/0005-offline.md. */

/** Chromium's install offer. TypeScript has no type for it. */
type InstallOffer = Event & { prompt: () => Promise<unknown> };

type State = {
  /** A new version is on this device. A reload shows it. */
  updateReady: boolean;
  /** Ask the browser to install banki. null when the browser does not offer it. */
  install: (() => void) | null;
  /** An iPhone or iPad in the browser: it installs from the Share button only. */
  iosHint: boolean;
};

let state: State = { updateReady: false, install: null, iosHint: false };
const listeners = new Set<() => void>();
const set = (part: Partial<State>) => {
  state = { ...state, ...part };
  listeners.forEach((l) => l());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const usePwa = () => useSyncExternalStore(subscribe, () => state);

/** The user pressed Reload, so the next new worker reloads this page. Nothing else does. */
let asked = false;

function reloadForUpdate() {
  asked = true;
  navigator.serviceWorker.ready.then((registration) => {
    // Another tab may have switched the worker already.
    if (registration.waiting) registration.waiting.postMessage("skip");
    else location.reload();
  });
}

/** Says that a new version is ready, except while `hold` is true. */
export function useUpdateToast(hold: boolean) {
  const { updateReady } = usePwa();
  useEffect(() => {
    if (!updateReady || hold) return;
    // It stays, so it keeps off the title and the band's buttons, also on a phone. shell.css hides it under a sheet or dialog.
    const position = matchMedia("(min-width: 900px)").matches ? "bottom-right" as const : "bottom-center" as const;
    const id = toast("New version ready.", { duration: Infinity, position, className: "bk-update", action: { label: "Reload", onClick: reloadForUpdate } });
    return () => void toast.dismiss(id);
  }, [updateReady, hold]);
}

const addLink = (rel: string, file: string) => {
  const link = document.createElement("link");
  link.rel = rel;
  link.href = file;
  document.head.append(link);
};

/** iPadOS says it is a Mac, so a Mac with a touch screen counts. */
const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const isInstalled = () => matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

const TIDY_AFTER_MS = 2000;

async function keepOffline() {
  const worker = navigator.serviceWorker;
  let controlled = !!worker.controller;
  const ready = () => set({ updateReady: true });
  worker.addEventListener("controllerchange", () => {
    if (asked) location.reload();
    // Another tab switched versions. The first worker of a first visit is not an update.
    else if (controlled) ready();
    controlled = true;
  });
  const registration = await worker.register("sw.js", { updateViaCache: "none" });
  const watch = (next: ServiceWorker | null) => next?.addEventListener("statechange", () => {
    if (next.state === "installed" && worker.controller) ready();
  });
  if (registration.waiting && worker.controller) ready();
  watch(registration.installing);
  registration.addEventListener("updatefound", () => watch(registration.installing));
  // An installed app can stay open for days, so look again when it comes back.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) registration.update().catch(() => {});
  });
  const active = (await worker.ready).active;
  // Wait a moment: the page before a reload, or a tab just closed, can still count as open.
  setTimeout(() => active?.postMessage("tidy"), TIDY_AFTER_MS);
}

/** Call once, before the first render: the browser offers the install early. */
export function startPwa() {
  if (!window.isSecureContext || !/^https?:$/.test(location.protocol)) return;
  addLink("manifest", "manifest.webmanifest");
  addLink("apple-touch-icon", "apple-touch-icon.png");
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    const offer = event as InstallOffer;
    // The browser lets each offer be used once.
    set({ install: () => { set({ install: null }); void offer.prompt(); } });
  });
  window.addEventListener("appinstalled", () => set({ install: null }));
  set({ iosHint: isIos() && !isInstalled() });
  // The dev server has no sw.js.
  if (import.meta.env.PROD && "serviceWorker" in navigator) {
    keepOffline().catch((error) => console.warn("banki: cannot keep the app for offline use.", error));
  }
}
