// @ts-check
// How a raw diff line is shown: tabs expanded to 4-column stops and a CR shown
// as ␍, so whitespace changes stay visible, and each piece tagged with its token
// kind for Syntax colouring. Pure; the Diff view renders the result.

/** @typedef {import("./syntax.js").TokenSpan} TokenSpan */
/** @typedef {import("./syntax.js").TokenKind} TokenKind */

const TAB = 4;

/**
 * A raw line's width in display columns, as its display segments would add up
 * to, but without building them (it runs over every line of a large diff).
 * @param {string} text
 */
export function displayWidth(text) {
  let col = 0;
  for (let i = 0; i < text.length; i++) col += text.charCodeAt(i) === 9 ? TAB - (col % TAB) : 1;
  return col;
}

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
  /** The first token that doesn't end before the current character. */
  let next = 0;
  /** The current segment: its text, whether it's in the Changed span, and its token (-1: none). */
  let s = "";
  let hl = false;
  let token = -1;
  const push = () => out.push({ s, hl, kind: token < 0 ? "plain" : tokens[token].kind });
  for (let i = 0; i < text.length; i++) {
    while (next < tokens.length && tokens[next].end <= i) next++;
    const inToken = next < tokens.length && tokens[next].start <= i ? next : -1;
    const inChanged = !!changed && i >= changed[0] && i < changed[1];
    if (s && (inChanged !== hl || inToken !== token)) {
      push();
      s = "";
    }
    hl = inChanged;
    token = inToken;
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
  if (s) push();
  return out;
}
