// Generates the vendored Syntax colouring files in mods/herdr-app-git-workbench/src/vendor/
// from pinned sources (see ADR 0001):
//   - prism/ from the pinned prismjs dev dependency;
//   - linguist/ from GitHub Linguist's languages.yml, kept in scripts/linguist/
//     at the tag named by LINGUIST below.
//
//   node scripts/build-prism.mjs           regenerate both folders
//   node scripts/build-prism.mjs --check   fail if either folder differs from what it would generate
//
// Outputs, all committed so installing the mod needs no build step:
//   prism/core.js          Prism's core as an ES module, with its browser/worker
//                          start-up removed so it needs no globals (and touches none)
//   prism/<id>.js          one module per Prism grammar (every one in components.json):
//                          imports core.js and the grammars it requires (so they
//                          register first), then registers itself
//   prism/LICENSE          Prism's MIT licence
//   linguist/languages.js  file extension and filename → Prism grammar id
//   linguist/LICENSE       Linguist's MIT licence
// src/core/syntax.js loads all of them with dynamic import(), the first time a
// Diff view needs them.

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import YAML from "yaml";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = path.join(REPO, "mods", "herdr-app-git-workbench", "src", "vendor");
const LINGUIST_DIR = path.join(REPO, "scripts", "linguist");
const require = createRequire(import.meta.url);

/**
 * The Linguist release scripts/linguist/ was taken from. To update: download
 * lib/linguist/languages.yml and LICENSE at the new tag from
 * https://github.com/github-linguist/linguist into scripts/linguist/, change
 * this, and run the script.
 */
const LINGUIST = "v9.7.0";

/**
 * Linguist languages whose name and aliases don't match a Prism id or alias,
 * but that a Prism grammar colours well. null leaves a matched language out.
 */
const LANGUAGE_EXCEPTIONS = /** @type {Record<string, string | null>} */ ({
  "1C Enterprise": "bsl",
  ANTLR: "antlr4",
  "ASP.NET": "aspnet",
  Cuda: "cpp",
  "G-code": "gcode",
  "Game Maker Language": "gml",
  "Gettext Catalog": "gettext",
  "Git Config": "ini",
  "Graphviz (DOT)": "dot",
  "Java Properties": "properties",
  "JSON with Comments": "json",
  LigoLANG: "pascaligo",
  MDX: "markdown",
  "Microsoft Visual Studio Solution": "solution-file",
  "Open Policy Agent": "rego",
  PostCSS: "css",
  reStructuredText: "rest",
  Starlark: "python",
  SystemVerilog: "verilog",
});

/**
 * Prism grammars that aren't file formats: they colour code inside other
 * grammars (a regex literal, a doc comment, a URL) and get no extension or
 * filename, even where a Linguist language matches them.
 */
const NOT_FILE_FORMATS = new Set([
  "css-extras", "javadoc", "javadoclike", "js-extras", "js-templates", "jsdoc",
  "markup-templating", "php-extras", "phpdoc", "regex", "t4-templating", "uri", "xml-doc",
]);

/**
 * Extensions (lower case) and filenames claimed by more than one language,
 * where no single one has it as its primary extension, or Linguist's choice
 * isn't the common one. null gives it no grammar. The script fails on any
 * ambiguity not settled here.
 */
const EXTENSION_EXCEPTIONS = /** @type {Record<string, string | null>} */ ({
  ".bas": "visual-basic",
  ".cake": "csharp",
  ".cgi": null,
  ".ddl": "sql",
  ".es": "javascript",
  ".fcgi": null,
  ".frag": "glsl",
  ".frm": "visual-basic",
  ".g": null,
  ".gs": "javascript",
  ".h": "c",
  ".inc": null,
  ".jsx": "jsx",
  ".ml": "ocaml",
  ".pl": "perl",
  ".pluginspec": "ruby",
  ".prc": "sql",
  ".pro": null,
  ".sch": "scheme",
  ".scd": "supercollider",
  ".spec": null,
  ".trigger": "apex",
  ".v": "verilog",
  ".vba": "visual-basic",
  ".vhost": "apacheconf",
  ".workflow": null,
});
const FILENAME_EXCEPTIONS = /** @type {Record<string, string | null>} */ ({
  // JSON or YAML: Prism's YAML grammar colours JSON well too.
  ".eslintrc": "yaml",
  ".releaserc": "yaml",
});

