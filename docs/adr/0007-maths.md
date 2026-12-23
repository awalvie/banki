# Maths on cards

Decided 2026-12-22 (issue #37).

banki draws maths with **Temml**, which makes MathML, and with the **STIX Two Math** font. Both load only when a card with maths shows. How Anki reads maths, and the `[latex]` rule, are in research section 13.1.

## The renderer

| | Temml 0.14.1 (MIT) | KaTeX 0.19.1 (MIT) |
|---|---|---|
| Script, gzip | 50 KB | 76 KB |
| Fonts | one maths font | about 20 font files |
| Output | MathML, which the browser lays out | HTML with many inline styles |
| Accessibility | MathML is read as it is | a second MathML copy |

**The cost of Temml:** the browser does the layout, so it is not the same in each browser. The maths font is 403 KB (`@fontsource/stix-two-math`, OFL). Without a font that has a maths table, Chromium draws large signs badly, and Android has no such font.

What we know:

- **Chromium and Firefox:** checked on Linux with the fixture cards. They look the same.
- **Safari:** not checked. Temml's documentation says: short brackets from `\left` and `\right` are not aligned well, and some arrows and root degrees are poor.
- **Android WebView:** not checked. It is Chromium, so the font above is necessary.

## How it loads

The web app is one classic script, so that it opens from `file://`. A dynamic `import` would be a second module chunk, which `file://` can refuse.

- Temml ships as a classic script (`temml.min.js`). Vite copies it as a file of its own (`?url`), and also the style (`shell/maths.css`) and the two fonts.
- When a card has maths, `shell/load-maths.ts` adds a `<script>` and a `<link>`. This obeys the content security policy (`'self' file:`) with `base: './'`.
- The build puts all files in the list of the service worker (ADR 0005). So maths works offline from the first visit. The download of the first visit is about 600 KB larger. The first page load is 4 KB (gzip) larger.

## Chemistry

`\ce{...}` and `\pu{...}` work, as in Anki. They come from **mhchem**, the add-on of Temml (`temml/contrib/mhchem/mhchem.min.js`, 35 KB, 8 KB gzip).

- The web app copies the add-on as a file of its own. It loads it after Temml, and only for a card with `\ce` or `\pu`. The first page load does not change. The service worker keeps it, so it works offline.
- The phone app needs no change: the module build of Temml, which its card face bundles, holds mhchem already.
- Licence: the file is part of Temml (MIT). It is an adaptation of the mhchem extension of MathJax (Apache 2.0, copyright The MathJax Consortium and Martin Hensel). The minified file holds no licence text.
- Card lists and search show it as plain signs, as for all maths (see below).

## Lists

Card rows, search hits and toasts show a formula as one line of plain signs: `∑ₖ₌₁ⁿ k = (n(n+1))/2` (`engine/maths-signs.ts`). The web app and the phone app use the same code. It is text, so these screens do not load Temml.

- Drawn maths was tried and looked at. A fraction is taller than the line of a row and goes into the next row. A row that cuts a long formula cuts it in the middle of a term, with no ellipsis, and it reads as another formula.
- A formula with a command that the code does not know (a matrix, `cases`, `\binom`) shows as its source. So a row does not show a wrong formula.
- Search matches the source, as before (`plainMaths`). Replace shows the source, because it changes the source.

## Safety

Card text is not trusted.

- The source of a formula is the text of the cleaned HTML. The cleaner still removes all MathML from a card. Only the renderer makes MathML.
- A source with a command that makes macros (`\def`, `\newcommand`, `\let` and others) is not drawn. A source longer than 5000 characters is not drawn. Temml stops at 1000 macro expansions, and sizes have a limit.
- Temml trusts no command. So `\href`, `\url`, `\includegraphics`, `\id`, `\style` and `\data` do not work. The one exception is `\class` with the two cloze classes of banki.
- The output must hold only MathML layout elements and layout attributes (`shell/maths-render.ts`). Else the card shows the source.

## Cloze

The engine makes the same HTML for a cloze as for other text. When a blank or a shown cloze is inside a formula, the shell turns it into `\class{cloze...}{...}` for the renderer. The front does not hold the answer at any step.

## The phone app

The card face of the phone app draws maths with the same code. Temml and the font are in its bundle. This is not checked on a device.

## Alternatives

- **KaTeX:** the same layout in all browsers, but a larger script, more files, and HTML that only looks like maths.
- **MathJax:** what Anki uses, but much larger.
- **No bundled font:** 400 KB less, but poor maths on Android and on computers with no maths font.
