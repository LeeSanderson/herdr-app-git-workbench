// @ts-check
// Display rows for a Diff view, built from a patch's body lines.

import { displayWidth } from "./display.js";

/** @typedef {import("./diff.js").PatchLine} PatchLine */
/**
 * One side of a split row. `line` is that side's line number.
 * `changed` (modified rows only) is the [start, end) of the part that differs from the other side.
 * `tokens` is its Syntax colouring, when that side's language is known.
 * @typedef {{ line: number, text: string, noeol?: true, changed?: [number, number], tokens?: TokenSpan[] }} Half
 */
/** @typedef {import("./syntax.js").TokenSpan} TokenSpan */
/**
 * A split row: both sides of one line. `left`/`right` is null for the empty half
 * of an unpaired deletion or addition. `block` numbers the change block a change row is in.
 * @typedef {{ kind: "ctx" | "mod" | "del" | "add", left: Half | null, right: Half | null, block?: number }} SplitRow
 */

/**
 * An inline row: one line of the file. `a`/`b` are its old/new line numbers
 * (context rows have both, a deletion only `a`, an addition only `b`).
 * `changed` (paired change lines only) is the [start, end) that differs from its pair.
 * `tokens` is its Syntax colouring (the new side's for context), when the language is known.
 * @typedef {{ kind: "ctx" | "del" | "add", a?: number, b?: number, text: string, noeol?: true, changed?: [number, number], block?: number, tokens?: TokenSpan[] }} InlineRow
 */
/**
 * A run of unchanged lines a truncated diff leaves out (the same in both modes).
 * `title` is git's function context of the following hunk ("" after the last one).
 * @typedef {{ kind: "gap", count: number, title: string }} GapRow
 */
/** @typedef {"split" | "inline"} RowMode */
/** @typedef {import("./diff.js").GapLine} GapLine */
/**
 * The display rows of one mode.
 * @template {RowMode} M
 * @typedef {readonly ((M extends "split" ? SplitRow : InlineRow) | GapRow)[]} ModeRows
 */

/** Rows built between pauses: far inside Herdr's run limit, even for long lines. */
const ROWS_PER_PAUSE = 500;

/**
 * The display rows of `mode` and the widest row's text in display columns.
 * Awaits `pause` every ROWS_PER_PAUSE rows: one change block can cover a whole
 * large file, and Herdr stops JavaScript that runs too long without a yield.
 * @template {RowMode} M
 * @param {(PatchLine | GapLine)[]} body @param {M} mode
 * @param {(() => Promise<void>) | undefined} [pause]
 * @returns {Promise<{ rows: ModeRows<M>, widest: number }>}
 */
export async function buildRows(body, mode, pause) {
  /** @type {(SplitRow | InlineRow | GapRow)[]} */
  const rows = [];
  let widest = 0;
  for (const r of rowsOf(body, mode)) {
    rows.push(r);
    widest = Math.max(widest, textWidth(r));
    if (pause && rows.length % ROWS_PER_PAUSE === 0) await pause();
  }
  return { rows: /** @type {ModeRows<M>} */ (Object.freeze(rows)), widest };
}

/**
 * The rows of `mode` one at a time.
 * @param {(PatchLine | GapLine)[]} body @param {RowMode} mode
 * @returns {Generator<SplitRow | InlineRow | GapRow>}
 */
function rowsOf(body, mode) {
  if (mode === "split") return splitRows(body);
  if (mode === "inline") return inlineRows(body);
  throw new Error(`Unsupported row mode ${mode}`);
}

/**
 * A row's text width in display columns: the wider half of a split row, 0 for a gap.
 * @param {SplitRow | InlineRow | GapRow} r
 */
function textWidth(r) {
  if (r.kind === "gap") return 0;
  if ("left" in r) return Math.max(r.left ? displayWidth(r.left.text) : 0, r.right ? displayWidth(r.right.text) : 0);
  return displayWidth(r.text);
}

/**
 * The row index of each change block's first row, in block order: where the
 * change navigator jumps to. Works for rows of either mode.
 * @param {readonly { block?: number }[]} rows
 * @returns {number[]}
 */
export function changeAnchors(rows) {
  const out = [];
  let last;
  rows.forEach((r, i) => {
    if (r.block !== undefined && r.block !== last) out.push(i);
    if (r.block !== undefined) last = r.block;
  });
  return out;
}

/**
 * A Fold: a run of unchanged rows shown as one row. `id` is the new-side line
 * number of its first hidden line, the same in both modes; it names the Fold for opening it.
 * @typedef {{ kind: "fold", id: number, count: number }} FoldRow
 */

/** A context row's new-side line number, in either mode. @param {any} r @returns {number | undefined} */
const newLine = (r) => r.right?.line ?? r.b;

/** Unchanged lines kept visible beside each change (git's default context). */
export const FOLD_CONTEXT = 3;
/** The fewest lines worth hiding in a Fold. */
export const FOLD_MIN = 4;

/**
 * The rows with each long run of context rows folded, except the Folds named
 * in `opened`. Context stays beside changes only: a run at the file's edge or
 * next to an Unloaded section (gap row) keeps none on that side.
 * Works for rows of either mode.
 * @template {{ kind: string }} R
 * @param {readonly R[]} rows @param {ReadonlySet<number>} opened Fold ids
 * @returns {readonly (R | FoldRow)[]}
 */
