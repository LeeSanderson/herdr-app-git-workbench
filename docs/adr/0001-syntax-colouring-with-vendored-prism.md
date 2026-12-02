---
status: accepted
---

# Syntax colouring with a vendored Prism

Herdr's native `Editor` colours code, but it keeps the tokens to itself and has no line backgrounds, filler rows or scroll control, so it can't draw a Diff view. We give the Diff view Syntax colouring by shipping our own tokenizer: Prism, with all its grammars, vendored into the mod by a build script and loaded on demand, coloured from the theme's ANSI palette. This replaces the earlier "no syntax highlighting, mods have no tokenizer" limitation.

## Considered Options

- **Herdr's `Editor` per side or per row.** It is read-only capable, but it has no line decorations, so no added/removed tints or Changed spans. It has no Fold, gap or filler rows and no way to keep two panes scrolled together. One editor per row loses multi-line context and is heavy in a virtual list.
- **highlight.js.** It ships as ES modules, but its output is HTML-oriented, so tokens would have to be pulled out of its internals.
- **Lezer.** Its packages import each other by bare name, which the mod folder can't resolve without a bundler.
- **A curated subset of Prism grammars.** We rejected this: the mod is a one-time install, so size matters less than covering whatever file a person reviews.

## Consequences

- `scripts/` generates the vendored modules (Prism core, one module per grammar, and an extension/filename table derived from GitHub Linguist's `languages.yml` plus hand-kept exceptions). The generated files are committed, so the mod folder stays self-contained. Prism and Linguist are both MIT; keep their licence headers.
- Grammars load the first time a Diff view needs them, so Herdr startup and the Source Control panel never pay for Prism. The first diff of a language may show plain text until its grammar has loaded. If the runtime lacks dynamic `import()`, fall back to one bundle loaded when the first Diff view opens.
- Tokenizing lives in `src/core/`: each side is rebuilt and tokenized once when a diff loads. Files over the line limit only load changed sections, which are tokenized one at a time and may be coloured wrongly inside a multi-line comment or string. A side with a line over 2000 characters isn't coloured.
- Token colours avoid `ansi1`/`ansi2`, which mean removed/added.

## Addendum: dynamic `import()` works in Herdr

Checking `import()` was the first implementation task (#55), and Herdr's mod runtime supports it. The one-bundle fallback above was therefore not built: `src/core/syntax.js` loads the language table, Prism's core and each grammar with `import()`.
