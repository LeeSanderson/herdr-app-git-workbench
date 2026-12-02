import { test, after } from "node:test";
import assert from "node:assert/strict";
import { initRepo, git, write, lines, cleanup, docOf } from "./helpers/repo.js";
import { createGit } from "../mods/herdr-app-git-workbench/src/core/git.js";
import { nodePlatform } from "./helpers/node-platform.js";
import { diffTargetFor } from "../mods/herdr-app-git-workbench/src/core/diff-target.js";
import { loadDiff } from "../mods/herdr-app-git-workbench/src/core/diff.js";
import { foldRows } from "../mods/herdr-app-git-workbench/src/core/rows.js";

after(cleanup);

const gitRunner = createGit(nodePlatform);

/** Loads the Diff document for `path` in `group`. */
const load = (root, path, group = "changes", status = "M") =>
  loadDiff(gitRunner, diffTargetFor({ machine: null, toplevel: root }, { path, status, group })).then(docOf);

/** What a line's tokens cover, as "kind:text" (plain text left out). */
const kinds = (text, tokens = []) => tokens.map((t) => `${t.kind}:${text.slice(t.start, t.end)}`);

/** A split half's tokens as "kind:text". */
const halfKinds = (h) => kinds(h.text, h.tokens);

test("a modified .ts file has keyword, string and comment kinds on the right lines of both sides", async () => {
  const root = initRepo({ files: { "a.ts": lines(["// greet", `const name = "old";`, "export {};"]) } });
  write(root, "a.ts", lines(["// greet", `let name = "new";`, "export {};"]));
  const rows = (await load(root, "a.ts")).rows("split");
  assert.deepEqual(halfKinds(rows[0].left), ["comment:// greet"]);
  assert.deepEqual(halfKinds(rows[0].right), ["comment:// greet"]);
  assert.equal(rows[1].kind, "mod");
  assert.deepEqual(halfKinds(rows[1].left), ["keyword:const", `string:"old"`]);
  assert.deepEqual(halfKinds(rows[1].right), ["keyword:let", `string:"new"`]);
});

test("a block comment that opens above a change is still a comment on the changed line", async () => {
  const root = initRepo({ files: { "c.js": lines(["/*", " * const old = 1;", " */", "x();"]) } });
  write(root, "c.js", lines(["/*", " * let next = 2;", " */", "x();"]));
  const rows = (await load(root, "c.js")).rows("split");
  assert.equal(rows[1].kind, "mod");
  assert.deepEqual(halfKinds(rows[1].left), ["comment: * const old = 1;"]);
  assert.deepEqual(halfKinds(rows[1].right), ["comment: * let next = 2;"]);
  assert.deepEqual(halfKinds(rows[3].right), ["function:x"]);
});

test("a regex is a string, and a template literal is a string except the code it interpolates", async () => {
  const root = initRepo({ files: { "r.js": lines(["const re = /ab+c/gi;", "const s = `a ${f(1)} b`;"]) } });
  write(root, "r.js", lines(["const re = /ab+c/g;", "const s = `a ${f(1)} b`;"]));
  const rows = (await load(root, "r.js")).rows("split");
  assert.deepEqual(halfKinds(rows[0].right), ["keyword:const", "string:/", "string:ab+c", "string:/", "string:g"]);
  assert.deepEqual(halfKinds(rows[1].right), ["keyword:const", "string:`", "string:a ", "function:f", "number:1", "string: b", "string:`"]);
});

test("inline rows carry the same kinds as the matching split halves", async () => {
  const root = initRepo({ files: { "i.ts": lines(["// a", `const s = "x";`, "return;"]) } });
  write(root, "i.ts", lines(["// a", `const s = "y";`, "return;"]));
  const doc = await load(root, "i.ts");
  const split = doc.rows("split");
  const inline = doc.rows("inline");
  const rowKinds = (r) => kinds(r.text, r.tokens);
  assert.deepEqual(inline.map((r) => r.kind), ["ctx", "del", "add", "ctx"]);
  assert.deepEqual(rowKinds(inline[0]), halfKinds(split[0].right));
  assert.deepEqual(rowKinds(inline[1]), halfKinds(split[1].left));
  assert.deepEqual(rowKinds(inline[2]), halfKinds(split[1].right));
  assert.deepEqual(rowKinds(inline[3]), ["keyword:return"]);
});

