// @ts-check
// How a raw diff line is shown: tabs expanded to 4-column stops and a CR shown
// as ␍, so whitespace changes stay visible, and each piece tagged with its token
// kind for Syntax colouring. Pure; the Diff view renders the result.

/** @typedef {import("./syntax.js").TokenSpan} TokenSpan */
/** @typedef {import("./syntax.js").TokenKind} TokenKind */

const TAB = 4;

/**
 * Splits a raw line into display segments: tabs expanded to 4-column stops
 * (counted from the line start, across segments), a CR shown as ␍, and the
 * `changed` range [start, end) of the raw text marked `hl`. Segments also split
 * at token boundaries; text outside every token is "plain". Empty segments are left out.
 * @param {string} text @param {[number, number] | undefined} changed
 * @param {readonly TokenSpan[]} [tokens] sorted, non-overlapping spans of the raw text
 * @returns {{ s: string, hl: boolean, kind: TokenKind }[]}
 */
export function displaySegments(text, changed, tokens = []) {
  // One pass (it runs for every row on screen, and Herdr's runtime is slow):
  // a new segment starts wherever the Changed span or the token changes.
  /** @type {{ s: string, hl: boolean, kind: TokenKind }[]} */
  const out = [];
  let col = 0;
  let ti = 0;
  let s = "";
  let hl = false;
  let tok = -1;
  for (let i = 0; i < text.length; i++) {
    while (ti < tokens.length && tokens[ti].end <= i) ti++;
    const t = ti < tokens.length && tokens[ti].start <= i ? ti : -1;
    const h = !!changed && i >= changed[0] && i < changed[1];
    if (s && (h !== hl || t !== tok)) {
      out.push({ s, hl, kind: tok < 0 ? "plain" : tokens[tok].kind });
      s = "";
    }
    hl = h;
    tok = t;
    const c = text[i];
    if (c === "\t") {
      const n = TAB - (col % TAB);
      s += " ".repeat(n);
      col += n;
    } else {
      s += c === "\r" ? "␍" : c;
      col++;
    }
  }
  if (s) out.push({ s, hl, kind: tok < 0 ? "plain" : tokens[tok].kind });
  return out;
}
