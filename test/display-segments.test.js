import { test } from "node:test";
import assert from "node:assert/strict";
import { displaySegments } from "../mods/herdr-app-git-workbench/src/core/display.js";

/** A token span over [start, end) of the raw text. */
const tok = (start, end, kind) => ({ start, end, kind });

test("segments split at token boundaries, with plain text between tokens", () => {
  assert.deepEqual(displaySegments(`const x = "hi";`, undefined, [tok(0, 5, "keyword"), tok(10, 14, "string")]), [
    { s: "const", hl: false, kind: "keyword" },
    { s: " x = ", hl: false, kind: "plain" },
    { s: `"hi"`, hl: false, kind: "string" },
    { s: ";", hl: false, kind: "plain" },
  ]);
});

test("a Changed span crossing a token boundary splits there, each piece keeping its hl and kind", () => {
  // "return 1;" → changed "rn 1" spans the end of the keyword and the number.
  assert.deepEqual(displaySegments("return 1;", [4, 8], [tok(0, 6, "keyword"), tok(7, 8, "number")]), [
    { s: "retu", hl: false, kind: "keyword" },
    { s: "rn", hl: true, kind: "keyword" },
    { s: " ", hl: true, kind: "plain" },
    { s: "1", hl: true, kind: "number" },
    { s: ";", hl: false, kind: "plain" },
  ]);
});

test("a tab inside a token expands to the next 4-column stop, counted from the line start", () => {
  // `x = "a\tb"`: the tab sits at column 6 and fills to column 8.
  assert.deepEqual(displaySegments(`x = "a\tb"`, undefined, [tok(4, 9, "string")]), [
    { s: "x = ", hl: false, kind: "plain" },
    { s: `"a  b"`, hl: false, kind: "string" },
  ]);
});

test("a trailing CR still shows as ␍ and keeps its Changed span", () => {
  assert.deepEqual(displaySegments("// hi\r", [5, 6], [tok(0, 6, "comment")]), [
    { s: "// hi", hl: false, kind: "comment" },
    { s: "␍", hl: true, kind: "comment" },
  ]);
});

test("with no tokens, segments are as before, all plain", () => {
  assert.deepEqual(displaySegments("ab\tc\td", [3, 4]), [
    { s: "ab  ", hl: false, kind: "plain" },
    { s: "c", hl: true, kind: "plain" },
    { s: "   d", hl: false, kind: "plain" },
  ]);
  assert.deepEqual(displaySegments("\tx\ty", undefined, []), [{ s: "    x   y", hl: false, kind: "plain" }]);
  assert.deepEqual(displaySegments("", undefined), []);
});

test("displayWidth counts the same columns as the segments: plain text, tabs and a CR", async () => {
  const { displayWidth } = await import("../mods/herdr-app-git-workbench/src/core/display.js");
  const summed = (text) => displaySegments(text, undefined).reduce((n, g) => n + g.s.length, 0);
  for (const text of ["", "plain text", "\tindented", "a\tb\t\tc", "  x\t", "line\r", "\t\r", "tab\tthen CR\r", "é😀\tz"]) {
    assert.equal(displayWidth(text), summed(text), JSON.stringify(text));
  }
});
