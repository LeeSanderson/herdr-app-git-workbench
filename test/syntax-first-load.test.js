// Runs in its own process (node --test runs each file separately), so no grammar
// has loaded before: a grammar's dependencies must load with it the first time.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { initRepo, write, lines, cleanup, docOf } from "./helpers/repo.js";
import { createGit } from "../mods/herdr-app-git-workbench/src/core/git.js";
import { nodePlatform } from "./helpers/node-platform.js";
import { diffTargetFor } from "../mods/herdr-app-git-workbench/src/core/diff-target.js";
import { loadDiff } from "../mods/herdr-app-git-workbench/src/core/diff.js";

after(cleanup);

test("a .tsx diff opened before any other is coloured by TSX and the grammars it builds on", async () => {
  const root = initRepo({ files: { "App.tsx": lines(["// app", "const a = <div id=\"x\">{n}</div>;"]) } });
  write(root, "App.tsx", lines(["// app", "const a: number = <div id=\"y\">{n}</div>;"]));
  const doc = docOf(await loadDiff(createGit(nodePlatform), diffTargetFor({ machine: null, toplevel: root }, { path: "App.tsx", status: "M", group: "changes" })));
  const { text, tokens } = doc.rows("split")[1].right;
  assert.deepEqual(tokens.map((t) => `${t.kind}:${text.slice(t.start, t.end)}`),
    ["keyword:const", "type:number", "tag:<", "tag:div", "tag: ", "tag:id", "string:=", `string:"`, "string:y", `string:"`, "tag:>", "tag:</", "tag:div", "tag:>"]);
});
