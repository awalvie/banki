/*
 * Draws the maths of a card. Temml, its style and the maths font are files of their own that load when the first
 * card with maths shows, so the first page load stays as it was. They are a classic script and a style link, which
 * work from file:// too, and the build puts them in the service worker's list, so they are there offline.
 * Chemistry (mhchem, a file of its own that adds `\ce` and `\pu` to Temml) loads only for a card that has it.
 */
import temmlUrl from "temml/dist/temml.min.js?url";
import chemistryUrl from "temml/contrib/mhchem/mhchem.min.js?url";
import styleUrl from "./maths.css?url";
import { markMaths, needsChemistry } from "./maths";
import type { Temml } from "./maths-render";

declare global {
  interface Window {
    temml?: Temml;
  }
}

const add = <T extends HTMLElement>(element: T) =>
  new Promise<void>((resolve, reject) => {
    element.onload = () => resolve();
    element.onerror = () => {
      element.remove();
      reject(new Error("banki: the maths files did not load"));
    };
    document.head.append(element);
  });

const script = (src: string) => add(Object.assign(document.createElement("script"), { src }));

/** Runs `work` once. After a failure, the next card that needs it tries again. */
function once<T>(work: () => Promise<T>): () => Promise<T> {
  let running: Promise<T> | null = null;
  return () =>
    (running ??= work().catch((error) => {
      running = null;
      throw error;
    }));
}

let ready: Temml | null = null;
let chemistryReady = false;

const load = once(async () => {
  await Promise.all([add(Object.assign(document.createElement("link"), { rel: "stylesheet", href: styleUrl })), script(temmlUrl)]);
  return (ready = window.temml!);
});

// After Temml: the file adds its commands to it.
const loadChemistry = once(async () => {
  const temml = await load();
  await script(chemistryUrl);
  chemistryReady = true;
  return temml;
});

/** Draws the maths in card text that is on the page: at once when the code is here, else as soon as it is. */
export function drawMaths(root: Element): void {
  const maths = markMaths(root);
  if (maths.length === 0) return;
  const hosts = root.querySelectorAll(".bk-maths");
  const draw = (temml: Temml) => maths.forEach((m, i) => hosts[i].classList.toggle("bk-maths-source", !m.draw(temml)));
  const chemistry = maths.some((m) => needsChemistry(m.tex));
  if (ready && (!chemistry || chemistryReady)) return draw(ready);
  // No flash of the source while the code comes.
  hosts.forEach((host) => host.classList.add("bk-maths-wait"));
  const done = () => hosts.forEach((host) => host.classList.remove("bk-maths-wait"));
  (chemistry ? loadChemistry() : load()).then(
    (temml) => {
      draw(temml);
      done();
    },
    () => {
      hosts.forEach((host) => host.classList.add("bk-maths-source"));
      done();
    },
  );
}