test("a file with an unknown extension has no tokens and rows as before", async () => {
  const root = initRepo({ files: { "notes.txt": lines(["const a = 1;", "// two"]) } });
  write(root, "notes.txt", lines(["const a = 2;", "// two"]));
  const doc = await load(root, "notes.txt");
  assert.deepEqual(doc.rows("split")[0], { kind: "mod", left: { line: 1, text: "const a = 1;", changed: [10, 11] }, right: { line: 1, text: "const a = 2;", changed: [10, 11] }, block: 0 });
  assert.deepEqual(doc.rows("inline")[2], { kind: "ctx", a: 2, b: 2, text: "// two" });
});

test("a .regex file has no tokens: grammars that aren't file formats are only used inside others", async () => {
  const root = initRepo({ files: { "p.regex": lines(["(a|b)+"]) } });
  write(root, "p.regex", lines(["(a|c)+"]));
  const rows = (await load(root, "p.regex")).rows("split");
  assert.equal(rows[0].left.tokens, undefined);
  assert.equal(rows[0].right.tokens, undefined);
});

test("file names match exactly, as Linguist lists them; extensions in any case", async () => {
  const root = initRepo({ files: { makefile: lines(["# a", "all:"]), DOCKERFILE: lines(["FROM a"]), "A.JS": lines(["// a", "x();"]) } });
  write(root, "makefile", lines(["# a", "build:"]));
  write(root, "DOCKERFILE", lines(["FROM b"]));
  write(root, "A.JS", lines(["// a", "y();"]));
  assert.deepEqual(halfKinds((await load(root, "makefile")).rows("split")[0].right), ["comment:# a"]);
  assert.equal((await load(root, "DOCKERFILE")).rows("split")[0].right.tokens, undefined);
  assert.deepEqual(halfKinds((await load(root, "A.JS")).rows("split")[0].right), ["comment:// a"]);
});

test("a binary .js file and a mode-only .js change still have no rows", async () => {
  const root = initRepo({ files: { "bin.js": Buffer.from([0, 1, 2, 0]), "run.js": lines(["x();"]) } });
  write(root, "bin.js", Buffer.from([0, 3, 4, 0]));
  const binary = await load(root, "bin.js");
  assert.equal(binary.binary, true);
  assert.deepEqual(binary.rows("split"), []);
  git(root, "update-index", "--chmod=+x", "run.js");
  const mode = await load(root, "run.js", "staged");
  assert.deepEqual(mode.rows("split"), []);
  assert.equal(mode.notice, "Mode changed 100644 → 100755");
});

test("a file near the line limit is tokenized in pieces, pausing between them, and still coloured right", async () => {
  // Herdr stops a mod's JavaScript that runs ~500 ms without yielding, so long
  // sides must be tokenized in pieces with a real pause between them.
  const code = (i) => `export const value${i} = compute("item ${i}", ${i}); // note ${i}`;
  const comment = Array.from({ length: 400 }, (_, i) => ` * still inside the comment, line ${i}`);
  const file = (change, n) => lines([
    ...Array.from({ length: 1000 }, (_, i) => code(i)),
    "/*", ...comment.slice(0, 300), change, ...comment.slice(300), " */",
    ...Array.from({ length: 3000 }, (_, i) => code(i + 1000)),
    `let total = ${n};`,
  ]);
  const root = initRepo({ files: { "big.js": file(" * old words = 1;", 1) } });
  write(root, "big.js", file(" * new words = 2;", 2));
  let pauses = 0;
  const doc = docOf(await loadDiff(gitRunner, diffTargetFor({ machine: null, toplevel: root }, { path: "big.js", status: "M", group: "changes" }),
    { pause: async () => { pauses++; } }));
  const changed = doc.rows("split").filter((r) => r.kind === "mod");
  assert.equal(changed.length, 2);
  assert.deepEqual(halfKinds(changed[0].left), ["comment: * old words = 1;"]);
  assert.deepEqual(halfKinds(changed[0].right), ["comment: * new words = 2;"]);
  assert.deepEqual(halfKinds(changed[1].right), ["keyword:let", "number:2"]);
  const last = doc.rows("split").at(-2).right;
  assert.deepEqual(halfKinds(last), ["keyword:export", "keyword:const", "function:compute", `string:"item 3999"`, "number:3999", "comment:// note 3999"]);
  assert.ok(pauses >= 10, `paused ${pauses} times`);
});