/** The pinned version: package.json's devDependency, which must match what's installed. */
function pinnedVersion() {
  const pinned = JSON.parse(fs.readFileSync(path.join(REPO, "package.json"), "utf8")).devDependencies.prismjs;
  const installed = require("prismjs/package.json").version;
  if (pinned !== installed) throw new Error(`prismjs ${installed} is installed but package.json pins ${pinned}: run npm install`);
  return pinned;
}

/** @param {string} file */
const readText = (file) => fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
/** @param {string} rel a file under prismjs/ */
const prismFile = (rel) => readText(require.resolve(`prismjs/${rel}`));

/** @param {string | string[] | undefined} v */
const list = (v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);

/**
 * Every file this script generates: { "prism/core.js": content, … }, relative to src/vendor/.
 * @returns {Record<string, string>}
 */
export function generate() {
  const version = pinnedVersion();
  const languages = JSON.parse(prismFile("components.json")).languages;
  delete languages.meta;
  /** @param {string} source */
  const header = (source) => [
    `// Generated by scripts/build-prism.mjs from prismjs@${version} (${source}). Do not edit.`,
    "// Prism: MIT licence, Copyright (c) 2012 Lea Verou. See LICENSE in this folder.",
    "// @ts-nocheck",
    "",
  ].join("\n");

  /** @type {Record<string, string>} */
  const files = { "prism/LICENSE": prismFile("LICENSE") };
  files["prism/core.js"] = header("components/prism-core.js") + coreModule(prismFile("components/prism-core.js"));
  for (const [id, meta] of Object.entries(languages)) {
    const requires = list(meta.require);
    for (const r of requires) if (!languages[r]) throw new Error(`Prism grammar "${id}" requires unknown "${r}"`);
    const imports = ['import Prism from "./core.js";', ...requires.map((r) => `import "./${r}.js";`)];
    files[`prism/${id}.js`] = header(`components/prism-${id}.js`) + imports.join("\n") + "\n\n" + prismFile(`components/prism-${id}.js`).trimEnd() + "\n";
  }

  files["linguist/LICENSE"] = readText(path.join(LINGUIST_DIR, "LICENSE"));
  files["linguist/languages.js"] = languageTable(languages);
  return files;
}

/**
 * The extension and filename table: every Linguist language whose name or an
 * alias is a Prism id or alias (or that LANGUAGE_EXCEPTIONS names) gives its
 * extensions and filenames that grammar. Grammars that aren't file formats
 * (NOT_FILE_FORMATS: regex, jsdoc, uri…) get no entry.
 * @param {Record<string, { alias?: string | string[] }>} prism
 */
function languageTable(prism) {
  const linguist = YAML.parse(readText(path.join(LINGUIST_DIR, "languages.yml")));
  /** @type {Map<string, string>} Prism id or alias (lower case) → id */
  const prismName = new Map();
  for (const id of NOT_FILE_FORMATS) if (!prism[id]) throw new Error(`NOT_FILE_FORMATS names unknown Prism grammar "${id}"`);
  for (const [id, meta] of Object.entries(prism)) for (const n of [id, ...list(meta.alias)]) prismName.set(n.toLowerCase(), id);

  /** @type {Record<string, { id: string, primary: boolean }[]>} */
  const byExt = {};
  /** @type {Record<string, { id: string, primary: boolean }[]>} */
  const byName = {};
  const unused = new Set(Object.keys(LANGUAGE_EXCEPTIONS));
  for (const [name, lang] of Object.entries(linguist)) {
    let id;
    if (name in LANGUAGE_EXCEPTIONS) {
      unused.delete(name);
      id = LANGUAGE_EXCEPTIONS[name];
    } else {
      const lower = name.toLowerCase();
      id = [lower, lower.replace(/ /g, "-"), ...list(lang.aliases)].map((n) => prismName.get(n)).find(Boolean);
    }
    if (!id || NOT_FILE_FORMATS.has(id)) continue;
    if (!prism[id]) throw new Error(`Linguist "${name}" maps to unknown Prism grammar "${id}"`);
    list(lang.extensions).forEach((e, i) => (byExt[e.toLowerCase()] ??= []).push({ id, primary: i === 0 }));
    for (const f of list(lang.filenames)) (byName[f] ??= []).push({ id, primary: false });
  }
  if (unused.size) throw new Error(`LANGUAGE_EXCEPTIONS names languages Linguist ${LINGUIST} doesn't have: ${[...unused].join(", ")}`);

  return [
    `// Generated by scripts/build-prism.mjs from GitHub Linguist ${LINGUIST} (lib/linguist/languages.yml). Do not edit.`,
    "// Linguist: MIT licence, Copyright (c) 2017 GitHub, Inc. See LICENSE in this folder.",
    "",
    "/** Well-known filename → Prism grammar id. */",
    `export const FILENAMES = ${table(resolve(byName, FILENAME_EXCEPTIONS, "filename"))};`,
    "",
    "/** File extension (lower case, with its dot; may contain more dots) → Prism grammar id. */",
    `export const EXTENSIONS = ${table(resolve(byExt, EXTENSION_EXCEPTIONS, "extension"))};`,
    "",
  ].join("\n");
}