export function foldRows(rows, opened) {
  /** @type {(R | FoldRow)[]} */
  const out = [];
  /** A change row: neither context nor an Unloaded section. @param {R | undefined} r */
  const isChange = (r) => !!r && r.kind !== "ctx" && r.kind !== "gap";
  for (let i = 0; i < rows.length;) {
    if (rows[i].kind !== "ctx") {
      out.push(rows[i++]);
      continue;
    }
    let end = i;
    while (end < rows.length && rows[end].kind === "ctx") end++;
    const from = i + (isChange(rows[i - 1]) ? FOLD_CONTEXT : 0);
    const to = end - (isChange(rows[end]) ? FOLD_CONTEXT : 0);
    const id = to - from >= FOLD_MIN ? newLine(rows[from]) : undefined;
    if (id !== undefined && !opened.has(id)) {
      out.push(...rows.slice(i, from), { kind: "fold", id, count: to - from }, ...rows.slice(to, end));
    } else out.push(...rows.slice(i, end));
    i = end;
  }
  return out;
}

/**
 * The common prefix and suffix lengths of two lines; they never overlap.
 * What lies between them is the changed part.
 * @param {string} x @param {string} y
 */
export function intraline(x, y) {
  let prefix = 0;
  while (prefix < x.length && prefix < y.length && x[prefix] === y[prefix]) prefix++;
  let suffix = 0;
  while (suffix < x.length - prefix && suffix < y.length - prefix && x[x.length - 1 - suffix] === y[y.length - 1 - suffix]) suffix++;
  return { prefix, suffix };
}

/**
 * One side of a line. `side` picks the line number and Syntax colouring to show.
 * @param {PatchLine} l @param {"old" | "new"} side @returns {Half}
 */
const half = (l, side) => {
  /** @type {Half} */
  const h = { line: /** @type {number} */ (side === "old" ? l.a : l.b), text: l.text };
  if (l.noeol) h.noeol = true;
  const tokens = side === "old" ? l.oldTokens : l.newTokens;
  if (tokens) h.tokens = tokens;
  return h;
};

/**
 * Walks the body as context lines and change blocks, yielding their rows. A
 * change block is a run of deletions followed by a run of additions; both modes
 * use these blocks. A gap (truncated diffs) ends a block and becomes the same
 * GapRow in both modes.
 * @template R
 * @param {(PatchLine | GapLine)[]} body
 * @param {(l: PatchLine) => R} context a context line's row
 * @param {(dels: PatchLine[], adds: PatchLine[], block: number) => Iterable<R>} changes a change block's rows
 * @returns {Generator<R | GapRow>}
 */
function* walk(body, context, changes) {
  let block = 0;
  for (let i = 0; i < body.length;) {
    const l = body[i];
    if (l.kind === "gap") {
      yield { kind: "gap", count: l.count, title: l.title };
      i++;
      continue;
    }
    if (l.kind === "ctx") {
      yield context(l);
      i++;
      continue;
    }
    /** @type {PatchLine[]} */
    const dels = [];
    /** @type {PatchLine[]} */
    const adds = [];
    while (i < body.length && body[i].kind === "del") dels.push(/** @type {PatchLine} */ (body[i++]));
    while (i < body.length && body[i].kind === "add") adds.push(/** @type {PatchLine} */ (body[i++]));
    yield* changes(dels, adds, block++);
  }
}

/**
 * The changed ranges of a paired deletion and addition (the i-th deletion of a
 * block pairs with its i-th addition), or null when the line is unpaired.
 * @param {PatchLine | undefined} d @param {PatchLine | undefined} a
 * @returns {{ del: [number, number], add: [number, number] } | null}
 */
function pairRanges(d, a) {
  if (!d || !a) return null;
  const { prefix, suffix } = intraline(d.text, a.text);
  return { del: [prefix, d.text.length - suffix], add: [prefix, a.text.length - suffix] };
}

/** @param {(PatchLine | GapLine)[]} body */
function splitRows(body) {
  return walk(body,
    (l) => /** @type {SplitRow} */ ({ kind: "ctx", left: half(l, "old"), right: half(l, "new") }),
    function* (dels, adds, block) {
      for (let j = 0; j < Math.max(dels.length, adds.length); j++) {
        const d = dels[j];
        const a = adds[j];
        const left = d ? half(d, "old") : null;
        const right = a ? half(a, "new") : null;
        const ranges = pairRanges(d, a);
        if (left && right && ranges) {
          left.changed = ranges.del;
          right.changed = ranges.add;
        }
        /** @type {SplitRow} */
        const r = { kind: left && right ? "mod" : left ? "del" : "add", left, right, block };
        yield r;
      }
    });
}

/** @param {(PatchLine | GapLine)[]} body */
function inlineRows(body) {
  /** @param {PatchLine} l @param {Partial<InlineRow>} extra @returns {InlineRow} */
  const row = (l, extra) => {
    /** @type {InlineRow} */
    const r = { kind: l.kind, text: l.text };
    if (l.a !== undefined) r.a = l.a;
    if (l.b !== undefined) r.b = l.b;
    if (l.noeol) r.noeol = true;
    // A deletion shows the old side's colouring; context and additions the new side's.
    const tokens = l.kind === "del" ? l.oldTokens : l.newTokens;
    if (tokens) r.tokens = tokens;
    return Object.assign(r, extra);
  };
  return walk(body, (l) => row(l, {}),
    function* (dels, adds, block) {
      // Each pair's changed ranges, worked out with its deletion row (one row at
      // a time, so the caller can pause) and kept for its addition row.
      /** @type {ReturnType<typeof pairRanges>[]} */
      const ranges = [];
      for (let j = 0; j < dels.length; j++) {
        const pair = pairRanges(dels[j], adds[j]);
        ranges.push(pair);
        yield row(dels[j], pair ? { changed: pair.del, block } : { block });
      }
      for (let j = 0; j < adds.length; j++) {
        const pair = ranges[j];
        yield row(adds[j], pair ? { changed: pair.add, block } : { block });
      }
    });
}