test("rows revealed by opening a Fold carry kinds", async () => {
  const body = Array.from({ length: 20 }, (_, i) => `const v${i} = ${i};`);
  const root = initRepo({ files: { "f.js": lines([...body, "// end"]) } });
  write(root, "f.js", lines([...body, "// END"]));
  const doc = await load(root, "f.js");
  for (const mode of ["split", "inline"]) {
    const folded = foldRows(doc.rows(mode), new Set());
    const fold = folded.find((r) => r.kind === "fold");
    assert.ok(fold, `${mode}: the unchanged lines fold`);
    const opened = foldRows(doc.rows(mode), new Set([fold.id]));
    const first = opened[folded.indexOf(fold)];
    const text = first.right?.text ?? first.text;
    assert.deepEqual(kinds(text, first.right?.tokens ?? first.tokens), ["keyword:const", "number:0"], mode);
  }
});

test("a Dockerfile is recognised by its filename", async () => {
  const root = initRepo({ files: { "build/Dockerfile": lines(["FROM node:20", "RUN npm ci"]) } });
  write(root, "build/Dockerfile", lines(["FROM node:22", "RUN npm ci"]));
  const rows = (await load(root, "build/Dockerfile")).rows("split");
  assert.deepEqual(halfKinds(rows[1].right), ["keyword:RUN"]);
});

test("a staged rename a.js → a.ts colours each side by its own path", async () => {
  const body = ["// one", "// two", "// three"];
  const root = initRepo({ files: { "a.js": lines([...body, "type T = string;"]) } });
  git(root, "mv", "a.js", "a.ts");
  write(root, "a.ts", lines([...body, "type U = string;"]));
  git(root, "add", "a.ts");
  const doc = docOf(await loadDiff(gitRunner, diffTargetFor({ machine: null, toplevel: root }, { path: "a.ts", oldPath: "a.js", status: "R", group: "staged" })));
  const row = doc.rows("split")[3];
  assert.equal(row.kind, "mod");
  // JavaScript has no `type` keyword or `string` type. (Both take a capital letter for a constant.)
  assert.deepEqual(halfKinds(row.left), ["number:T"]);
  assert.deepEqual(halfKinds(row.right), ["keyword:type", "number:U", "type:string"]);
});

/** The new side's kinds on the one changed line of a two-line file whose second line changes. */
async function changedKinds(path, first, before, after) {
  const root = initRepo({ files: { [path]: lines([first, before]) } });
  write(root, path, lines([first, after]));
  return halfKinds((await load(root, path)).rows("split")[1].right);
}

test("C#, Python, YAML, Go and Terraform get tokens by their extensions", async () => {
  // C# is built on Prism's C-like grammar, which must load first; neither has loaded yet.
  assert.deepEqual(await changedKinds("src/App.cs", "// app", `var s = "a";`, `string s = "b";`), ["keyword:string", `string:"b"`]);
  assert.deepEqual(await changedKinds("tool.py", "# tool", "def f(): pass", "def g(): return None"),
    ["keyword:def", "function:g", "keyword:return", "number:None"]);
  assert.deepEqual(await changedKinds("ci/build.yml", "on: push", "name: old", "name: 'new'"), ["keyword:name", "string:'new'"]);
  assert.deepEqual(await changedKinds("main.go", "package main", "var x = 1", "func f() {}"), ["keyword:func", "function:f"]);
  assert.deepEqual(await changedKinds("infra/main.tf", "# infra", `a = "x"`, `b = "y"`), ["tag:b", `string:"y"`]);
});

test("PHP inside an HTML attribute is coloured as PHP, not as the attribute's string", async () => {
  const kinds = await changedKinds("page.php", "<p>hi</p>", `<a href="<?php echo $old; ?>">x</a>`, `<a href="<?php echo $url; ?>">x</a>`);
  assert.ok(kinds.includes("keyword:echo"), kinds.join(", "));
  assert.ok(!kinds.includes("string:$url"), kinds.join(", "));
});

test("a file over the line limit colours each loaded section, tokenized on its own", async () => {
  const code = (i) => `export const v${i} = ${i};`;
  const file = (edits) => lines(Array.from({ length: 6000 }, (_, i) => edits[i] ?? code(i)));
  const root = initRepo({ files: { "huge.ts": file({}) } });
  write(root, "huge.ts", file({ 10: `let first = "a";`, 3000: `let second = "b";`, 5990: `let third = "c";` }));
  const doc = await load(root, "huge.ts");
  assert.equal(doc.truncated, true);
  const rows = doc.rows("split");
  assert.equal(rows.filter((r) => r.kind === "gap").length, 4);
  const changed = rows.filter((r) => r.kind === "mod");
  assert.deepEqual(changed.map((r) => halfKinds(r.right)), [
    ["keyword:let", `string:"a"`],
    ["keyword:let", `string:"b"`],
    ["keyword:let", `string:"c"`],
  ]);
  assert.deepEqual(halfKinds(changed[1].left), ["keyword:export", "keyword:const", "number:3000"]);
  // Context lines on both sides of each section are coloured too.
  const ctx = rows.filter((r) => r.kind === "ctx");
  assert.ok(ctx.length > 0);
  for (const r of ctx) assert.deepEqual(halfKinds(r.left), halfKinds(r.right));
  for (const r of ctx) assert.equal(halfKinds(r.right)[0], "keyword:export");
});