/**
 * One grammar per key: the only one, else the one language whose primary
 * extension it is, else the hand-kept exception (which must exist).
 * @param {Record<string, { id: string, primary: boolean }[]>} claims
 * @param {Record<string, string | null>} exceptions @param {string} what
 */
function resolve(claims, exceptions, what) {
  /** @type {Record<string, string>} */
  const out = {};
  const unused = new Set(Object.keys(exceptions));
  const ambiguous = [];
  for (const [key, all] of Object.entries(claims)) {
    const ids = new Set(all.map((c) => c.id));
    const primary = new Set(all.filter((c) => c.primary).map((c) => c.id));
    /** @type {string | null | undefined} */
    let id;
    if (key in exceptions) {
      unused.delete(key);
      id = exceptions[key];
    } else if (ids.size === 1) id = [...ids][0];
    else if (primary.size === 1) id = [...primary][0];
    else ambiguous.push(`"${key}" (${[...ids].join(" or ")})`);
    if (id) out[key] = id;
  }
  if (ambiguous.length) throw new Error(`Settle these in ${what.toUpperCase()}_EXCEPTIONS: ${ambiguous.join(", ")}`);
  if (unused.size) throw new Error(`${what.toUpperCase()}_EXCEPTIONS lists ${[...unused].join(", ")}, which no matched language claims`);
  return out;
}

/** @param {Record<string, string>} t a JS object literal, one sorted entry per line */
const table = (t) => "{\n" + Object.keys(t).sort().map((k) => `  ${JSON.stringify(k)}: ${JSON.stringify(t[k])},`).join("\n") + "\n}";

/**
 * Prism's core as an ES module that exports Prism. The UMD prelude picks a
 * global (window/self); here `_self` is a plain object. The browser and worker
 * start-up (auto-highlighting, the message handler) is cut, as are the
 * module.exports/global assignments after the core.
 * @param {string} src
 */
function coreModule(src) {
  const begin = src.indexOf("/**\n * Prism: Lightweight");
  const browser = src.indexOf("\n\tif (!_self.document) {");
  const end = "\n\treturn _;\n\n}(_self));";
  const close = src.indexOf(end);
  if (begin < 0 || browser < 0 || close < browser) throw new Error("prism-core.js no longer has the expected shape; update coreModule()");
  return "var _self = {};\n\n" + src.slice(begin, browser) + end + "\n\nexport default Prism;\n";
}

/** Generated files now in the vendor folders, relative to src/vendor/. */
const existing = () => ["prism", "linguist"].flatMap((dir) =>
  fs.existsSync(path.join(VENDOR, dir)) ? fs.readdirSync(path.join(VENDOR, dir)).map((f) => `${dir}/${f}`) : []);

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = generate();
  const stale = existing().filter((name) => !(name in files));
  if (process.argv.includes("--check")) {
    // Compare ignoring CRs: a Windows checkout may have CRLF line endings.
    const read = (/** @type {string} */ name) => fs.existsSync(path.join(VENDOR, name)) ? readText(path.join(VENDOR, name)) : null;
    const differ = Object.keys(files).filter((name) => read(name) !== files[name]);
    if (differ.length || stale.length) {
      console.error(`src/vendor is out of date: ${[...differ, ...stale].join(", ")}. Run: node scripts/build-prism.mjs`);
      process.exit(1);
    }
    console.log(`src/vendor is up to date (${Object.keys(files).length} files)`);
  } else {
    for (const name of stale) fs.rmSync(path.join(VENDOR, name));
    for (const [name, content] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(VENDOR, name)), { recursive: true });
      fs.writeFileSync(path.join(VENDOR, name), content);
    }
    console.log(`wrote ${Object.keys(files).length} files to ${path.relative(REPO, VENDOR)}${stale.length ? `, removed ${stale.length}` : ""}`);
  }
}
