/*
 * Draws the maths of a card. Temml, its style and the maths font are files of their own that load when the first
 * card with maths shows, so the first page load stays as it was. They are a classic script and a style link, which
 * work from file:// too, and the build puts them in the service worker's list, so they are there offline.
 */
import temmlUrl from "temml/dist/temml.min.js?url";
import styleUrl from "./maths.css?url";
import { markMaths } from "./maths";
import type { Temml } from "./maths-render";

declare global {
  interface Window {
    temml?: Temml;
  }
}

let loading: Promise<Temml> | null = null;

const add = <T extends HTMLElement>(element: T) =>
  new Promise<void>((resolve, reject) => {
    element.onload = () => resolve();
    element.onerror = () => {
      element.remove();
      reject(new Error("banki: the maths files did not load"));
    };
    document.head.append(element);
  });

function load(): Promise<Temml> {
  loading ??= Promise.all([
    add(Object.assign(document.createElement("link"), { rel: "stylesheet", href: styleUrl })),
    add(Object.assign(document.createElement("script"), { src: temmlUrl })),
  ])
    .then(() => window.temml!)
    .catch((error) => {
      // The next card with maths tries again.
      loading = null;
      throw error;
    });
  return loading;
}

let ready: Temml | null = null;

/** Draws the maths in card text that is on the page: at once when the code is here, else as soon as it is. */
export function drawMaths(root: Element): void {
  const maths = markMaths(root);
  if (maths.length === 0) return;
  const hosts = root.querySelectorAll(".bk-maths");
  const draw = (temml: Temml) => maths.forEach((m, i) => hosts[i].classList.toggle("bk-maths-source", !m.draw(temml)));
  if (ready) return draw(ready);
  // No flash of the source while the code comes.
  hosts.forEach((host) => host.classList.add("bk-maths-wait"));
  const done = () => hosts.forEach((host) => host.classList.remove("bk-maths-wait"));
  load().then(
    (temml) => {
      draw((ready = temml));
      done();
    },
    () => {
      hosts.forEach((host) => host.classList.add("bk-maths-source"));
      done();
    },
  );
}