test("a side with a line over 2,000 characters stays plain, while the other side keeps its colour", async () => {
  const long = `const blob = "${"x".repeat(2000)}";`;
  const root = initRepo({ files: { "l.ts": lines(["// head", `const a = "old";`, "export {};"]) } });
  write(root, "l.ts", lines(["// head", `const a = "new";`, long, "export {};"]));
  const rows = (await load(root, "l.ts")).rows("split");
  assert.deepEqual(halfKinds(rows[0].left), ["comment:// head"]);
  assert.deepEqual(halfKinds(rows[1].left), ["keyword:const", `string:"old"`]);
  for (const r of rows) if (r.right) assert.equal(r.right.tokens, undefined, `right line ${r.right.line} is plain`);
});

test("a line of exactly 2,000 characters is still coloured", async () => {
  const line = `const s = "${"y".repeat(2000 - 13)}";`;
  assert.equal(line.length, 2000);
  const root = initRepo({ files: { "e.ts": lines(["x();"]) } });
  write(root, "e.ts", lines([line]));
  const rows = (await load(root, "e.ts")).rows("split");
  assert.equal(halfKinds(rows.find((r) => r.right).right)[0], "keyword:const");
});

test("a Conflict's combined diff is coloured: HEAD's version on the left, the working tree with its markers on the right", async () => {
  const root = initRepo({ files: { "m.ts": lines(["// top", `const v = "base";`, "export {};"]) } });
  git(root, "checkout", "-q", "-b", "other");
  write(root, "m.ts", lines(["// top", `const v = "theirs";`, "export {};"]));
  git(root, "commit", "-q", "-am", "other");
  git(root, "checkout", "-q", "main");
  write(root, "m.ts", lines(["// top", `let v = "ours";`, "export {};"]));
  git(root, "commit", "-q", "-am", "main");
  assert.throws(() => git(root, "merge", "-q", "other"));
  const doc = await load(root, "m.ts", "conflicts", "U");
  assert.equal(doc.combined, true);
  const rows = doc.rows("split");
  const left = rows.filter((r) => r.left).map((r) => halfKinds(r.left));
  assert.deepEqual(left, [["comment:// top"], ["keyword:let", `string:"ours"`], ["keyword:export"]]);
  const right = Object.fromEntries(rows.filter((r) => r.right).map((r) => [r.right.text, halfKinds(r.right)]));
  assert.deepEqual(right['let v = "ours";'], ["keyword:let", `string:"ours"`]);
  assert.deepEqual(right['const v = "theirs";'], ["keyword:const", `string:"theirs"`]);
  assert.deepEqual(right["export {};"], ["keyword:export"]);
});

test("a grammar that throws leaves that side plain, and the diff still loads", async () => {
  // Prism's tokenize hooks are run for every tokenize: one that throws stands in for a broken grammar.
  const Prism = (await import("../mods/herdr-app-git-workbench/src/vendor/prism/core.js")).default;
  const broken = (env) => { if (env.code.includes("BREAKS_THE_GRAMMAR")) throw new Error("grammar failed"); };
  Prism.hooks.add("before-tokenize", broken);
  try {
    const root = initRepo({ files: { "g.ts": lines(["// BREAKS_THE_GRAMMAR", `const a = "old";`]) } });
    write(root, "g.ts", lines(["// fine", `const a = "new";`]));
    const rows = (await load(root, "g.ts")).rows("split");
    assert.deepEqual(rows.map((r) => [r.left?.text, r.right?.text]), [["// BREAKS_THE_GRAMMAR", "// fine"], [`const a = "old";`, `const a = "new";`]]);
    for (const r of rows) assert.equal(r.left.tokens, undefined);
    assert.deepEqual(halfKinds(rows[1].right), ["keyword:const", `string:"new"`]);
  } finally {
    const hooks = Prism.hooks.all["before-tokenize"];
    hooks.splice(hooks.indexOf(broken), 1);
  }
});
